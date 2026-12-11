using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

public record SourceInput([Required, MaxLength(160)] string Label, [Required] string Type, [Required, MaxLength(4096)] string Url);
public class EpisodeInput
{
    [Required, MaxLength(500)] public string Title { get; set; } = "";
    [Range(typeof(decimal), "0", "1000000")] public decimal? Number { get; set; }
    [MaxLength(4096)] public string? Thumbnail { get; set; }
    [Range(0, 86400)] public int? OutroStart { get; set; }
    public Guid? Revision { get; set; }
    [Required] public List<SourceInput> Sources { get; set; } = [];
}

public class BulkItem
{
    [Range(typeof(decimal), "0", "1000000")] public decimal Number { get; set; }
    [MaxLength(500)] public string? Title { get; set; }
    [MaxLength(160)] public string? Label { get; set; }
    public string? Type { get; set; }
    [MaxLength(4096)] public string? Url { get; set; }
}
public class BulkInput { public List<BulkItem> Items { get; set; } = []; }

[ApiController]
[Route("api/admin/anime/{animeId:int}/episodes")]
[Authorize(Roles = "Admin")]
public class EpisodesController(AppDbContext db, EpisodeSyncService episodeSync, IConfiguration config, IWebHostEnvironment env) : ControllerBase
{
    private const string DemoUrl = EpisodeCatalog.DemoUrl;

    private sealed class EpisodeView
    {
        public int Id { get; set; }
        public decimal? Number { get; set; }
        public string Title { get; set; } = "";
        public string? Thumbnail { get; set; }
        public Guid Revision { get; set; }
        public int? OutroStart { get; set; }
        public bool Placeholder { get; set; }
        public List<object> Sources { get; set; } = [];
        public bool HasPlayable { get; set; }
    }

    /// <summary>
    /// Серії аніме. Для сайту (без raw): якщо серій у базі менше, ніж вказано в аніме, відсутні номери додаються як «заготовки».
    /// Демо-відео сюди не підставляється: серія показує лише те, що в ній є (власне відео, вбудований плеєр, офіційні посилання).
    /// Відео додається в адмінці (файл, пряме посилання, вбудований плеєр) або обирається демо — явно, кнопкою.
    /// </summary>
    [HttpGet("~/api/anime/{animeId:int}/episodes")]
    [AllowAnonymous]
    public async Task<IActionResult> List(int animeId, [FromQuery] string? raw = null, CancellationToken ct = default)
    {
        // raw=1 / raw=true / raw=yes: як є в базі, без «заготовок» і демо (для адмінки)
        var asRaw = raw is "1" or "true" or "True" or "yes";
        var total = await db.Anime.AsNoTracking().Where(a => a.Id == animeId).Select(a => new { a.Episodes, a.EpisodesSyncedAt }).FirstOrDefaultAsync(ct);
        if (total == null) return NotFound();

        // Як розділи манги: при відкритті аніме список серій (з назвами) підтягується автоматично з AniList та Jikan.
        // Не частіше, ніж раз на 15 хвилин, і не довше 10 секунд; якщо зовнішні сервіси недоступні, сторінка просто відкривається з тим, що є.
        if (!asRaw && (total.EpisodesSyncedAt == null || total.EpisodesSyncedAt < DateTime.UtcNow.AddDays(-7)) && EpisodeSyncService.ShouldAuto(animeId))
        {
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(10));
                var anime = await db.Anime.FindAsync([animeId], cts.Token);
                if (anime != null) await episodeSync.SyncAsync(anime, cts.Token);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested &&
                ex is HttpRequestException or JsonException or OperationCanceledException or DbUpdateException or InvalidOperationException)
            {
                db.ChangeTracker.Clear();
            }
            total = await db.Anime.AsNoTracking().Where(a => a.Id == animeId).Select(a => new { a.Episodes, a.EpisodesSyncedAt }).FirstAsync(ct);
        }
        var rows = await db.AnimeEpisodes.AsNoTracking().Where(e => e.AnimeId == animeId)
            .OrderBy(e => e.Number == null).ThenBy(e => e.Number).ThenBy(e => e.Id)
            .Select(e => new { e.Id, e.Number, e.Title, e.Thumbnail, e.Revision, e.OutroStart,
                Sources = e.Sources.OrderBy(s => s.Id).Select(s => new { s.Id, s.Label, s.Type, s.Url, s.Imported, Demo = s.Url == DemoUrl }).ToList() })
            .ToListAsync(ct);
        if (asRaw) return Ok(rows);

        var list = rows.Select(r => new EpisodeView
        {
            Id = r.Id, Number = r.Number, Title = r.Title, Thumbnail = r.Thumbnail, Revision = r.Revision, OutroStart = r.OutroStart,
            Sources = r.Sources.Cast<object>().ToList(),
            HasPlayable = r.Sources.Any(x => x.Type is "video" or "embed"),
        }).ToList();

        // Серії, яких ще немає в базі (наприклад, AniList був недоступний), показуються як «заготовки» без відео
        var count = Math.Clamp(total.Episodes ?? 0, 0, 500);
        if (count == 0 && list.Count == 0) count = 1; // фільм або аніме без відомої кількості серій
        var have = list.Where(e => e.Number.HasValue).Select(e => e.Number!.Value).ToHashSet();
        for (var n = 1; n <= count; n++)
            if (!have.Contains(n))
                list.Add(new EpisodeView { Id = -n, Number = n, Title = $"Серія {n}", Revision = Guid.Empty, Placeholder = true });
        list = list.OrderBy(e => e.Number == null).ThenBy(e => e.Number).ThenBy(e => e.Id < 0 ? 1 : 0).ToList();
        return Ok(list);
    }

    private string? ValidateSource(string? type, string? url)
    {
        if (string.IsNullOrWhiteSpace(url) || type is not ("embed" or "video"))
            return "Перевірте тип джерела та посилання.";
        var local = type == "video" && IsLocalVideo(url);
        if (!local && !EpisodeCatalog.IsHttps(url)) return "Посилання має бути HTTPS або файлом із /media/videos/.";
        if (type == "embed" && !(config.GetSection("Playback:EmbedHosts").Get<string[]>() ?? [])
            .Contains(new Uri(url).IdnHost, StringComparer.OrdinalIgnoreCase))
            return "Домен плеєра має бути дозволений у Playback:EmbedHosts.";
        return null;
    }

    /// <summary>
    /// Створити всі серії 1…N цього аніме. Демо-відео додається серіям без відео лише тоді, коли адмін сам цього захотів (?demo=true).
    /// </summary>
    [HttpPost("prepare")]
    public async Task<IActionResult> Prepare(int animeId, [FromQuery] string? demo = null, CancellationToken ct = default)
    {
        if (!await db.Anime.AnyAsync(a => a.Id == animeId, ct)) return NotFound();
        var withDemo = (demo is "1" or "true" or "True" or "yes") && EpisodeCatalog.DemoExists(env.ContentRootPath);
        var (created, attached) = await EpisodeCatalog.PrepareAsync(db, animeId, withDemo, ct);
        return Ok(new { created, demo = attached });
    }

    /// <summary>
    /// Масове додавання: для кожного номера створює серію, якщо її ще немає, і (якщо вказано url) додає або оновлює відеоджерело.
    /// Без url просто створює серії. Підходить для «створити серії 1…N», «шаблон посилань» і «завантажити пачку файлів».
    /// </summary>
    [HttpPost("bulk")]
    public async Task<IActionResult> Bulk(int animeId, BulkInput input, CancellationToken ct)
    {
        if (input.Items.Count is 0 or > 2000) return BadRequest(new { message = "Передайте від 1 до 2000 серій." });
        foreach (var it in input.Items)
        {
            if (string.IsNullOrWhiteSpace(it.Url)) continue;
            var err = ValidateSource(it.Type ?? "video", it.Url);
            if (err != null) return BadRequest(new { message = $"Серія {it.Number}: {err}" });
        }

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await EpisodeCatalog.LockAsync(db, animeId, ct);
        if (!await db.Anime.AnyAsync(a => a.Id == animeId, ct)) return NotFound();
        var episodes = await db.AnimeEpisodes.Include(e => e.Sources).Where(e => e.AnimeId == animeId).ToListAsync(ct);
        int created = 0, attached = 0;
        foreach (var it in input.Items.GroupBy(i => i.Number).Select(g => g.Last()))
        {
            var ep = episodes.FirstOrDefault(e => e.Number == it.Number);
            if (ep == null)
            {
                ep = new AnimeEpisode { AnimeId = animeId, Number = it.Number, Edited = true,
                    Title = string.IsNullOrWhiteSpace(it.Title) ? $"Серія {it.Number}" : it.Title.Trim() };
                episodes.Add(ep); db.AnimeEpisodes.Add(ep); created++;
            }
            if (string.IsNullOrWhiteSpace(it.Url)) continue;
            var type = it.Type ?? "video";
            var label = string.IsNullOrWhiteSpace(it.Label) ? "Переглядати" : it.Label.Trim();
            var src = ep.Sources.FirstOrDefault(s => !s.Imported && s.Label == label && s.Type == type)
                ?? ep.Sources.FirstOrDefault(s => s.Url == it.Url);
            if (it.Url != DemoUrl && (type is "video" or "embed"))
                ep.Sources.RemoveAll(x => x.Url == DemoUrl); // справжнє відео заміняє демо
            if (src == null) { ep.Sources.Add(new EpisodeSource { Label = label, Type = type, Url = it.Url! }); }
            else if (!ep.Sources.Any(s => s != src && s.Url == it.Url)) { src.Url = it.Url!; src.Type = type; src.Label = label; }
            ep.Edited = true;
            ep.Revision = Guid.NewGuid();
            attached++;
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Ok(new { created, attached, total = episodes.Count });
    }

    [HttpPost("sync")]
    public async Task<IActionResult> Sync(int animeId, CancellationToken ct)
    {
        var anime = await db.Anime.FindAsync([animeId], ct);
        if (anime == null) return NotFound();
        try
        {
            var result = await episodeSync.SyncAsync(anime, ct);
            return Ok(new { total = result.Total, received = result.Streaming, titles = result.Titles, episodesSyncedAt = anime.EpisodesSyncedAt });
        }
        catch (Exception ex) when (ex is HttpRequestException || (ex is TaskCanceledException && !ct.IsCancellationRequested))
        {
            return StatusCode(502, new { message = "AniList тимчасово недоступний. Повторіть синхронізацію пізніше." });
        }
    }

    [HttpPost]
    public Task<IActionResult> Create(int animeId, EpisodeInput input, CancellationToken ct) => Save(animeId, null, input, ct);

    [HttpPut("{id:int}")]
    public Task<IActionResult> Update(int animeId, int id, EpisodeInput input, CancellationToken ct) => Save(animeId, id, input, ct);

    private static bool IsLocalVideo(string url) =>
        url.StartsWith("/media/videos/", StringComparison.Ordinal) && !url.Contains("..") && !url.Contains('\\') && url.Length < 200;

    private async Task<IActionResult> Save(int animeId, int? id, EpisodeInput input, CancellationToken ct)
    {
        if (input.Thumbnail != null && !EpisodeCatalog.IsHttps(input.Thumbnail))
            return BadRequest(new { message = "Прев’ю потребує HTTPS-посилання." });
        foreach (var s in input.Sources)
        {
            // Відео, завантажене на наш сервер, має відносну адресу /media/videos/<guid>.mp4
            var local = s != null && s.Type == "video" && IsLocalVideo(s.Url);
            if (s == null || (!local && !EpisodeCatalog.IsHttps(s.Url)) || s.Type is not ("embed" or "video"))
                return BadRequest(new { message = "Перевірте тип джерела та HTTPS-посилання." });
            if (s.Type == "embed" && !(config.GetSection("Playback:EmbedHosts").Get<string[]>() ?? [])
                .Contains(new Uri(s.Url).IdnHost, StringComparer.OrdinalIgnoreCase))
                return BadRequest(new { message = "Домен плеєра має бути дозволений у Playback:EmbedHosts." });
        }

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await EpisodeCatalog.LockAsync(db, animeId, ct);
        if (!await db.Anime.AnyAsync(a => a.Id == animeId, ct)) return NotFound();
        var e = id.HasValue ? await db.AnimeEpisodes.Include(x => x.Sources)
            .SingleOrDefaultAsync(x => x.Id == id && x.AnimeId == animeId, ct) : new AnimeEpisode { AnimeId = animeId };
        if (e == null) return NotFound();
        if (id.HasValue && input.Revision != e.Revision) return Conflict(new { message = "Серію оновлено. Завантажте список ще раз." });
        if (input.Number.HasValue && await db.AnimeEpisodes.AnyAsync(x => x.AnimeId == animeId && x.Id != e.Id && x.Number == input.Number, ct))
            return Conflict(new { message = "Цей номер серії вже використано." });

        var urls = e.Sources.Where(s => s.Imported).Select(s => s.Url).ToHashSet();
        if (input.Sources.Any(s => !urls.Add(s.Url)))
            return BadRequest(new { message = "Посилання джерел однієї серії мають відрізнятися." });
        e.Title = input.Title.Trim();
        e.Number = input.Number;
        e.Thumbnail = input.Thumbnail;
        e.OutroStart = input.OutroStart;
        e.Edited = true;
        e.Revision = Guid.NewGuid();
        e.Sources.RemoveAll(s => !s.Imported && !input.Sources.Any(i => i.Url == s.Url));
        foreach (var source in input.Sources)
        {
            var row = e.Sources.FirstOrDefault(s => s.Url == source.Url);
            if (row == null) { row = new EpisodeSource { Url = source.Url }; e.Sources.Add(row); }
            row.Label = source.Label.Trim();
            row.Type = source.Type;
        }
        if (!id.HasValue) db.Add(e);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Ok(new { e.Id, e.Revision });
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int animeId, int id, [FromQuery] Guid revision, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await EpisodeCatalog.LockAsync(db, animeId, ct);
        var e = await db.AnimeEpisodes.SingleOrDefaultAsync(e => e.AnimeId == animeId && e.Id == id, ct);
        if (e == null) return NotFound();
        if (revision != e.Revision) return Conflict(new { message = "Серію оновлено. Завантажте список ще раз." });
        db.Remove(e);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return NoContent();
    }
}
