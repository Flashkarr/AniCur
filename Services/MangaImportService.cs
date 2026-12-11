using System.Net;
using System.Text;
using System.Text.Json;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public sealed record MangaImportProgress(
    string Status, int Requested, int Processed, int Imported, int Skipped, int Failed,
    string? CurrentTitle, string? LastError, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt);

/// <summary>
/// Масовий імпорт найпопулярнішої манги з AniList (10 / 100 / 500) у фоні, як для аніме.
/// Назва, обкладинка, жанри, кількість розділів і томів приходять одним запитом на 50 тайтлів.
/// Уже наявна манга не дублюється: оновлюється лише її місце в рейтингу популярності.
/// </summary>
public sealed class MangaImportService(IServiceScopeFactory scopes, IHttpClientFactory httpFactory, ILogger<MangaImportService> logger, MangaChapterSyncService chapterSync)
{
    private readonly object _gate = new();
    private CancellationTokenSource? _cts;
    private MangaImportProgress _progress = new("Idle", 0, 0, 0, 0, 0, null, null, null, null);

    private const string Fields = "id title { romaji english native } coverImage { extraLarge large } genres chapters volumes siteUrl " + MangaMetaService.FieldsGraphQl;

    public MangaImportProgress GetProgress() { lock (_gate) return _progress; }

    public bool TryStart(int count, bool includeAdult, out MangaImportProgress progress)
    {
        lock (_gate)
        {
            if (count < 1 || count > 500 || _cts != null) { progress = _progress; return false; }
            _cts = new CancellationTokenSource();
            var token = _cts.Token;
            _progress = new MangaImportProgress("Running", count, 0, 0, 0, 0, null, null, DateTimeOffset.UtcNow, null);
            progress = _progress;
            _ = Task.Run(() => RunAsync(count, includeAdult, token));
            return true;
        }
    }

    public bool TryCancel()
    {
        lock (_gate)
        {
            if (_cts == null) return false;
            _progress = _progress with { Status = "Cancelling" };
            _cts.Cancel();
            return true;
        }
    }

    private void Update(Func<MangaImportProgress, MangaImportProgress> f) { lock (_gate) _progress = f(_progress); }

    private async Task RunAsync(int count, bool includeAdult, CancellationToken ct)
    {
        try
        {
            await ImportTopAsync(count, includeAdult, ct);
            Update(x => x with { Status = "Completed", CurrentTitle = null, FinishedAt = DateTimeOffset.UtcNow });
            chapterSync.Wake(); // каталог показує лише мангу з розділами: одразу шукаємо їх для нових тайтлів
        }
        catch (OperationCanceledException)
        {
            Update(x => x with { Status = "Cancelled", CurrentTitle = null, FinishedAt = DateTimeOffset.UtcNow });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Manga bulk import failed");
            Update(x => x with
            {
                Status = "Failed", CurrentTitle = null, FinishedAt = DateTimeOffset.UtcNow,
                LastError = "Не вдалося отримати список манги з AniList. Перевірте інтернет і повторіть імпорт.",
            });
        }
        finally
        {
            lock (_gate) { _cts?.Dispose(); _cts = null; }
        }
    }

    private async Task ImportTopAsync(int count, bool includeAdult, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var rank = 0;
        for (var page = 1; rank < count; page++)
        {
            ct.ThrowIfCancellationRequested();
            Update(x => x with { CurrentTitle = $"AniList: сторінка {page}" });
            var query = "query ($page: Int!, $perPage: Int!) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage } " +
                        $"media(type: MANGA, format: MANGA, sort: POPULARITY_DESC{(includeAdult ? "" : ", isAdult: false")}) {{ {Fields} }} }} }}";
            using var doc = await PostAsync(query, new { page, perPage = 50 }, ct);
            var pg = doc.RootElement.GetProperty("data").GetProperty("Page");
            var batch = new List<(JsonElement Media, int Rank)>();
            foreach (var media in pg.GetProperty("media").EnumerateArray())
            {
                if (rank >= count) break;
                batch.Add((media, ++rank));
            }
            foreach (var (media, r) in batch)
            {
                var (_, created) = await UpsertAsync(db, media, r, ct);
                Update(x => x with
                {
                    Processed = x.Processed + 1, Imported = x.Imported + (created ? 1 : 0), Skipped = x.Skipped + (created ? 0 : 1),
                    CurrentTitle = media.GetProperty("title").TryGetProperty("english", out var e) && e.ValueKind == JsonValueKind.String ? e.GetString() : null,
                });
            }
            await db.SaveChangesAsync(ct);
            await EnsureGenresAsync(db, batch.SelectMany(b => Genres(b.Media)), ct);
            if (batch.Count == 0 || !pg.GetProperty("pageInfo").GetProperty("hasNextPage").GetBoolean()) break;
            await Task.Delay(1200, ct); // обмеження AniList: ~90 запитів на хвилину
        }
    }

    /// <summary>Імпорт однієї манги за AniList ID. Повертає null, якщо такого тайтлу немає.</summary>
    public async Task<Manga?> ImportOneAsync(int aniListId, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var query = $"query ($id: Int) {{ Media(id: $id, type: MANGA) {{ {Fields} }} }}";
        using var doc = await PostAsync(query, new { id = aniListId }, ct);
        if (!doc.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object ||
            !data.TryGetProperty("Media", out var media) || media.ValueKind != JsonValueKind.Object) return null;
        var maxPop = await db.Manga.MaxAsync(m => (int?)m.Popularity, ct) ?? 0;
        var existing = await db.Manga.FindAsync([aniListId], ct);
        var (manga, _) = await UpsertAsync(db, media, existing?.Popularity > 0 ? existing.Popularity : maxPop + 1, ct);
        await db.SaveChangesAsync(ct);
        await EnsureGenresAsync(db, Genres(media), ct);
        return manga;
    }

    private static IEnumerable<string> Genres(JsonElement media) =>
        media.TryGetProperty("genres", out var g) && g.ValueKind == JsonValueKind.Array
            ? g.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Length > 0) : [];

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    private static int? Num(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : null;

    private static async Task<(Manga Manga, bool Created)> UpsertAsync(AppDbContext db, JsonElement media, int rank, CancellationToken ct)
    {
        var id = media.GetProperty("id").GetInt32();
        var t = media.GetProperty("title");
        var romaji = Str(t, "romaji");
        var title = Str(t, "english") ?? romaji ?? Str(t, "native") ?? $"Manga {id}";
        var cover = media.TryGetProperty("coverImage", out var ci) && ci.ValueKind == JsonValueKind.Object
            ? Str(ci, "large") ?? Str(ci, "extraLarge") : null;
        var genres = Genres(media).Distinct().ToArray();

        var manga = await db.Manga.FindAsync([id], ct);
        if (manga != null)
        {
            manga.Popularity = rank;
            if (string.IsNullOrEmpty(manga.Cover)) manga.Cover = cover;
            if (manga.Genres.Length == 0) manga.Genres = genres;
            manga.Chapters ??= Num(media, "chapters");
            manga.Volumes ??= Num(media, "volumes");
            MangaMetaService.Apply(manga, media);
            return (manga, false);
        }
        manga = new Manga
        {
            Id = id, Title = title, Romaji = romaji ?? title, Native = Str(t, "native"), Cover = cover, Genres = genres,
            Chapters = Num(media, "chapters"), Volumes = Num(media, "volumes"),
            Url = Str(media, "siteUrl") ?? $"https://anilist.co/manga/{id}", Popularity = rank,
        };
        MangaMetaService.Apply(manga, media);
        manga.AgeRating ??= manga.Genres.Contains("Hentai") ? "18+" : "Не 18+";
        db.Manga.Add(manga);
        return (manga, true);
    }

    // Жанри манги мають існувати в таблиці жанрів, щоб рахуватися на сторінці жанрів
    private static async Task EnsureGenresAsync(AppDbContext db, IEnumerable<string> names, CancellationToken ct)
    {
        var distinct = names.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (distinct.Count == 0) return;
        var have = (await db.Genres.Select(g => g.Name).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var added = false;
        foreach (var n in distinct.Where(n => !have.Contains(n))) { db.Genres.Add(new Genre { Name = n }); added = true; }
        if (added) await db.SaveChangesAsync(ct);
    }

    private async Task<JsonDocument> PostAsync(string query, object variables, CancellationToken ct)
    {
        var http = httpFactory.CreateClient("anilist");
        for (var attempt = 1; attempt <= 5; attempt++)
        {
            using var content = new StringContent(JsonSerializer.Serialize(new { query, variables }), Encoding.UTF8, "application/json");
            using var resp = await http.PostAsync("", content, ct);
            if (resp.StatusCode == HttpStatusCode.TooManyRequests && attempt < 5)
            {
                var wait = resp.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(30);
                await Task.Delay(wait > TimeSpan.FromMinutes(1) ? TimeSpan.FromMinutes(1) : wait, ct);
                continue;
            }
            if (resp.StatusCode == HttpStatusCode.NotFound)
                return JsonDocument.Parse("""{"data":{"Media":null}}""");
            resp.EnsureSuccessStatusCode();
            return JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
        }
        throw new HttpRequestException("AniList: забагато запитів.");
    }
}
