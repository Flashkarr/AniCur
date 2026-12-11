using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.News;
using AnimeWiki.Api.DTOs.Social;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

/// <summary>
/// Новини сайту, новини аніме та статті. Читають усі; адміністратор і модератор публікують одразу,
/// а матеріали звичайних користувачів потрапляють на перевірку (їх перевіряє StaffNewsController).
/// </summary>
[ApiController]
[Route("api/news")]
public class NewsController(AppDbContext db, IWebHostEnvironment env) : ControllerBase
{
    private const int MaxPending = 5;
    private const long MaxCoverBytes = 3 * 1024 * 1024;

    public static string CoverDir(IWebHostEnvironment env) => Path.Combine(env.ContentRootPath, "Media", "news");

    // ---------- Публічні ----------

    /// <summary>
    /// Опубліковані матеріали: category = site | anime | article (порожньо — усі).
    /// sort = new (нові зверху, за замовчуванням) | old (старі зверху) | popular (за переглядами).
    /// </summary>
    [HttpGet]
    public async Task<ActionResult<NewsListDto>> List(
        [FromQuery] string? category, [FromQuery] int page = 1, [FromQuery] int pageSize = 10,
        [FromQuery] string? sort = null, CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 30);
        var query = db.NewsPosts.AsNoTracking().Where(p => p.Status == NewsStatuses.Published);
        var cat = category?.Trim().ToLowerInvariant();
        if (NewsCategories.IsValid(cat)) query = query.Where(p => p.Category == cat);

        var total = await query.CountAsync(ct);
        var ordered = sort?.Trim().ToLowerInvariant() switch
        {
            "old" => query.OrderBy(p => p.PublishedAt).ThenBy(p => p.Id),
            "popular" => query.OrderByDescending(p => p.Views).ThenByDescending(p => p.PublishedAt).ThenByDescending(p => p.Id),
            _ => query.OrderByDescending(p => p.PublishedAt).ThenByDescending(p => p.Id)
        };
        var posts = await ordered
            .Skip((page - 1) * pageSize).Take(pageSize)
            .ToListAsync(ct);
        return Ok(new NewsListDto
        {
            Items = await NewsMapper.CardsAsync(db, posts, ct),
            TotalCount = total,
            CurrentPage = page,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize)
        });
    }

    /// <summary>До кого звертатися з питань щодо новин: перший адміністратор сайту та (за наявності) модератори.</summary>
    [HttpGet("contact")]
    public async Task<ActionResult<NewsContactDto>> Contact(CancellationToken ct)
    {
        var admin = await db.Users.AsNoTracking()
            .Where(u => u.Role == Roles.Admin)
            .OrderBy(u => u.Id)
            .Select(u => new { u.Id, u.Username, HasAvatar = u.AvatarData != null && u.AvatarData != "", u.AvatarVersion })
            .FirstOrDefaultAsync(ct);
        if (admin == null) return NotFound(new { message = "Адміністратора не знайдено." });
        var moderators = await db.Users.AsNoTracking()
            .Where(u => u.Role == Roles.Moderator)
            .OrderBy(u => u.Id)
            .Select(u => new NewsContactPersonDto { Id = u.Id, Username = u.Username })
            .Take(3)
            .ToListAsync(ct);
        return Ok(new NewsContactDto
        {
            Id = admin.Id,
            Username = admin.Username,
            AvatarUrl = admin.HasAvatar ? $"/api/users/{admin.Id}/avatar?v={admin.AvatarVersion}" : null,
            Moderators = moderators
        });
    }

    /// <summary>Матеріали поточного користувача з усіма статусами (на перевірці, опубліковані, відхилені).</summary>
    [Authorize]
    [HttpGet("mine")]
    public async Task<ActionResult<List<NewsCardDto>>> Mine(CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        var posts = await db.NewsPosts.AsNoTracking()
            .Where(p => p.AuthorId == uid.Value)
            .OrderByDescending(p => p.CreatedAt)
            .Take(100)
            .ToListAsync(ct);
        return Ok(await NewsMapper.CardsAsync(db, posts, ct));
    }

    /// <summary>Один матеріал. Неопубліковані бачать лише автор і персонал.</summary>
    [HttpGet("{id:int}")]
    public async Task<ActionResult<NewsDetailDto>> Get(int id, CancellationToken ct)
    {
        var post = await db.NewsPosts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id, ct);
        if (post == null) return NotFound(new { message = "Матеріал не знайдено." });
        var uid = User.GetUserId();
        var staff = User.IsStaff();
        var own = uid.HasValue && post.AuthorId == uid.Value;
        if (post.Status != NewsStatuses.Published && !staff && !own)
            return NotFound(new { message = "Матеріал не знайдено." });
        var canEdit = staff || (own && post.Status != NewsStatuses.Published);
        return Ok(await NewsMapper.DetailAsync(db, post, canEdit, ct));
    }

    /// <summary>Лічильник переглядів (фронтенд викликає один раз за сеанс браузера).</summary>
    [HttpPost("{id:int}/view")]
    public async Task<IActionResult> RegisterView(int id, CancellationToken ct)
    {
        await db.NewsPosts.Where(p => p.Id == id && p.Status == NewsStatuses.Published)
            .ExecuteUpdateAsync(u => u.SetProperty(p => p.Views, p => p.Views + 1), ct);
        return NoContent();
    }

    // ---------- Створення, редагування, видалення ----------

    /// <summary>
    /// Створює матеріал. Адміністратор і модератор публікують одразу (будь-яка категорія);
    /// користувач може запропонувати новину аніме або статтю: вони йдуть на перевірку модератору.
    /// </summary>
    [Authorize]
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] NewsRequest request, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        var staff = User.IsStaff();
        var error = Validate(request, staff);
        if (error != null) return BadRequest(new { message = error });

        if (!staff)
        {
            var pending = await db.NewsPosts.CountAsync(p => p.AuthorId == uid.Value && p.Status == NewsStatuses.Pending, ct);
            if (pending >= MaxPending)
                return BadRequest(new { message = $"На перевірці вже {MaxPending} ваших матеріалів. Дочекайтесь відповіді модератора." });
        }

        var now = DateTime.UtcNow;
        var post = new NewsPost
        {
            Category = request.Category.Trim().ToLowerInvariant(),
            Title = request.Title.Trim(),
            Subtitle = string.IsNullOrWhiteSpace(request.Subtitle) ? null : request.Subtitle.Trim(),
            Content = request.Content.Trim(),
            CoverUrl = string.IsNullOrWhiteSpace(request.CoverUrl) ? null : request.CoverUrl.Trim(),
            AuthorId = uid.Value,
            Status = staff ? NewsStatuses.Published : NewsStatuses.Pending,
            CreatedAt = now,
            PublishedAt = staff ? (request.PublishedAt.HasValue ? ToUtc(request.PublishedAt.Value) : now) : null,
            ReviewedById = staff ? uid : null
        };
        db.NewsPosts.Add(post);
        await db.SaveChangesAsync(ct);
        return Ok(new { post.Id, post.Status });
    }

    /// <summary>
    /// Редагування. Персонал може змінювати будь-який матеріал (статус не змінюється). Автор може змінювати лише свій матеріал,
    /// що ще не опублікований; після правок він знову іде на перевірку.
    /// </summary>
    [Authorize]
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, [FromBody] NewsRequest request, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        var post = await db.NewsPosts.FirstOrDefaultAsync(p => p.Id == id, ct);
        if (post == null) return NotFound(new { message = "Матеріал не знайдено." });

        var staff = User.IsStaff();
        var denied = CheckAccess(post, uid.Value, staff);
        if (denied != null) return denied;
        var error = Validate(request, staff);
        if (error != null) return BadRequest(new { message = error });

        var oldCover = post.CoverUrl;
        post.Category = request.Category.Trim().ToLowerInvariant();
        post.Title = request.Title.Trim();
        post.Subtitle = string.IsNullOrWhiteSpace(request.Subtitle) ? null : request.Subtitle.Trim();
        post.Content = request.Content.Trim();
        post.CoverUrl = string.IsNullOrWhiteSpace(request.CoverUrl) ? null : request.CoverUrl.Trim();
        if (!staff)
        {
            post.Status = NewsStatuses.Pending;
            post.RejectReason = null;
        }
        else if (request.PublishedAt.HasValue && post.Status == NewsStatuses.Published)
        {
            post.PublishedAt = ToUtc(request.PublishedAt.Value);
        }
        await db.SaveChangesAsync(ct);
        if (oldCover != post.CoverUrl) await RemoveCoverIfUnusedAsync(oldCover, ct);
        return Ok(new { post.Id, post.Status });
    }

    /// <summary>Видаляє матеріал разом із коментарями. Автор — лише свій неопублікований, персонал — будь-який.</summary>
    [Authorize]
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        var post = await db.NewsPosts.FirstOrDefaultAsync(p => p.Id == id, ct);
        if (post == null) return NotFound(new { message = "Матеріал не знайдено." });
        var denied = CheckAccess(post, uid.Value, User.IsStaff());
        if (denied != null) return denied;

        var commentIds = await db.NewsComments.Where(c => c.NewsId == id).Select(c => c.Id).ToListAsync(ct);
        var likes = await db.NewsCommentLikes.Where(l => commentIds.Contains(l.CommentId)).ToListAsync(ct);
        db.NewsCommentLikes.RemoveRange(likes);
        var cover = post.CoverUrl;
        db.NewsPosts.Remove(post); // коментарі видаляються каскадом
        await db.SaveChangesAsync(ct);
        await RemoveCoverIfUnusedAsync(cover, ct);
        return NoContent();
    }

    /// <summary>Завантаження обкладинки (JPEG, PNG або WebP до 3 МБ). Повертає адресу виду /media/news/….</summary>
    [Authorize]
    [HttpPost("cover")]
    [RequestSizeLimit(4 * 1024 * 1024)]
    public async Task<IActionResult> UploadCover(IFormFile file, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (file == null || file.Length == 0) return BadRequest(new { message = "Оберіть зображення." });
        if (file.Length > MaxCoverBytes) return BadRequest(new { message = "Зображення завелике: максимум 3 МБ." });

        // Тип визначається за вмістом, а не за назвою файлу
        var head = new byte[12];
        int read;
        await using (var input = file.OpenReadStream())
            read = await input.ReadAsync(head.AsMemory(0, head.Length), ct);
        var ext = DetectImage(head, read);
        if (ext == null) return BadRequest(new { message = "Підтримуються лише зображення JPEG, PNG та WebP." });

        var dir = CoverDir(env);
        Directory.CreateDirectory(dir);
        if (!User.IsStaff() && Directory.EnumerateFiles(dir, $"{uid.Value}-*").Count() >= 30)
            return BadRequest(new { message = "Ви завантажили забагато зображень. Використайте вже завантажені." });

        var name = $"{uid.Value}-{Guid.NewGuid():N}{ext}";
        await using (var stream = System.IO.File.Create(Path.Combine(dir, name)))
            await file.CopyToAsync(stream, ct);
        return Ok(new { url = $"/media/news/{name}" });
    }

    // ---------- Коментарі ----------

    /// <summary>Коментарі до матеріалу. sort: recent | popular | all. Формат такий самий, як у коментарів аніме та манги.</summary>
    [HttpGet("{newsId:int}/comments")]
    public async Task<ActionResult<CommentsPageDto>> GetComments(
        int newsId, [FromQuery] string sort = "recent", [FromQuery] int page = 1, [FromQuery] int pageSize = 4, CancellationToken ct = default)
    {
        if (page < 1) page = 1;
        if (pageSize < 1) pageSize = 4;
        if (pageSize > 50) pageSize = 50;
        var uid = User.GetUserId();

        var roots = db.NewsComments.AsNoTracking().Where(c => c.NewsId == newsId && c.ParentId == null);
        var total = await roots.CountAsync(ct);

        IQueryable<NewsComment> ordered = sort switch
        {
            "popular" => roots
                .OrderByDescending(c => db.NewsCommentLikes.Count(l => l.CommentId == c.Id))
                .ThenByDescending(c => c.CreatedAt),
            "all" => roots.OrderBy(c => c.CreatedAt),
            _ => roots.OrderByDescending(c => c.CreatedAt)
        };

        var pageItems = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        var rootIds = pageItems.Select(c => c.Id).ToList();
        var replies = await db.NewsComments.AsNoTracking()
            .Where(c => c.ParentId != null && rootIds.Contains(c.ParentId.Value))
            .OrderBy(c => c.CreatedAt)
            .ToListAsync(ct);

        var dtos = await NewsCommentDtoFactory.BuildAsync(db, pageItems.Concat(replies).ToList(), uid, ct);
        var byId = dtos.ToDictionary(d => d.Id);
        var result = pageItems.Select(c => byId[c.Id]).ToList();
        foreach (var reply in replies)
            byId[reply.ParentId!.Value].Replies.Add(byId[reply.Id]);

        return Ok(new CommentsPageDto
        {
            Items = result,
            TotalCount = total,
            CurrentPage = page,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize)
        });
    }

    /// <summary>Додає коментар або відповідь. Коментувати можна лише опубліковані матеріали.</summary>
    [Authorize]
    [HttpPost("{newsId:int}/comments")]
    public async Task<ActionResult<CommentDto>> CreateComment(int newsId, [FromBody] CreateCommentRequest request, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });

        var text = request.Text.Trim();
        if (text.Length == 0)
            return BadRequest(new { message = "Введіть текст коментаря." });

        if (!await db.NewsPosts.AnyAsync(p => p.Id == newsId && p.Status == NewsStatuses.Published, ct))
            return NotFound(new { message = "Матеріал не знайдено." });

        int? parentId = null;
        if (request.ParentId.HasValue)
        {
            var parent = await db.NewsComments.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == request.ParentId.Value && c.NewsId == newsId, ct);
            if (parent == null)
                return BadRequest(new { message = "Коментар, на який ви відповідаєте, не знайдено." });
            parentId = parent.ParentId ?? parent.Id;
        }

        var comment = new NewsComment { NewsId = newsId, UserId = uid.Value, ParentId = parentId, Text = text, CreatedAt = DateTime.UtcNow };
        db.NewsComments.Add(comment);
        await db.SaveChangesAsync(ct);

        var dto = (await NewsCommentDtoFactory.BuildAsync(db, new List<NewsComment> { comment }, uid, ct)).First();
        return Ok(dto);
    }

    /// <summary>Видаляє коментар (автор, модератор або адмін) разом із відповідями та лайками.</summary>
    [Authorize]
    [HttpDelete("comments/{id:int}")]
    public async Task<IActionResult> DeleteComment(int id, CancellationToken ct)
    {
        var uid = User.GetUserId();
        var comment = await db.NewsComments.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (comment == null) return NotFound(new { message = "Коментар не знайдено." });

        if (comment.UserId != uid && !User.IsStaff())
            return Forbid();

        var ids = await db.NewsComments.Where(c => c.ParentId == id).Select(c => c.Id).ToListAsync(ct);
        ids.Add(id);
        db.NewsCommentLikes.RemoveRange(await db.NewsCommentLikes.Where(l => ids.Contains(l.CommentId)).ToListAsync(ct));
        db.NewsComments.RemoveRange(await db.NewsComments.Where(c => ids.Contains(c.Id)).ToListAsync(ct));
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    /// <summary>Поставити або прибрати лайк коментаря.</summary>
    [Authorize]
    [HttpPost("comments/{id:int}/like")]
    public async Task<ActionResult<LikeResultDto>> ToggleLike(int id, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (!await db.NewsComments.AnyAsync(c => c.Id == id, ct))
            return NotFound(new { message = "Коментар не знайдено." });

        var like = await db.NewsCommentLikes.FirstOrDefaultAsync(l => l.CommentId == id && l.UserId == uid.Value, ct);
        bool liked;
        if (like == null)
        {
            db.NewsCommentLikes.Add(new NewsCommentLike { CommentId = id, UserId = uid.Value });
            liked = true;
        }
        else
        {
            db.NewsCommentLikes.Remove(like);
            liked = false;
        }
        await db.SaveChangesAsync(ct);

        return Ok(new LikeResultDto { Likes = await db.NewsCommentLikes.CountAsync(l => l.CommentId == id, ct), Liked = liked });
    }

    // ---------- Допоміжне ----------

    private ObjectResult? CheckAccess(NewsPost post, int uid, bool staff)
    {
        if (staff) return null;
        if (post.AuthorId != uid)
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "Це не ваш матеріал." });
        if (post.Status == NewsStatuses.Published)
            return StatusCode(StatusCodes.Status403Forbidden, new { message = "Опублікований матеріал може змінювати лише модератор." });
        return null;
    }

    private static string? Validate(NewsRequest r, bool staff)
    {
        var category = r.Category?.Trim().ToLowerInvariant();
        if (!NewsCategories.IsValid(category)) return "Оберіть тип матеріалу.";
        if (!staff && category == NewsCategories.Site)
            return "Новини сайту можуть писати лише адміністратор і модератор.";
        var title = r.Title?.Trim() ?? "";
        if (title.Length < 5 || title.Length > 200) return "Заголовок має містити від 5 до 200 символів.";
        if ((r.Subtitle?.Trim().Length ?? 0) > 300) return "Підзаголовок задовгий (до 300 символів).";
        var content = r.Content?.Trim() ?? "";
        if (content.Length < 30) return "Текст занадто короткий: напишіть хоча б кілька речень (від 30 символів).";
        if (content.Length > 20000) return "Текст занадто довгий (до 20 000 символів).";
        if (!ValidCover(r.CoverUrl)) return "Обкладинка: завантажте зображення або вкажіть HTTPS-посилання.";
        if (staff && r.PublishedAt.HasValue)
        {
            var published = ToUtc(r.PublishedAt.Value);
            if (published < new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc) || published > DateTime.UtcNow.AddDays(366))
                return "Дата публікації вказана некоректно.";
        }
        return null;
    }

    /// <summary>Npgsql для timestamptz приймає лише UTC, тому приводимо будь-яку дату до UTC.</summary>
    private static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };

    private const string CoverPrefix = "/media/news/";

    private static bool ValidCover(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return true;
        url = url.Trim();
        if (url.Length > 500) return false;
        if (url.StartsWith(CoverPrefix, StringComparison.Ordinal))
            return url.Length > CoverPrefix.Length && url.IndexOf('/', CoverPrefix.Length) < 0 && !url.Contains("..") && !url.Contains('\\');
        return EpisodeCatalog.IsHttps(url);
    }

    /// <summary>Розпізнає JPEG / PNG / WebP за першими байтами. Повертає розширення або null.</summary>
    private static string? DetectImage(byte[] h, int n)
    {
        if (n >= 3 && h[0] == 0xFF && h[1] == 0xD8 && h[2] == 0xFF) return ".jpg";
        if (n >= 8 && h[0] == 0x89 && h[1] == 0x50 && h[2] == 0x4E && h[3] == 0x47 && h[4] == 0x0D && h[5] == 0x0A && h[6] == 0x1A && h[7] == 0x0A) return ".png";
        if (n >= 12 && h[0] == 0x52 && h[1] == 0x49 && h[2] == 0x46 && h[3] == 0x46 && h[8] == 0x57 && h[9] == 0x45 && h[10] == 0x42 && h[11] == 0x50) return ".webp";
        return null;
    }

    /// <summary>Видаляє файл обкладинки з диска, якщо на нього більше ніхто не посилається.</summary>
    private async Task RemoveCoverIfUnusedAsync(string? url, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(url) || !url.StartsWith(CoverPrefix, StringComparison.Ordinal) || !ValidCover(url)) return;
        if (await db.NewsPosts.AnyAsync(p => p.CoverUrl == url, ct)) return;
        try
        {
            var path = Path.Combine(CoverDir(env), url[CoverPrefix.Length..]);
            if (System.IO.File.Exists(path)) System.IO.File.Delete(path);
        }
        catch (IOException) { /* файл зайнятий: залишиться на диску, нічого страшного */ }
    }
}
