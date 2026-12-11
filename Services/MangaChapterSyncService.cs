using System.Text.Json;
using AnimeWiki.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public sealed record MangaChapterSyncProgress(
    string Status, int Total, int Processed, int Found, int Empty, string? CurrentTitle, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt);

/// <summary>
/// Підтягує розділи з MangaDex для манги, у якої їх ще немає. Каталог на сайті показує лише мангу з розділами,
/// тому служба наповнює його сама: невеликими порціями у фоні (щоб не перевантажувати MangaDex) і за кнопкою в адмінці.
/// Манга, для якої розділів на MangaDex не знайшлося, перевіряється повторно не раніше ніж через 14 днів.
/// </summary>
public sealed class MangaChapterSyncService(IServiceScopeFactory scopes, ILogger<MangaChapterSyncService> logger) : BackgroundService
{
    private static readonly TimeSpan Recheck = TimeSpan.FromDays(14);
    private readonly object _gate = new();
    private readonly SemaphoreSlim _busy = new(1, 1);
    private CancellationTokenSource? _manual;
    private MangaChapterSyncProgress _progress = new("Idle", 0, 0, 0, 0, null, null, null);
    private TaskCompletionSource _wake = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public MangaChapterSyncProgress GetProgress() { lock (_gate) return _progress; }

    private void Update(Func<MangaChapterSyncProgress, MangaChapterSyncProgress> f) { lock (_gate) _progress = f(_progress); }

    /// <summary>Попросити службу пройтися по манзі без розділів якнайшвидше (наприклад, після імпорту каталогу).</summary>
    public void Wake() => _wake.TrySetResult();

    /// <summary>Ручний запуск з адмінки: усі тайтли без розділів, навіть ті, що нещодавно перевірялися.</summary>
    public bool TryStartManual(out MangaChapterSyncProgress progress)
    {
        lock (_gate)
        {
            if (_manual != null || _busy.CurrentCount == 0) { progress = _progress; return false; }
            _manual = new CancellationTokenSource();
            var token = _manual.Token;
            _progress = new MangaChapterSyncProgress("Running", 0, 0, 0, 0, null, DateTimeOffset.UtcNow, null);
            progress = _progress;
            _ = Task.Run(() => RunManualAsync(token));
            return true;
        }
    }

    public bool TryCancel()
    {
        lock (_gate)
        {
            if (_manual == null) return false;
            _progress = _progress with { Status = "Cancelling" };
            _manual.Cancel();
            return true;
        }
    }

    private async Task RunManualAsync(CancellationToken ct)
    {
        try
        {
            var done = await RunAsync(null, true, "Completed", ct);
            // Фонова порція саме працювала й не пустила ручний запуск: прибираємо мітку «Running», яку виставив TryStartManual
            if (done < 0) Update(x => x with { Status = "Idle", CurrentTitle = null });
        }
        catch (OperationCanceledException)
        {
            Update(x => x with { Status = "Cancelled", CurrentTitle = null, FinishedAt = DateTimeOffset.UtcNow });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Manga chapter sync failed");
            Update(x => x with { Status = "Failed", CurrentTitle = null, FinishedAt = DateTimeOffset.UtcNow });
        }
        finally
        {
            lock (_gate) { _manual?.Dispose(); _manual = null; }
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        const int Batch = 40;
        try { await Task.Delay(TimeSpan.FromSeconds(20), stoppingToken); } catch (OperationCanceledException) { return; }
        while (!stoppingToken.IsCancellationRequested)
        {
            var pause = TimeSpan.FromMinutes(20);
            try
            {
                var processed = _manual == null ? await RunAsync(Batch, false, "Idle", stoppingToken) : -1;
                if (processed >= Batch) pause = TimeSpan.FromSeconds(20); // є ще що перевіряти: наступна порція майже одразу
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Фонове підтягування розділів манги не вдалося, повторимо пізніше");
            }

            var wake = _wake;
            using var delayCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
            var delay = Task.Delay(pause, delayCts.Token);
            await Task.WhenAny(delay, wake.Task);
            delayCts.Cancel();
            if (wake.Task.IsCompleted) _wake = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        }
    }

    /// <summary>
    /// Повертає, скільки тайтлів оброблено, або -1, якщо інший запуск ще триває. limit: скільки тайтлів за раз (null — усі).
    /// force: ігнорувати «нещодавно перевіряли». doneStatus: який статус показати після завершення (Completed або Idle).
    /// </summary>
    private async Task<int> RunAsync(int? limit, bool force, string doneStatus, CancellationToken ct)
    {
        if (!await _busy.WaitAsync(0, CancellationToken.None)) return -1;
        try
        {
            List<int> ids;
            using (var scope = scopes.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var cutoff = DateTime.UtcNow - Recheck;
                var query = db.Manga.AsNoTracking()
                    .Where(m => !db.MangaChapters.Any(c => c.MangaId == m.Id) &&
                                (force || m.ChaptersCheckedAt == null || m.ChaptersCheckedAt < cutoff))
                    .OrderBy(m => m.Popularity == 0).ThenBy(m => m.Popularity).ThenBy(m => m.Id) // Popularity — місце в рейтингу (1 = найпопулярніша)
                    .Select(m => m.Id);
                ids = await (limit.HasValue ? query.Take(limit.Value) : query).ToListAsync(ct);
            }
            if (ids.Count == 0)
            {
                // Ручний запуск, а розділи вже є в усієї манги: одразу показуємо «завершено», а не вічне «Running»
                if (force) Update(x => x with { Status = doneStatus, Total = 0, Processed = 0, Found = 0, Empty = 0, CurrentTitle = null, FinishedAt = DateTimeOffset.UtcNow });
                return 0;
            }

            Update(x => x with { Status = "Running", Total = ids.Count, Processed = 0, Found = 0, Empty = 0, StartedAt = DateTimeOffset.UtcNow, FinishedAt = null });
            foreach (var id in ids)
            {
                ct.ThrowIfCancellationRequested();
                try
                {
                    using var scope = scopes.CreateScope();
                    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                    var manga = await db.Manga.AsNoTracking().FirstOrDefaultAsync(m => m.Id == id, ct);
                    if (manga == null) continue;
                    Update(x => x with { CurrentTitle = manga.Title });
                    var mangaDex = scope.ServiceProvider.GetRequiredService<MangaDexService>();
                    using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    cts.CancelAfter(TimeSpan.FromSeconds(45));
                    var r = await mangaDex.ImportChaptersAsync(manga, cts.Token);
                    var has = r.Added > 0;
                    Update(x => x with { Processed = x.Processed + 1, Found = x.Found + (has ? 1 : 0), Empty = x.Empty + (has ? 0 : 1) });
                }
                catch (Exception ex) when (!ct.IsCancellationRequested &&
                    ex is HttpRequestException or JsonException or KeyNotFoundException or DbUpdateException or OperationCanceledException)
                {
                    // MangaDex недоступний або обмежив швидкість: пауза і далі
                    Update(x => x with { Processed = x.Processed + 1 });
                    logger.LogDebug(ex, "MangaDex: розділи манги {Id} не вдалося отримати", id);
                    await Task.Delay(TimeSpan.FromSeconds(20), ct);
                }
                await Task.Delay(1500, ct);
            }
            Update(x => x with { Status = doneStatus, CurrentTitle = null, FinishedAt = DateTimeOffset.UtcNow });
            return ids.Count;
        }
        finally
        {
            _busy.Release();
        }
    }
}
