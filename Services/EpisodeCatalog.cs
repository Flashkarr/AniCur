using System.Globalization;
using System.Text.RegularExpressions;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.AniList;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public static class EpisodeCatalog
{
    /// <summary>
    /// Демо-відео для перевірки плеєра (файл Media/videos/demo.mp4). Саме воно нікуди не додається: адмін сам обирає його в серії!!!
    /// (кнопка «Додати демо-відео») або одним натисканням для серій без відео.
    /// </summary>
    public const string DemoUrl = "/media/videos/demo.mp4";

    public static bool DemoExists(string contentRoot) => File.Exists(Path.Combine(contentRoot, "Media", "videos", "demo.mp4"));

    /// <summary>
    /// Створює відсутні серії 1…N (N = кількість серій аніме, а якщо вона невідома — 12). Якщо attachDemo = true (лише за явною
    /// командою адміна), ще й додає демо-відео серіям, у яких немає відтворюваного джерела. animeId = null — для всього каталогу.
    /// Одним SQL-запитом, тому швидко. Справжні відео та вже наявні серії не змінюються.
    /// </summary>
    public static async Task<(int Created, int Demo)> PrepareAsync(AppDbContext db, int? animeId, bool attachDemo, CancellationToken ct)
    {
        var animeFilter = animeId.HasValue ? $"AND a.\"Id\" = {animeId.Value}" : "";
        var episodeFilter = animeId.HasValue ? $"AND e.\"AnimeId\" = {animeId.Value}" : "";
        var created = await db.Database.ExecuteSqlRawAsync(
            "INSERT INTO \"AnimeEpisodes\" (\"AnimeId\", \"Number\", \"Title\", \"Edited\", \"Revision\") " +
            "SELECT a.\"Id\", g.n::numeric, 'Серія ' || g.n, TRUE, gen_random_uuid() " +
            "FROM \"Anime\" a CROSS JOIN LATERAL generate_series(1, LEAST(COALESCE(NULLIF(a.\"Episodes\", 0), 12), 500)) AS g(n) " +
            "WHERE NOT EXISTS (SELECT 1 FROM \"AnimeEpisodes\" x WHERE x.\"AnimeId\" = a.\"Id\" AND x.\"Number\" = g.n::numeric) " + animeFilter, ct);
        var demo = 0;
        if (attachDemo)
            demo = await db.Database.ExecuteSqlRawAsync(
                "INSERT INTO \"EpisodeSources\" (\"AnimeEpisodeId\", \"Label\", \"Type\", \"Url\", \"Imported\") " +
                "SELECT e.\"Id\", 'Демо-відео', 'video', '" + DemoUrl + "', FALSE FROM \"AnimeEpisodes\" e " +
                "WHERE NOT EXISTS (SELECT 1 FROM \"EpisodeSources\" s WHERE s.\"AnimeEpisodeId\" = e.\"Id\" AND (s.\"Type\" IN ('video', 'embed'))) " + episodeFilter, ct);
        return (created, demo);
    }

    // AniList provides a display title, without a separate episode number.
    private static readonly Regex NumberInTitle = new(@"^\s*(?:Episode|Ep\.?)\s+(\d+(?:\.\d+)?)\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static bool IsHttps(string? value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == "https" &&
        uri.Host.Length > 0 && uri.UserInfo.Length == 0 && !value!.Contains('\\');

    private static string? ProviderUrl(string? value)
    {
        if (value?.StartsWith("http://", StringComparison.OrdinalIgnoreCase) == true)
            value = "https://" + value[7..];
        return IsHttps(value) ? value : null;
    }

    public static Task LockAsync(AppDbContext db, int animeId, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Anime\" WHERE \"Id\" = {animeId} FOR UPDATE", ct);

    // Caller owns the transaction. AniList дає лише назви та прев'ю серій: посилання на сторонні сервіси (Crunchyroll тощо)
    // на сайт більше не потрапляють, відео додається тільки в адмінці. Серії, яких немає в AniList, не видаляються.
    public static async Task MergeAsync(AppDbContext db, Anime anime, List<StreamingEpisode?>? incoming, CancellationToken ct)
    {
        if (incoming == null) return;
        await LockAsync(db, anime.Id, ct);
        var episodes = await db.AnimeEpisodes.Where(e => e.AnimeId == anime.Id).ToListAsync(ct);
        foreach (var item in incoming)
        {
            if (item == null) continue;
            var title = item.Title?.Trim();
            var match = NumberInTitle.Match(title ?? "");
            decimal? number = decimal.TryParse(match.Groups[1].Value, NumberStyles.AllowDecimalPoint,
                CultureInfo.InvariantCulture, out var n) ? n : null;
            if (!number.HasValue) continue;

            var episode = episodes.FirstOrDefault(e => e.Number == number);
            if (episode == null)
            {
                episode = new AnimeEpisode { AnimeId = anime.Id, Number = number, Title = title ?? "Серія" };
                episodes.Add(episode);
                db.AnimeEpisodes.Add(episode);
            }

            var thumbnail = ProviderUrl(item.Thumbnail);
            if (!episode.Edited && ((title != null && title != episode.Title) ||
                (thumbnail != null && thumbnail != episode.Thumbnail)))
            {
                episode.Title = title ?? episode.Title;
                episode.Thumbnail = thumbnail ?? episode.Thumbnail;
                episode.Revision = Guid.NewGuid();
            }
        }
        anime.EpisodesSyncedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
    }
}
