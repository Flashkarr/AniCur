using System.Text.Json;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

[ApiController]
[Route("api/manga")]
public class MangaController(AppDbContext db, IHttpClientFactory httpFactory, MangaDexService mangaDex) : ControllerBase
{
    public record CardRow(int Id, string Title, string Romaji, string? Native, string? Cover, string[] Genres, int? Chapters, int? Volumes,
        string Url, int Popularity, int? Year, string? Country, double? Rating, string? AgeRating, int Views, int ReadableChapters, int CommentsCount);

    /// <summary>
    /// Каталог манги: пошук, жанри (кілька через кому, треба всі), вік (age=safe — не 18+, age=adult — 18+),
    /// сортування (popular, new, old, title, rating) і сторінки. Рік, країну, рейтинг і вік для тайтлів без цих даних
    /// бекенд сам підтягує з AniList (один запит на сторінку каталогу).
    /// </summary>
    [HttpGet]
    public async Task<IActionResult> List(string? search, string? genre, string? age, string? sort, [FromServices] MangaMetaService meta,
        int page = 1, int pageSize = 10, CancellationToken ct = default)
    {
        pageSize = Math.Clamp(pageSize, 1, 100);
        // На сайті показується лише манга, яку є що читати (є хоча б один розділ)
        var query = db.Manga.AsNoTracking().Where(m => db.MangaChapters.Any(c => c.MangaId == m.Id));
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(m => m.Title.ToLower().Contains(term) || m.Romaji.ToLower().Contains(term) ||
                (m.Native != null && m.Native.Contains(term)));
        }
        if (!string.IsNullOrWhiteSpace(genre))
            foreach (var one in genre.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(6))
            {
                var g = one;
                query = query.Where(m => m.Genres.Contains(g));
            }
        if (age == "adult") query = query.Where(m => m.AgeRating == "18+");
        else if (age == "safe") query = query.Where(m => m.AgeRating != "18+");

        var totalCount = await query.CountAsync(ct);
        var totalPages = (int)Math.Ceiling(totalCount / (double)pageSize);
        var currentPage = Math.Clamp(page, 1, Math.Max(1, totalPages));
        var ordered = (sort ?? "").ToLowerInvariant() switch
        {
            "popular" => query.OrderBy(m => m.Popularity).ThenBy(m => m.Id),
            "rating" => query.OrderByDescending(m => m.Rating).ThenBy(m => m.Popularity),
            "new" => query.OrderByDescending(m => m.Id),
            "old" => query.OrderBy(m => m.Id),
            _ => query.OrderBy(m => m.Title).ThenBy(m => m.Id),
        };
        Task<List<CardRow>> Load() => ordered.Skip((currentPage - 1) * pageSize).Take(pageSize)
            .Select(m => new CardRow(m.Id, m.Title, m.Romaji, m.Native, m.Cover, m.Genres, m.Chapters, m.Volumes, m.Url, m.Popularity,
                m.Year, m.Country, m.Rating, m.AgeRating, m.Views, db.MangaChapters.Count(c => c.MangaId == m.Id),
                db.MangaComments.Count(c => c.MangaId == m.Id)))
            .ToListAsync(ct);
        var items = await Load();

        var missing = items.Where(i => i.Year == null && i.Rating == null && i.Id < 1_000_000).Select(i => i.Id).ToList();
        if (missing.Count > 0)
        {
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(6));
                if (await meta.EnrichAsync(missing, cts.Token) > 0)
                {
                    db.ChangeTracker.Clear();
                    items = await Load();
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested &&
                ex is HttpRequestException or JsonException or OperationCanceledException or KeyNotFoundException or DbUpdateException)
            {
                db.ChangeTracker.Clear(); // AniList недоступний: каталог показується з тим, що є
            }
        }
        return Ok(new { items, currentPage, totalPages, totalCount });
    }

    /// <summary>Жанри, які є в каталозі манги, з кількістю тайтлів (для фільтра).</summary>
    [HttpGet("genres")]
    public async Task<IActionResult> Genres(CancellationToken ct)
    {
        var all = await db.Manga.AsNoTracking().Where(m => db.MangaChapters.Any(c => c.MangaId == m.Id)).Select(m => m.Genres).ToListAsync(ct);
        var counts = all.SelectMany(g => g).GroupBy(g => g).Select(g => new { Name = g.Key, Count = g.Count() })
            .OrderByDescending(g => g.Count).ThenBy(g => g.Name).ToList();
        return Ok(counts);
    }

    private Task<List<ChapterRow>> LoadChapters(int id, CancellationToken ct) =>
        db.MangaChapters.AsNoTracking().Where(c => c.MangaId == id)
            .OrderBy(c => c.Number == null).ThenBy(c => c.Number).ThenBy(c => c.Id)
            .Select(c => new ChapterRow(c.Id, c.Number, c.Title, c.Language, c.PageCount, false))
            .ToListAsync(ct);

    public record ChapterRow(int Id, decimal? Number, string Title, string Language, int PageCount, bool Demo);

    // Демо-розділи для манги, у якої ще немає справжніх: сторінки малює сам бекенд (SVG), тож читалка працює завжди.
    private const int DemoChapters = 3, DemoPages = 8;
    private static int DemoId(int mangaId, int n) => -(mangaId * 10 + n);
    private static List<ChapterRow> DemoList(int mangaId) =>
        Enumerable.Range(1, DemoChapters).Select(n => new ChapterRow(DemoId(mangaId, n), n, "Демо-розділ", "uk", DemoPages, true)).ToList();

    /// <summary>Зараховує перегляд сторінки манги (фронтенд викликає один раз за сеанс, як для аніме). GET сторінки перегляди не рахує.</summary>
    [HttpPost("{id:int}/view")]
    public async Task<IActionResult> RegisterView(int id, CancellationToken ct)
    {
        var updated = await db.Manga.Where(x => x.Id == id)
            .ExecuteUpdateAsync(u => u.SetProperty(x => x.Views, x => x.Views + 1), ct);
        return updated == 0 ? NotFound() : NoContent();
    }

    /// <summary>
    /// Сторінка тайтлу: опис і список розділів. Якщо розділів ще немає, вони автоматично підтягуються з MangaDex
    /// (не частіше ніж раз на 15 хвилин). Якщо їх немає і там (наприклад, тайтл ліцензований), список порожній:
    /// такий тайтл не показується в каталозі, а справжні розділи додаються в адмінці файлами.
    /// </summary>
    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id, CancellationToken ct)
    {
        var m = await db.Manga.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (m == null) return NotFound();
        var chapters = await LoadChapters(id, ct);
        var sync = "skipped"; // found | empty | notfound | error | skipped
        if (chapters.Count == 0 && MangaDexService.ShouldAutoSync(id))
        {
            try
            {
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(20));
                var r = await mangaDex.ImportChaptersAsync(m, cts.Token);
                chapters = await LoadChapters(id, ct);
                sync = !r.Found ? "notfound" : chapters.Count > 0 ? "found" : "empty";
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException or OperationCanceledException)
            {
                if (ct.IsCancellationRequested) throw;
                sync = "error"; // MangaDex недоступний: сторінка все одно відкривається
            }
        }
        return Ok(new { m.Id, m.Title, m.Romaji, m.Native, m.Cover, m.Genres, m.Chapters, m.Volumes, m.Url, m.Popularity, m.Year, m.Country, m.Rating, m.AgeRating, m.Views, ChapterList = chapters, Demo = false, Sync = sync });
    }

    /// <summary>Сторінка демо-розділу у вигляді SVG: рамки панелей, растр, номер сторінки.</summary>
    [HttpGet("demo/{mangaId:int}/{chapter:int}/{page:int}.svg")]
    [ResponseCache(Duration = 3600)]
    public async Task<IActionResult> DemoPage(int mangaId, int chapter, int page, CancellationToken ct)
    {
        if (chapter < 1 || chapter > DemoChapters || page < 1 || page > DemoPages) return NotFound();
        var title = await db.Manga.AsNoTracking().Where(x => x.Id == mangaId).Select(x => x.Title).FirstOrDefaultAsync(ct);
        if (title == null) return NotFound();
        return Content(DemoSvg(title, chapter, page), "image/svg+xml; charset=utf-8");
    }

    private static string DemoSvg(string title, int chapter, int page)
    {
        static string Esc(string t) => System.Net.WebUtility.HtmlEncode(t);
        // Кілька розкладок панелей по колу, щоб сторінки не були однаковими
        var layouts = new[]
        {
            new[] { (30, 30, 540, 300), (30, 350, 260, 380), (310, 350, 260, 380), (30, 750, 540, 220) },
            new[] { (30, 30, 540, 220), (30, 270, 260, 430), (310, 270, 260, 430), (30, 720, 540, 250) },
            new[] { (30, 30, 540, 200), (30, 250, 540, 360), (30, 630, 260, 340), (310, 630, 260, 340) },
        };
        var panels = layouts[(page - 1) % layouts.Length];
        var hues = new[] { "#dbeafe", "#fde68a", "#fecdd3", "#d9f99d", "#e9d5ff", "#bae6fd" };
        var sb = new System.Text.StringBuilder();
        sb.Append("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 600 1000\" width=\"600\" height=\"1000\" font-family=\"Segoe UI, Arial, sans-serif\">");
        sb.Append("<defs><pattern id=\"dots\" width=\"8\" height=\"8\" patternUnits=\"userSpaceOnUse\"><circle cx=\"2\" cy=\"2\" r=\"1.3\" fill=\"#00000022\"/></pattern></defs>");
        sb.Append("<rect width=\"600\" height=\"1000\" fill=\"#fafaf7\"/>");
        var i = 0;
        foreach (var (x, y, w, h) in panels)
        {
            var hue = hues[(page * 2 + i) % hues.Length];
            sb.Append($"<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" fill=\"{hue}\" stroke=\"#111\" stroke-width=\"5\"/>");
            sb.Append($"<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" fill=\"url(#dots)\"/>");
            // «швидкісні лінії» з кута панелі
            sb.Append($"<path d=\"M{x} {y + h} L{x + w * 0.55:0} {y + h * 0.45:0} L{x + w * 0.62:0} {y + h * 0.5:0} Z\" fill=\"#00000014\"/>");
            i++;
        }
        var first = panels[0];
        sb.Append($"<text x=\"{first.Item1 + 24}\" y=\"{first.Item2 + 72}\" font-size=\"40\" font-weight=\"800\" fill=\"#111\">{Esc(title.Length > 26 ? title[..26] + "…" : title)}</text>");
        sb.Append($"<text x=\"{first.Item1 + 24}\" y=\"{first.Item2 + 112}\" font-size=\"22\" fill=\"#333\">Демо-розділ {chapter} · сторінка {page} з {DemoPages}</text>");
        var bubble = panels[^1];
        var bx = bubble.Item1 + 40; var by = bubble.Item2 + 50;
        sb.Append($"<ellipse cx=\"{bx + 200}\" cy=\"{by + 55}\" rx=\"210\" ry=\"60\" fill=\"#fff\" stroke=\"#111\" stroke-width=\"4\"/>");
        sb.Append($"<text x=\"{bx + 200}\" y=\"{by + 50}\" text-anchor=\"middle\" font-size=\"20\" font-weight=\"700\" fill=\"#111\">Це демо-сторінка читалки.</text>");
        sb.Append($"<text x=\"{bx + 200}\" y=\"{by + 78}\" text-anchor=\"middle\" font-size=\"16\" fill=\"#333\">Справжні розділи додає адміністратор.</text>");
        sb.Append($"<text x=\"300\" y=\"992\" text-anchor=\"middle\" font-size=\"16\" fill=\"#555\">— {page} —</text>");
        sb.Append("</svg>");
        return sb.ToString();
    }

    /// <summary>Кнопка «Знайти розділи»: повторно підтягнути розділи з MangaDex (раз на хвилину для однієї манги).</summary>
    [HttpPost("{id:int}/sync")]
    public async Task<IActionResult> Sync(int id, CancellationToken ct)
    {
        var m = await db.Manga.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (m == null) return NotFound();
        if (!MangaDexService.ShouldManualSync(id))
            return StatusCode(429, new { message = "Оновлення вже запускалося. Зачекайте хвилину і повторіть." });
        try
        {
            var r = await mangaDex.ImportChaptersAsync(m, ct);
            if (!r.Found) return NotFound(new { message = "Цієї манги немає на MangaDex. Прочитати її на сайті можна, коли адміністратор додасть розділи." });
            return Ok(new { found = r.Total, added = r.Added });
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException)
        {
            return StatusCode(502, new { message = "MangaDex тимчасово недоступний. Спробуйте пізніше." });
        }
    }

    /// <summary>
    /// Сторінка розділу з MangaDex: бекенд сам завантажує зображення з MangaDex@Home і віддає його браузеру
    /// (так немає проблем з мережею, сертифікатами та заголовками). Якщо сервер не відповів, просимо в MangaDex інший.
    /// </summary>
    [HttpGet("chapters/{chapterId:int}/pages/{index:int}")]
    public async Task<IActionResult> Page(int chapterId, int index, CancellationToken ct)
    {
        var ch = await db.MangaChapters.AsNoTracking().FirstOrDefaultAsync(c => c.Id == chapterId, ct);
        if (ch == null || ch.Source != "mangadex" || string.IsNullOrEmpty(ch.ExternalId)) return NotFound();
        var http = httpFactory.CreateClient("mangadex");
        var reason = "невідома помилка";
        for (var attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                var md = await mangaDex.GetPagesAsync(ch.ExternalId, attempt > 0, ct);
                if (index < 0 || index >= md.Files.Length) return NotFound();
                var url = $"{md.BaseUrl}/data/{md.Hash}/{md.Files[index]}";
                using var resp = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
                if (!resp.IsSuccessStatusCode) { reason = $"{new Uri(url).Host} відповів {(int)resp.StatusCode}"; continue; }
                Response.ContentType = resp.Content.Headers.ContentType?.ToString() ?? "image/jpeg";
                Response.Headers.CacheControl = "public, max-age=86400";
                await resp.Content.CopyToAsync(Response.Body, ct);
                return new EmptyResult();
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException)
            {
                if (ct.IsCancellationRequested) throw;
                if (Response.HasStarted) return new EmptyResult(); // зображення вже почали віддавати, повторити не можна
                reason = ex.Message;
            }
        }
        return StatusCode(502, new { message = $"Не вдалося завантажити сторінку з MangaDex: {reason}. Перевірте, чи відкривається mangadex.org з цього комп'ютера." });
    }

    /// <summary>Сторінки розділу для рідера (адреси зображень) і сусідні розділи.</summary>
    [HttpGet("chapters/{chapterId:int}")]
    public async Task<IActionResult> Chapter(int chapterId, CancellationToken ct)
    {
        if (chapterId < 0)
        {
            var mid = -chapterId / 10; var n = -chapterId % 10;
            var title = await db.Manga.AsNoTracking().Where(x => x.Id == mid).Select(x => x.Title).FirstOrDefaultAsync(ct);
            if (title == null || n < 1 || n > DemoChapters) return NotFound();
            return Ok(new
            {
                Id = chapterId, MangaId = mid, MangaTitle = title, Number = (decimal?)n, Title = "Демо-розділ", Language = "uk", Demo = true,
                Pages = Enumerable.Range(1, DemoPages).Select(p => $"/api/manga/demo/{mid}/{n}/{p}.svg").ToList(),
                PrevId = n > 1 ? DemoId(mid, n - 1) : (int?)null,
                NextId = n < DemoChapters ? DemoId(mid, n + 1) : (int?)null,
            });
        }
        var ch = await db.MangaChapters.AsNoTracking().FirstOrDefaultAsync(c => c.Id == chapterId, ct);
        if (ch == null) return NotFound();
        var manga = await db.Manga.AsNoTracking().FirstAsync(m => m.Id == ch.MangaId, ct);

        List<string> pages = [.. ch.Pages];
        object? source = null;
        if (ch.Source == "mangadex" && !string.IsNullOrEmpty(ch.ExternalId))
        {
            try
            {
                var md = await mangaDex.GetPagesAsync(ch.ExternalId, false, ct);
                // Сторінки віддає наш бекенд (див. Page), тому браузер не залежить від серверів зображень MangaDex
                pages = Enumerable.Range(0, md.Files.Length).Select(k => $"/api/manga/chapters/{ch.Id}/pages/{k}").ToList();
                var group = await mangaDex.GetGroupAsync(ch.ExternalId, ct);
                source = new { Name = "MangaDex", Url = $"https://mangadex.org/chapter/{ch.ExternalId}", Group = group };
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException)
            {
                if (ct.IsCancellationRequested) throw;
                return StatusCode(502, new { message = "Не вдалося отримати сторінки розділу з MangaDex. Спробуйте пізніше." });
            }
        }

        var order = await db.MangaChapters.AsNoTracking().Where(c => c.MangaId == ch.MangaId)
            .OrderBy(c => c.Number == null).ThenBy(c => c.Number).ThenBy(c => c.Id)
            .Select(c => c.Id).ToListAsync(ct);
        var i = order.IndexOf(ch.Id);
        return Ok(new
        {
            ch.Id, ch.MangaId, MangaTitle = manga.Title, ch.Number, ch.Title, ch.Language, Pages = pages, Source = source,
            PrevId = i > 0 ? order[i - 1] : (int?)null,
            NextId = i >= 0 && i < order.Count - 1 ? order[i + 1] : (int?)null,
        });
    }
}
