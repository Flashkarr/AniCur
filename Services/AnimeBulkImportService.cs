using System.Threading.Channels;
using AnimeWiki.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public sealed record AnimeImportProgress(
    Guid JobId,
    string Status,
    int Requested,
    int Processed,
    int Imported,
    int Skipped,
    int Failed,
    string? CurrentTitle,
    string? LastError,
    DateTimeOffset? StartedAt,
    DateTimeOffset? FinishedAt);

/// <summary>
/// Runs one bulk import at a time. The imported anime are saved separately after each item,
/// so stopping the app never rolls back already imported anime.
/// Progress is stored in memory and starts fresh on API restart.
/// </summary>
public sealed class AnimeBulkImportService : BackgroundService
{
    private sealed record ImportRequest(Guid Id, int Count, CancellationTokenSource Cancellation);

    private readonly Channel<ImportRequest> _queue = Channel.CreateBounded<ImportRequest>(
        new BoundedChannelOptions(1) { SingleReader = true, SingleWriter = false });
    private readonly IServiceScopeFactory _scopes;
    private readonly IConfiguration _configuration;
    private readonly ILogger<AnimeBulkImportService> _logger;
    private readonly IWebHostEnvironment _environment;
    private readonly object _gate = new();
    private ImportRequest? _active;
    private AnimeImportProgress _progress = new(Guid.Empty, "Idle", 0, 0, 0, 0, 0, null, null, null, null);

    public AnimeBulkImportService(
        IServiceScopeFactory scopes,
        IConfiguration configuration,
        ILogger<AnimeBulkImportService> logger,
        IWebHostEnvironment environment)
    {
        _environment = environment;
        _scopes = scopes;
        _configuration = configuration;
        _logger = logger;
    }

    public AnimeImportProgress GetProgress()
    {
        lock (_gate) return _progress;
    }

    public bool TryStart(int count, out AnimeImportProgress progress)
    {
        lock (_gate)
        {
            if (count < 1 || count > 500 || _active != null)
            {
                progress = _progress;
                return false;
            }

            var job = new ImportRequest(Guid.NewGuid(), count, new CancellationTokenSource());
            if (!_queue.Writer.TryWrite(job))
            {
                job.Cancellation.Dispose();
                progress = _progress;
                return false;
            }

            _active = job;
            _progress = new AnimeImportProgress(
                job.Id, "Queued", count, 0, 0, 0, 0,
                null, null, DateTimeOffset.UtcNow, null);
            progress = _progress;
            return true;
        }
    }

    public bool TryCancel()
    {
        lock (_gate)
        {
            if (_active == null || _progress.Status is not ("Queued" or "Running" or "Cancelling"))
                return false;
            _progress = _progress with { Status = "Cancelling" };
            _active.Cancellation.Cancel();
            return true;
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(2), stoppingToken);
            await ScheduleInitialImportAsync(stoppingToken);

            await foreach (var job in _queue.Reader.ReadAllAsync(stoppingToken))
            {
                using var linked = CancellationTokenSource.CreateLinkedTokenSource(
                    job.Cancellation.Token, stoppingToken);

                try
                {
                    Update(x => x with { Status = "Running" });
                    await ImportAsync(job.Count, linked.Token);
                    Update(x => x with
                    {
                        Status = x.Failed > 0 ? "CompletedWithErrors" : "Completed",
                        CurrentTitle = null,
                        FinishedAt = DateTimeOffset.UtcNow
                    });
                }
                catch (OperationCanceledException) when (linked.IsCancellationRequested)
                {
                    Update(x => x with
                    {
                        Status = "Cancelled",
                        CurrentTitle = null,
                        FinishedAt = DateTimeOffset.UtcNow
                    });
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Anime bulk import failed");
                    Update(x => x with
                    {
                        Status = "Failed",
                        CurrentTitle = null,
                        LastError = "Не вдалося отримати список аніме. Перевір підключення до AniList та повтори імпорт.",
                        FinishedAt = DateTimeOffset.UtcNow
                    });
                }
                finally
                {
                    lock (_gate)
                    {
                        _active = null;
                        job.Cancellation.Dispose();
                    }
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal application shutdown.
        }
    }

    private async Task ScheduleInitialImportAsync(CancellationToken cancellationToken)
    {
        var threshold = _configuration.GetValue("AnimeImport:AutoSeedThreshold", -1);
        var target = Math.Clamp(_configuration.GetValue("AnimeImport:AutoSeedTarget", 100), 1, 500);
        if (threshold < 0) return;

        using var scope = _scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        try
        {
            var existing = await db.Anime.CountAsync(cancellationToken);
            if (existing <= threshold && TryStart(target, out _))
                _logger.LogInformation("Started initial AniList import for top {Count} anime", target);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "Could not schedule initial anime import");
        }
    }

    private async Task ImportAsync(int count, CancellationToken cancellationToken)
    {
        var delay = TimeSpan.FromSeconds(Math.Clamp(
            _configuration.GetValue("AnimeImport:DelaySeconds", 3), 3, 30));

        using var scope = _scopes.CreateScope();
        var aniList = scope.ServiceProvider.GetRequiredService<AniListService>();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var ids = new List<int>(count);
        var unique = new HashSet<int>();

        for (var page = 1; ids.Count < count; page++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            Update(x => x with { CurrentTitle = $"Отримуємо список AniList, сторінка {page}" });
            var response = await aniList.GetPopularAnimePageAsync(page, 50, cancellationToken);
            foreach (var id in response.Ids)
            {
                if (unique.Add(id)) ids.Add(id);
                if (ids.Count >= count) break;
            }
            if (!response.HasNextPage || response.Ids.Count == 0) break;
            await Task.Delay(delay, cancellationToken);
        }

        var existing = await db.Anime.AsNoTracking()
            .Select(a => new { a.Id, a.AniListId, a.CoverImageUrl, a.EpisodesSyncedAt, a.Country, a.Year, a.Month })
            .ToDictionaryAsync(a => a.AniListId, cancellationToken);

        foreach (var id in ids)
        {
            cancellationToken.ThrowIfCancellationRequested();
            Update(x => x with { CurrentTitle = $"AniList #{id}" });

            existing.TryGetValue(id, out var previous);
            var hasPoster = !string.IsNullOrWhiteSpace(previous?.CoverImageUrl);
            if (hasPoster && previous!.EpisodesSyncedAt.HasValue && !string.IsNullOrEmpty(previous.Country)
                && (previous.Month.HasValue || !previous.Year.HasValue))
            {
                Update(x => x with { Processed = x.Processed + 1, Skipped = x.Skipped + 1 });
                continue;
            }

            var imported = false;
            for (var attempt = 1; attempt <= 3; attempt++)
            {
                try
                {
                    using var itemScope = _scopes.CreateScope();
                    var animeService = itemScope.ServiceProvider.GetRequiredService<AnimeService>();
                    AnimeWiki.Api.Models.Anime anime;
                    if (hasPoster && !string.IsNullOrEmpty(previous!.Country) && (previous.Month.HasValue || !previous.Year.HasValue))
                    {
                        var itemDb = itemScope.ServiceProvider.GetRequiredService<AppDbContext>();
                        anime = await itemDb.Anime.SingleAsync(a => a.Id == previous!.Id, cancellationToken);
                        await animeService.SyncEpisodesAsync(anime, cancellationToken);
                    }
                    else
                    {
                        anime = await animeService.ImportOrUpdateAnimeAsync(id, cancellationToken);
                    }
                    imported = true;
                    Update(x => x with { CurrentTitle = anime.Title, LastError = null });
                    break;
                }
                catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Could not import AniList ID {Id}, attempt {Attempt}", id, attempt);
                    if (attempt == 3)
                        Update(x => x with { LastError = $"AniList #{id}: не вдалося імпортувати" });
                    else
                        await Task.Delay(TimeSpan.FromSeconds(15), cancellationToken);
                }
            }

            Update(x => x with
            {
                Processed = x.Processed + 1,
                Imported = x.Imported + (imported ? 1 : 0),
                Failed = x.Failed + (imported ? 0 : 1)
            });
            await Task.Delay(delay, cancellationToken);
        }

        // Після імпорту кожному аніме створюються серії 1…N (без демо-відео, справжні відео не затрагує)
        try
        {
            Update(x => x with { CurrentTitle = "Створюємо серії" });
            await EpisodeCatalog.PrepareAsync(db, null, false, cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "Could not prepare episodes after bulk import");
        }
    }

    private void Update(Func<AnimeImportProgress, AnimeImportProgress> updater)
    {
        lock (_gate) _progress = updater(_progress);
    }
}
