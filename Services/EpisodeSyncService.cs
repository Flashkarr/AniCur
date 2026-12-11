using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public sealed record JikanEpisode(int Number, string? Title);

public sealed record EpisodeSyncResult(int Streaming, int Titles, int Total);

/// <summary>
/// Автоматично підтягує список серій аніме (як MangaDexService для розділів манги):
/// AniList дає посилання на сервіси перегляду, Jikan (MyAnimeList) — номери та назви всіх серій.
/// Кожна серія отримує посилання на сервіси, де аніме можна дивитися. Демо-відео сюди більше не додається:
/// його адмін обирає сам. Власні правки адміністратора (назви, відео) не перезаписуються.
/// </summary>
public class EpisodeSyncService(AppDbContext db, AniListService aniList, IHttpClientFactory httpFactory)
{
    private static readonly ConcurrentDictionary<int, DateTime> LastTry = new();
    private static readonly Regex Placeholder = new(@"^\s*(?:Серія|Episode|Ep\.?)\s*\d+(?:\.\d+)?\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>true, якщо автоматичне оновлення цього аніме не пробувалось останні 15 хвилин (щоб не дзвонити назовні при кожному відкритті сторінки).</summary>
    public static bool ShouldAuto(int animeId)
    {
        var now = DateTime.UtcNow;
        var take = false;
        LastTry.AddOrUpdate(animeId, _ => { take = true; return now; },
            (_, prev) => { if (now - prev > TimeSpan.FromMinutes(15)) { take = true; return now; } return prev; });
        return take;
    }

    public async Task<EpisodeSyncResult> SyncAsync(Anime anime, CancellationToken ct)
    {
        var media = await aniList.GetAnimeByIdAsync(anime.AniListId, ct)
            ?? throw new HttpRequestException("AniList не повернув даних про аніме.");
        // Jikan — додатковий і необов'язковий: якщо він недоступний, серії все одно створяться
        var titles = new List<JikanEpisode>();
        if (media.IdMal is > 0)
        {
            try { titles = await GetJikanEpisodesAsync(media.IdMal.Value, ct); }
            catch (Exception ex) when (!ct.IsCancellationRequested &&
                ex is HttpRequestException or JsonException or KeyNotFoundException or InvalidOperationException or OperationCanceledException) { }
        }

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await EpisodeCatalog.MergeAsync(db, anime, media.StreamingEpisodes ?? [], ct);
        if (titles.Count > 0)
        {
            var episodes = await db.AnimeEpisodes.Where(e => e.AnimeId == anime.Id).ToListAsync(ct);
            foreach (var t in titles)
            {
                if (string.IsNullOrWhiteSpace(t.Title)) continue;
                var number = (decimal)t.Number;
                var title = t.Title.Trim();
                var ep = episodes.FirstOrDefault(e => e.Number == number);
                if (ep == null)
                {
                    ep = new AnimeEpisode { AnimeId = anime.Id, Number = number, Title = title };
                    episodes.Add(ep);
                    db.AnimeEpisodes.Add(ep);
                }
                else if (Placeholder.IsMatch(ep.Title) && ep.Title != title)
                {
                    ep.Title = title;
                    ep.Revision = Guid.NewGuid();
                }
            }
            if ((anime.Episodes ?? 0) == 0) anime.Episodes = Math.Min(titles.Max(t => t.Number), 2000);
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);

        await EpisodeCatalog.PrepareAsync(db, anime.Id, false, ct);

        var total = await db.AnimeEpisodes.CountAsync(e => e.AnimeId == anime.Id, ct);
        return new EpisodeSyncResult(media.StreamingEpisodes?.Count ?? 0, titles.Count, total);
    }

    /// <summary>Список серій з Jikan: до 5 сторінок по 100 серій. Номер серії = mal_id запису.</summary>
    private async Task<List<JikanEpisode>> GetJikanEpisodesAsync(int malId, CancellationToken ct)
    {
        var http = httpFactory.CreateClient("jikan");
        var list = new List<JikanEpisode>();
        for (var page = 1; page <= 5; page++)
        {
            using var resp = await http.GetAsync($"anime/{malId}/episodes?page={page}", ct);
            if (resp.StatusCode == HttpStatusCode.TooManyRequests)
            {
                await Task.Delay(1200, ct); // Jikan: не більше 3 запитів на секунду
                using var retry = await http.GetAsync($"anime/{malId}/episodes?page={page}", ct);
                if (!retry.IsSuccessStatusCode) break;
                if (!Read(await retry.Content.ReadAsStringAsync(ct), list)) break;
            }
            else
            {
                if (!resp.IsSuccessStatusCode) break;
                if (!Read(await resp.Content.ReadAsStringAsync(ct), list)) break;
            }
            await Task.Delay(400, ct);
        }
        return list;

        // повертає true, якщо є наступна сторінка
        static bool Read(string json, List<JikanEpisode> into)
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Array)
                foreach (var item in data.EnumerateArray())
                {
                    if (!item.TryGetProperty("mal_id", out var id) || id.ValueKind != JsonValueKind.Number) continue;
                    var title = item.TryGetProperty("title", out var t) && t.ValueKind == JsonValueKind.String ? t.GetString() : null;
                    into.Add(new JikanEpisode(id.GetInt32(), title));
                }
            return root.TryGetProperty("pagination", out var pg) && pg.TryGetProperty("has_next_page", out var next) && next.ValueKind == JsonValueKind.True;
        }
    }
}
