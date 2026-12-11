using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

/// <summary>
/// Додаткові дані манги з AniList: рік, країна, рейтинг і вік (18+ / не 18+), щоб картка манги була як картка аніме.
/// Для тайтлів, імпортованих раніше, дані підтягуються самі, коли їх показують у каталозі (один запит на сторінку).
/// </summary>
public class MangaMetaService(AppDbContext db, IHttpClientFactory httpFactory)
{
    public const string FieldsGraphQl = "startDate { year } countryOfOrigin averageScore isAdult";
    private static readonly ConcurrentDictionary<int, DateTime> Tried = new();

    public static string? CountryName(string? code) => code switch
    {
        "JP" => "Японія", "CN" => "Китай", "KR" => "Південна Корея", "TW" => "Тайвань",
        null or "" => null, var c => c,
    };

    /// <summary>Записує в мангу дані з AniList-об'єкта media. Порожні значення наявні дані не стирають.</summary>
    public static void Apply(Manga m, JsonElement media)
    {
        if (media.TryGetProperty("startDate", out var sd) && sd.ValueKind == JsonValueKind.Object &&
            sd.TryGetProperty("year", out var y) && y.ValueKind == JsonValueKind.Number) m.Year = y.GetInt32();
        if (media.TryGetProperty("countryOfOrigin", out var c) && c.ValueKind == JsonValueKind.String) m.Country = CountryName(c.GetString());
        if (media.TryGetProperty("averageScore", out var sc) && sc.ValueKind == JsonValueKind.Number) m.Rating = sc.GetInt32() / 10.0;
        if (media.TryGetProperty("isAdult", out var ad) && ad.ValueKind is JsonValueKind.True or JsonValueKind.False)
            m.AgeRating = ad.GetBoolean() ? "18+" : "Не 18+";
    }

    /// <summary>Тайтли з переданого списку, для яких ще немає року/рейтингу і які не пробували оновити останні 6 годин.</summary>
    public async Task<int> EnrichAsync(IEnumerable<int> ids, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var wanted = ids.Where(id => id < 1_000_000 && (!Tried.TryGetValue(id, out var t) || now - t > TimeSpan.FromHours(6))).Distinct().Take(50).ToList();
        if (wanted.Count == 0) return 0;
        foreach (var id in wanted) Tried[id] = now;

        var http = httpFactory.CreateClient("anilist");
        var query = "query ($ids: [Int], $n: Int) { Page(page: 1, perPage: $n) { media(id_in: $ids, type: MANGA) { id " + FieldsGraphQl + " } } }";
        using var content = new StringContent(JsonSerializer.Serialize(new { query, variables = new { ids = wanted, n = wanted.Count } }), Encoding.UTF8, "application/json");
        using var resp = await http.PostAsync("", content, ct);
        if (!resp.IsSuccessStatusCode) return 0;
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
        if (!doc.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object ||
            !data.TryGetProperty("Page", out var pg) || pg.ValueKind != JsonValueKind.Object) return 0;

        var found = new Dictionary<int, JsonElement>();
        foreach (var media in pg.GetProperty("media").EnumerateArray()) found[media.GetProperty("id").GetInt32()] = media;
        var rows = await db.Manga.Where(m => wanted.Contains(m.Id)).ToListAsync(ct);
        foreach (var m in rows)
            if (found.TryGetValue(m.Id, out var media)) Apply(m, media);
        await db.SaveChangesAsync(ct);
        return rows.Count;
    }
}
