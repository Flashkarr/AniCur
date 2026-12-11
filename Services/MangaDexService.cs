using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public sealed record MangaDexImportResult(bool Found, int Total, int Added);

public sealed record MangaDexPages(string BaseUrl, string Hash, string[] Files, DateTime At);

/// <summary>
/// Підбирає розділи манги з публічного API MangaDex. Сторінки на сервер не копіюються:
/// адреси зображень отримуються у момент читання. Використовується і в адмінці, і автоматично на сторінці манги.
/// </summary>
public class MangaDexService(AppDbContext db, IHttpClientFactory httpFactory)
{
    // Коли востаннє пробували підтягнути розділи (щоб не дзвонити на MangaDex при кожному відкритті сторінки)
    private static readonly ConcurrentDictionary<int, DateTime> LastTry = new();

    /// <summary>true, якщо автоматичне підтягування для цієї манги не пробувалось останні 15 хвилин.</summary>
    public static bool ShouldAutoSync(int mangaId)
    {
        var now = DateTime.UtcNow;
        var take = false;
        LastTry.AddOrUpdate(mangaId, _ => { take = true; return now; },
            (_, prev) => { if (now - prev > TimeSpan.FromMinutes(15)) { take = true; return now; } return prev; });
        return take;
    }

    /// <summary>Ручне оновлення: не частіше ніж раз на хвилину для однієї манги.</summary>
    public static bool ShouldManualSync(int mangaId)
    {
        var now = DateTime.UtcNow;
        var take = false;
        LastTry.AddOrUpdate(mangaId, _ => { take = true; return now; },
            (_, prev) => { if (now - prev > TimeSpan.FromMinutes(1)) { take = true; return now; } return prev; });
        return take;
    }

    // Адреси сторінок розділу діють недовго, тому кешуємо їх у пам'яті на 10 хвилин (ліміт at-home: 60 запитів/хв)
    private static readonly ConcurrentDictionary<string, MangaDexPages> PageCache = new();
    private static readonly ConcurrentDictionary<string, string?> GroupCache = new();

    /// <summary>Сервер зображень і імена файлів сторінок розділу (force — отримати інший сервер, якщо попередній не відповів).</summary>
    public async Task<MangaDexPages> GetPagesAsync(string chapterId, bool force, CancellationToken ct)
    {
        if (!force && PageCache.TryGetValue(chapterId, out var cached) && DateTime.UtcNow - cached.At < TimeSpan.FromMinutes(10))
            return cached;
        var http = httpFactory.CreateClient("mangadex");
        using var resp = await http.GetAsync($"at-home/server/{chapterId}", ct);
        resp.EnsureSuccessStatusCode();
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
        var root = doc.RootElement;
        var chapter = root.GetProperty("chapter");
        var files = chapter.GetProperty("data").EnumerateArray().Select(f => f.GetString() ?? "").Where(f => f.Length > 0).ToArray();
        var baseUrl = root.GetProperty("baseUrl").GetString()!.TrimEnd('/');
        // Бекенд ходить лише на офіційні сервери зображень MangaDex
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var baseUri) || baseUri.Scheme != Uri.UriSchemeHttps ||
            !(baseUri.Host.EndsWith(".mangadex.network", StringComparison.OrdinalIgnoreCase) || baseUri.Host.EndsWith(".mangadex.org", StringComparison.OrdinalIgnoreCase)))
            throw new HttpRequestException("Невідомий сервер зображень MangaDex.");
        var pages = new MangaDexPages(baseUrl, chapter.GetProperty("hash").GetString()!, files, DateTime.UtcNow);
        PageCache[chapterId] = pages;
        return pages;
    }

    /// <summary>Назва групи, яка переклала розділ (MangaDex вимагає вказувати автора перекладу). null, якщо не вдалося дізнатися.</summary>
    public async Task<string?> GetGroupAsync(string chapterId, CancellationToken ct)
    {
        if (GroupCache.TryGetValue(chapterId, out var known)) return known;
        try
        {
            var http = httpFactory.CreateClient("mangadex");
            using var resp = await http.GetAsync($"chapter/{chapterId}?includes[]=scanlation_group", ct);
            if (!resp.IsSuccessStatusCode) return null;
            using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
            string? name = null;
            if (doc.RootElement.GetProperty("data").TryGetProperty("relationships", out var rels))
                foreach (var rel in rels.EnumerateArray())
                    if (rel.GetProperty("type").GetString() == "scanlation_group" && rel.TryGetProperty("attributes", out var attr) &&
                        attr.ValueKind == JsonValueKind.Object && attr.TryGetProperty("name", out var n))
                    { name = n.GetString(); break; }
            GroupCache[chapterId] = name;
            return name;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException)
        {
            return null;
        }
    }

    public async Task<MangaDexImportResult> ImportChaptersAsync(Manga manga, CancellationToken ct)
    {
        var result = await ImportCoreAsync(manga, ct);
        // Запам'ятовуємо, що перевірку виконано (помилки мережі сюди не доходять і дозволяють повторити спробу)
        await db.Manga.Where(x => x.Id == manga.Id)
            .ExecuteUpdateAsync(u => u.SetProperty(x => x.ChaptersCheckedAt, (DateTime?)DateTime.UtcNow), ct);
        return result;
    }

    private async Task<MangaDexImportResult> ImportCoreAsync(Manga manga, CancellationToken ct)
    {
        var http = httpFactory.CreateClient("mangadex");
        var mdId = await FindMangaDexIdAsync(http, manga, ct);
        if (mdId == null) return new MangaDexImportResult(false, 0, 0);

        // Усі розділи (постранично), без розділів-посилань на зовнішні сайти
        var found = new Dictionary<string, (decimal? Number, string Title, string Lang, string ExternalId)>();
        for (var offset = 0; offset < 5000; offset += 500)
        {
            var url = $"manga/{mdId}/feed?translatedLanguage[]=uk&translatedLanguage[]=en&order[chapter]=asc&limit=500&offset={offset}" +
                      "&includeExternalUrl=0&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica";
            using var resp = await http.GetAsync(url, ct);
            if ((int)resp.StatusCode == 429 || (int)resp.StatusCode >= 500) resp.EnsureSuccessStatusCode(); // тимчасово: не рахувати за «розділів немає»
            if (!resp.IsSuccessStatusCode) break;
            using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
            var data = doc.RootElement.GetProperty("data");
            foreach (var item in data.EnumerateArray())
            {
                var attr = item.GetProperty("attributes");
                var pagesCount = attr.TryGetProperty("pages", out var p) && p.ValueKind == JsonValueKind.Number ? p.GetInt32() : 0;
                if (pagesCount <= 0) continue;
                var lang = attr.GetProperty("translatedLanguage").GetString() ?? "en";
                var chText = attr.TryGetProperty("chapter", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : null;
                decimal? num = decimal.TryParse(chText, NumberStyles.Number, CultureInfo.InvariantCulture, out var d) ? d : null;
                var title = attr.TryGetProperty("title", out var t) && t.ValueKind == JsonValueKind.String ? t.GetString() ?? "" : "";
                var key = num?.ToString(CultureInfo.InvariantCulture) ?? "id:" + item.GetProperty("id").GetString();
                // Для одного номера лишаємо один розділ; українська мова має пріоритет
                if (found.TryGetValue(key, out var existing) && !(existing.Lang != "uk" && lang == "uk")) continue;
                found[key] = (num, title, lang, item.GetProperty("id").GetString()!);
            }
            if (data.GetArrayLength() < 500) break;
        }

        var existingIds = (await db.MangaChapters.Where(c => c.MangaId == manga.Id && c.ExternalId != null)
            .Select(c => c.ExternalId!).ToListAsync(ct)).ToHashSet();
        var added = 0;
        foreach (var f in found.Values.Where(v => !existingIds.Contains(v.ExternalId)))
        {
            db.MangaChapters.Add(new MangaChapter
            {
                MangaId = manga.Id, Number = f.Number, Title = f.Title, Language = f.Lang,
                Source = "mangadex", ExternalId = f.ExternalId, PageCount = 0,
            });
            added++;
        }
        await db.SaveChangesAsync(ct);
        return new MangaDexImportResult(true, found.Count, added);
    }

    private static async Task<string?> FindMangaDexIdAsync(HttpClient http, Manga manga, CancellationToken ct)
    {
        foreach (var title in new[] { manga.Title, manga.Romaji }.Where(t => !string.IsNullOrWhiteSpace(t)).Distinct())
        {
            using var resp = await http.GetAsync($"manga?title={Uri.EscapeDataString(title)}&limit=10&order[relevance]=desc", ct);
            if ((int)resp.StatusCode == 429 || (int)resp.StatusCode >= 500) resp.EnsureSuccessStatusCode();
            if (!resp.IsSuccessStatusCode) continue;
            using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
            foreach (var item in doc.RootElement.GetProperty("data").EnumerateArray())
            {
                var attr = item.GetProperty("attributes");
                var names = new List<string>();
                foreach (var t in attr.GetProperty("title").EnumerateObject()) names.Add(t.Value.GetString() ?? "");
                foreach (var alt in attr.GetProperty("altTitles").EnumerateArray())
                    foreach (var t in alt.EnumerateObject()) names.Add(t.Value.GetString() ?? "");
                if (names.Any(n => string.Equals(n, title, StringComparison.OrdinalIgnoreCase) || SameTitle(n, title)))
                    return item.GetProperty("id").GetString();
            }
        }
        return null;
    }

    /// <summary>Назви збігаються з точністю до регістру, розділових знаків і пробілів (щоб не підставити розділи чужого тайтлу).</summary>
    private static bool SameTitle(string a, string b)
    {
        static string Norm(string s) => new(s.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());
        var x = Norm(a);
        var y = Norm(b);
        return x.Length >= 3 && x == y;
    }
}
