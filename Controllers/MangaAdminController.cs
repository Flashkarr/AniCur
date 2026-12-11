using System.Globalization;
using System.Text.RegularExpressions;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

public class MangaRequest
{
    public string Title { get; set; } = "";
    public string? Romaji { get; set; }
    public string? Native { get; set; }
    public string? Cover { get; set; }
    public List<string> Genres { get; set; } = [];
    public int? Chapters { get; set; }
    public int? Volumes { get; set; }
    public string? Url { get; set; }
    public int? Year { get; set; }
    public string? Country { get; set; }
    public string? AgeRating { get; set; } // "18+" або "Не 18+"
    public double? Rating { get; set; } // 0–10, як в аніме; порожньо = без рейтингу
}

/// <summary>Керування мангою в адмінці: каталог, розділи, завантаження сторінок, імпорт розділів з MangaDex.</summary>
[ApiController]
[Route("api/admin/manga")]
[Authorize(Roles = "Admin")]
public class MangaAdminController(AppDbContext db, IWebHostEnvironment env, MangaDexService mangaDex, MangaImportService importer, MangaChapterSyncService chapterSync) : ControllerBase
{
    private static readonly string[] ImageExt = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
    private const int ManualIdStart = 1_000_000; // ID доданої вручну манги, щоб не збігався з AniList ID

    private string MangaDir(int mangaId) => Path.Combine(env.ContentRootPath, "Media", "manga", mangaId.ToString());

    [HttpGet]
    public async Task<IActionResult> List(string? search, int page = 1, int pageSize = 12, CancellationToken ct = default)
    {
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = db.Manga.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(m => m.Title.ToLower().Contains(term) || m.Romaji.ToLower().Contains(term));
        }
        var totalCount = await query.CountAsync(ct);
        var totalPages = (int)Math.Ceiling(totalCount / (double)pageSize);
        page = Math.Clamp(page, 1, Math.Max(1, totalPages));
        var items = await query.OrderBy(m => m.Popularity == 0).ThenBy(m => m.Popularity).ThenBy(m => m.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(m => new
            {
                m.Id, m.Title, m.Romaji, m.Native, m.Cover, m.Genres, m.Chapters, m.Volumes, m.Url, m.Year, m.Country, m.AgeRating, m.Rating,
                ChaptersCount = db.MangaChapters.Count(c => c.MangaId == m.Id)
            }).ToListAsync(ct);
        return Ok(new { items, currentPage = page, totalPages, totalCount });
    }

    private static string? Validate(MangaRequest r)
    {
        if (string.IsNullOrWhiteSpace(r.Title)) return "Вкажіть назву манги.";
        if (r.Title.Length > 300) return "Назва занадто довга.";
        if (!string.IsNullOrWhiteSpace(r.Cover) && !Uri.TryCreate(r.Cover, UriKind.Absolute, out var u) && !r.Cover!.StartsWith('/'))
            return "Обкладинка має бути посиланням.";
        if (r.Chapters is < 0 || r.Volumes is < 0) return "Кількість розділів і томів не може бути від’ємною.";
        if (r.Year is < 1900 or > 2100) return "Рік має бути від 1900 до 2100.";
        if (r.Rating is < 0 or > 10) return "Рейтинг має бути від 0 до 10.";
        if (!string.IsNullOrEmpty(r.AgeRating) && r.AgeRating is not ("18+" or "Не 18+")) return "Вік: 18+ або Не 18+.";
        return null;
    }

    private static void Apply(Manga m, MangaRequest r)
    {
        m.Title = r.Title.Trim();
        m.Romaji = string.IsNullOrWhiteSpace(r.Romaji) ? m.Title : r.Romaji.Trim();
        m.Native = string.IsNullOrWhiteSpace(r.Native) ? null : r.Native.Trim();
        m.Cover = string.IsNullOrWhiteSpace(r.Cover) ? null : r.Cover.Trim();
        m.Genres = r.Genres.Select(g => g.Trim()).Where(g => g.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        m.Chapters = r.Chapters;
        m.Volumes = r.Volumes;
        m.Url = r.Url?.Trim() ?? "";
        m.Year = r.Year;
        m.Country = string.IsNullOrWhiteSpace(r.Country) ? null : r.Country.Trim();
        m.Rating = r.Rating.HasValue ? Math.Round(r.Rating.Value, 1) : null;
        m.AgeRating = string.IsNullOrEmpty(r.AgeRating) ? (m.Genres.Contains("Hentai") ? "18+" : "Не 18+") : r.AgeRating;
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] MangaRequest r, CancellationToken ct)
    {
        var error = Validate(r);
        if (error != null) return BadRequest(new { message = error });
        var maxId = await db.Manga.MaxAsync(m => (int?)m.Id, ct) ?? 0;
        var maxPop = await db.Manga.MaxAsync(m => (int?)m.Popularity, ct) ?? 0;
        var manga = new Manga { Id = Math.Max(ManualIdStart, maxId + 1), Popularity = maxPop + 1 };
        Apply(manga, r);
        db.Manga.Add(manga);
        await db.SaveChangesAsync(ct);
        await EnsureGenresAsync(manga.Genres, ct);
        return Ok(new { manga.Id });
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, [FromBody] MangaRequest r, CancellationToken ct)
    {
        var error = Validate(r);
        if (error != null) return BadRequest(new { message = error });
        var manga = await db.Manga.FindAsync([id], ct);
        if (manga == null) return NotFound();
        Apply(manga, r);
        await db.SaveChangesAsync(ct);
        await EnsureGenresAsync(manga.Genres, ct);
        return Ok(new { manga.Id });
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var manga = await db.Manga.FindAsync([id], ct);
        if (manga == null) return NotFound();
        db.Manga.Remove(manga); // розділи видаляються каскадом
        await db.SaveChangesAsync(ct);
        await DeleteSocialAsync([id], ct);
        var dir = MangaDir(id);
        if (Directory.Exists(dir)) Directory.Delete(dir, true);
        return NoContent();
    }

    public record MangaBulkDeleteRequest(int[]? Ids);
    public record MangaDeleteAllRequest(string? Confirm);

    // Коментарі, лайки, оцінки та історія читання видаленої манги (у них немає зовнішнього ключа на таблицю манги)
    private async Task DeleteSocialAsync(int[]? ids, CancellationToken ct)
    {
        if (ids == null) // весь каталог: чистимо повністю, разом із «осиротілими» записами
        {
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM "MangaCommentLikes";""", ct);
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM "MangaComments";""", ct);
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM "MangaRatings";""", ct);
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM "MangaHistory";""", ct);
            return;
        }
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "MangaCommentLikes" WHERE "CommentId" IN (SELECT "Id" FROM "MangaComments" WHERE "MangaId" = ANY({ids}))""", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "MangaComments" WHERE "MangaId" = ANY({ids})""", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "MangaRatings" WHERE "MangaId" = ANY({ids})""", ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "MangaHistory" WHERE "MangaId" = ANY({ids})""", ct);
    }

    private void DeleteFiles(IEnumerable<int> ids)
    {
        foreach (var id in ids)
        {
            var dir = MangaDir(id);
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
        }
    }

    /// <summary>Видалити вибрану мангу разом із розділами та завантаженими сторінками.</summary>
    [HttpPost("bulk-delete")]
    public async Task<IActionResult> BulkDelete([FromBody] MangaBulkDeleteRequest request, CancellationToken ct)
    {
        var ids = (request.Ids ?? []).Distinct().Take(1000).ToArray();
        if (ids.Length == 0) return BadRequest(new { message = "Не вибрано жодної манги." });
        var deleted = await db.Manga.Where(m => ids.Contains(m.Id)).ExecuteDeleteAsync(ct); // розділи видаляються каскадом
        await DeleteSocialAsync(ids, ct);
        DeleteFiles(ids);
        return Ok(new { deleted });
    }

    /// <summary>Очистити весь каталог манги (для нового імпорту з нуля). Потрібне підтвердження confirm = "delete".</summary>
    [HttpPost("delete-all")]
    public async Task<IActionResult> DeleteAll([FromBody] MangaDeleteAllRequest request, CancellationToken ct)
    {
        if (request.Confirm != "delete") return BadRequest(new { message = "Потрібне підтвердження видалення." });
        var ids = await db.Manga.Select(m => m.Id).ToListAsync(ct);
        var deleted = await db.Manga.ExecuteDeleteAsync(ct);
        await DeleteSocialAsync(null, ct);
        DeleteFiles(ids);
        return Ok(new { deleted });
    }

    // Жанри, обрані для манги, мають існувати в таблиці жанрів, щоб з’являтися в списку жанрів адмінки
    private async Task EnsureGenresAsync(IEnumerable<string> names, CancellationToken ct)
    {
        foreach (var name in names)
        {
            var lower = name.ToLower();
            if (!await db.Genres.AnyAsync(g => g.Name.ToLower() == lower, ct))
                db.Genres.Add(new Genre { Name = name });
        }
        await db.SaveChangesAsync(ct);
    }

    // ---------- Розділи ----------

    /// <summary>Додати розділ: номер, назва і файли сторінок (JPG, PNG, WebP, GIF) у правильному порядку імен.</summary>
    [HttpPost("{id:int}/chapters")]
    [DisableRequestSizeLimit]
    [RequestFormLimits(MultipartBodyLengthLimit = long.MaxValue)]
    public async Task<IActionResult> AddChapter(int id, [FromForm] decimal? number, [FromForm] string? title,
        [FromForm] List<IFormFile> files, CancellationToken ct)
    {
        if (!await db.Manga.AnyAsync(m => m.Id == id, ct)) return NotFound();
        if (files == null || files.Count == 0) return BadRequest(new { message = "Оберіть файли сторінок." });
        if (files.Any(f => !ImageExt.Contains(Path.GetExtension(f.FileName).ToLowerInvariant())))
            return BadRequest(new { message = "Підтримуються лише зображення JPG, PNG, WebP та GIF." });

        var chapterKey = Guid.NewGuid().ToString("N");
        var dir = Path.Combine(MangaDir(id), chapterKey);
        Directory.CreateDirectory(dir);
        var pages = new List<string>();
        var n = 1;
        foreach (var file in files.OrderBy(f => Regex.Replace(f.FileName, @"\d+", m => m.Value.PadLeft(10, '0')), StringComparer.OrdinalIgnoreCase))
        {
            var name = $"{n++:D3}{Path.GetExtension(file.FileName).ToLowerInvariant()}";
            await using (var stream = System.IO.File.Create(Path.Combine(dir, name)))
                await file.CopyToAsync(stream, ct);
            pages.Add($"/media/manga/{id}/{chapterKey}/{name}");
        }

        var chapter = new MangaChapter
        {
            MangaId = id, Number = number, Title = (title ?? "").Trim(), Language = "uk", Source = "upload",
            Pages = pages.ToArray(), PageCount = pages.Count,
        };
        db.MangaChapters.Add(chapter);
        await db.SaveChangesAsync(ct);
        return Ok(new { chapter.Id, chapter.PageCount });
    }

    [HttpDelete("chapters/{chapterId:int}")]
    public async Task<IActionResult> DeleteChapter(int chapterId, CancellationToken ct)
    {
        var ch = await db.MangaChapters.FindAsync([chapterId], ct);
        if (ch == null) return NotFound();
        if (ch.Source == "upload" && ch.Pages.Length > 0)
        {
            // /media/manga/{id}/{key}/001.jpg -> видаляємо папку розділу
            var parts = ch.Pages[0].Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length >= 4)
            {
                var dir = Path.Combine(MangaDir(ch.MangaId), parts[3]);
                if (Directory.Exists(dir)) Directory.Delete(dir, true);
            }
        }
        db.MangaChapters.Remove(ch);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    /// <summary>
    /// Імпорт списку розділів з публічного API MangaDex за назвою манги. Самі сторінки на сервер не копіюються:
    /// сайт отримує їх у момент читання. Додаються лише розділи з доступними сторінками (українською та англійською).
    /// </summary>
    [HttpPost("{id:int}/chapters/import-mangadex")]
    public async Task<IActionResult> ImportMangaDex(int id, CancellationToken ct)
    {
        var manga = await db.Manga.AsNoTracking().FirstOrDefaultAsync(m => m.Id == id, ct);
        if (manga == null) return NotFound();
        try
        {
            var r = await mangaDex.ImportChaptersAsync(manga, ct);
            if (!r.Found)
                return NotFound(new { message = "Цю мангу не знайдено на MangaDex. Додайте розділи вручну файлами." });
            return Ok(new { found = r.Total, added = r.Added });
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException or KeyNotFoundException)
        {
            return StatusCode(502, new { message = "MangaDex тимчасово недоступний. Повторіть імпорт пізніше." });
        }
    }

    // ---------- Розділи для всього каталогу (MangaDex) ----------

    [HttpGet("chapters/sync/status")]
    public IActionResult ChapterSyncStatus() => Ok(chapterSync.GetProgress());

    /// <summary>Шукає розділи на MangaDex для всієї манги, у якої їх ще немає (на сайті видно лише мангу з розділами).</summary>
    [HttpPost("chapters/sync")]
    public IActionResult ChapterSyncStart()
    {
        if (!chapterSync.TryStartManual(out var progress))
            return Conflict(new { message = "Пошук розділів уже виконується. Дочекайтесь завершення або зупиніть його.", progress });
        return Accepted(progress);
    }

    [HttpPost("chapters/sync/cancel")]
    public IActionResult ChapterSyncCancel() =>
        chapterSync.TryCancel() ? Ok(chapterSync.GetProgress()) : Conflict(new { message = "Зараз немає активного пошуку розділів." });

    // ---------- Масовий імпорт з AniList (10 / 100 / 500) ----------

    public record MangaImportRequest(int Count, bool IncludeAdult = false);

    [HttpGet("import/status")]
    public IActionResult ImportStatus() => Ok(importer.GetProgress());

    [HttpPost("import/popular")]
    public IActionResult ImportPopular([FromBody] MangaImportRequest request)
    {
        if (request.Count < 1 || request.Count > 500)
            return BadRequest(new { message = "Можна імпортувати від 1 до 500 манги за один запуск." });
        if (!importer.TryStart(request.Count, request.IncludeAdult, out var progress))
            return Conflict(new { message = "Імпорт манги вже виконується. Дочекайтесь завершення або зупиніть його.", progress });
        return Accepted(progress);
    }

    [HttpPost("import/popular/cancel")]
    public IActionResult ImportCancel() =>
        importer.TryCancel() ? Ok(importer.GetProgress()) : Conflict(new { message = "Зараз немає активного імпорту." });

    /// <summary>Додати одну мангу за її AniList ID.</summary>
    [HttpPost("import/{aniListId:int}")]
    public async Task<IActionResult> ImportOne(int aniListId, CancellationToken ct)
    {
        try
        {
            var m = await importer.ImportOneAsync(aniListId, ct);
            return m == null ? NotFound(new { message = "Мангу не знайдено на AniList." }) : Ok(new { m.Id, m.Title });
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return StatusCode(502, new { message = "AniList тимчасово недоступний." });
        }
    }
}
