using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.News;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

/// <summary>
/// Робота модератора: перевірка новин і статей, надісланих користувачами, та стрічка коментарів для видалення.
/// Доступно ролям Admin та Moderator. Усе інше в адмінці (аніме, манга, серії, жанри, користувачі) лише для Admin.
/// </summary>
[ApiController]
[Authorize(Roles = "Admin,Moderator")]
[Route("api/staff")]
public class StaffController(AppDbContext db) : ControllerBase
{
    /// <summary>Скільки матеріалів на перевірці, опубліковано та відхилено (для лічильника в меню).</summary>
    [HttpGet("news/summary")]
    public async Task<ActionResult<StaffSummaryDto>> Summary(CancellationToken ct)
    {
        var rows = await db.NewsPosts.AsNoTracking()
            .GroupBy(p => p.Status)
            .Select(g => new { Status = g.Key, N = g.Count() })
            .ToListAsync(ct);
        return Ok(new StaffSummaryDto
        {
            Pending = rows.Where(r => r.Status == NewsStatuses.Pending).Sum(r => r.N),
            Published = rows.Where(r => r.Status == NewsStatuses.Published).Sum(r => r.N),
            Rejected = rows.Where(r => r.Status == NewsStatuses.Rejected).Sum(r => r.N)
        });
    }

    /// <summary>Усі матеріали з фільтрами: status (pending | published | rejected), category, search за заголовком.</summary>
    [HttpGet("news")]
    public async Task<ActionResult<NewsListDto>> List(
        [FromQuery] string? status, [FromQuery] string? category, [FromQuery] string? search,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 12, CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 50);
        var query = db.NewsPosts.AsNoTracking().AsQueryable();
        var st = status?.Trim().ToLowerInvariant();
        if (NewsStatuses.IsValid(st)) query = query.Where(p => p.Status == st);
        var cat = category?.Trim().ToLowerInvariant();
        if (NewsCategories.IsValid(cat)) query = query.Where(p => p.Category == cat);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(p => p.Title.ToLower().Contains(term));
        }

        var total = await query.CountAsync(ct);
        // Черга перевірки: найстаріші першими. У решті випадків спочатку ті, що чекають перевірки, далі від нових до старих
        IOrderedQueryable<NewsPost> ordered = st == NewsStatuses.Pending
            ? query.OrderBy(p => p.CreatedAt)
            : query.OrderBy(p => p.Status == NewsStatuses.Pending ? 0 : 1).ThenByDescending(p => p.CreatedAt);
        var posts = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return Ok(new NewsListDto
        {
            Items = await NewsMapper.CardsAsync(db, posts, ct),
            TotalCount = total,
            CurrentPage = page,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize),
            PendingCount = await db.NewsPosts.CountAsync(p => p.Status == NewsStatuses.Pending, ct)
        });
    }

    /// <summary>Повний матеріал для перегляду й редагування в адмінці.</summary>
    [HttpGet("news/{id:int}")]
    public async Task<ActionResult<NewsDetailDto>> Get(int id, CancellationToken ct)
    {
        var post = await db.NewsPosts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id, ct);
        if (post == null) return NotFound(new { message = "Матеріал не знайдено." });
        return Ok(await NewsMapper.DetailAsync(db, post, true, ct));
    }

    /// <summary>Опублікувати матеріал (з черги перевірки або відхилений раніше).</summary>
    [HttpPost("news/{id:int}/approve")]
    public async Task<IActionResult> Approve(int id, CancellationToken ct)
    {
        var uid = User.GetUserId();
        var post = await db.NewsPosts.FirstOrDefaultAsync(p => p.Id == id, ct);
        if (post == null) return NotFound(new { message = "Матеріал не знайдено." });
        if (post.Status != NewsStatuses.Published)
        {
            post.Status = NewsStatuses.Published;
            post.PublishedAt = DateTime.UtcNow;
        }
        post.RejectReason = null;
        post.ReviewedById = uid;
        await db.SaveChangesAsync(ct);
        return Ok(new { post.Id, post.Status });
    }

    /// <summary>Відхилити матеріал із причиною (автор побачить її у списку своїх матеріалів).</summary>
    [HttpPost("news/{id:int}/reject")]
    public async Task<IActionResult> Reject(int id, [FromBody] RejectRequest request, CancellationToken ct)
    {
        var reason = request.Reason?.Trim() ?? "";
        if (reason.Length < 3 || reason.Length > 500)
            return BadRequest(new { message = "Вкажіть причину відхилення (від 3 до 500 символів)." });
        var post = await db.NewsPosts.FirstOrDefaultAsync(p => p.Id == id, ct);
        if (post == null) return NotFound(new { message = "Матеріал не знайдено." });
        post.Status = NewsStatuses.Rejected;
        post.PublishedAt = null;
        post.RejectReason = reason;
        post.ReviewedById = User.GetUserId();
        await db.SaveChangesAsync(ct);
        return Ok(new { post.Id, post.Status });
    }

    /// <summary>
    /// Останні коментарі з усього сайту (аніме, манга, новини) для модерації. kind: anime | manga | news (порожньо — усі).
    /// Видалення виконується звичайними маршрутами коментарів: модератор і адмін мають на це право.
    /// </summary>
    [HttpGet("comments")]
    public async Task<ActionResult<StaffCommentsPageDto>> Comments(
        [FromQuery] string? kind, [FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 15, CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 50);
        var take = page * pageSize; // з кожного джерела беремо стільки, скільки потрібно для цієї сторінки
        var k = kind?.Trim().ToLowerInvariant();
        var term = string.IsNullOrWhiteSpace(search) ? null : search.Trim().ToLower();

        var rows = new List<StaffCommentDto>();
        var total = 0;

        if (k is null or "" or "anime")
        {
            var q = db.Comments.AsNoTracking().AsQueryable();
            if (term != null) q = q.Where(c => c.Text.ToLower().Contains(term));
            total += await q.CountAsync(ct);
            var list = await q.OrderByDescending(c => c.CreatedAt).Take(take).ToListAsync(ct);
            var ids = list.Select(c => c.AnimeId).Distinct().ToList();
            var titles = await db.Anime.AsNoTracking().Where(a => ids.Contains(a.Id)).Select(a => new { a.Id, a.Title }).ToDictionaryAsync(a => a.Id, a => a.Title, ct);
            rows.AddRange(list.Select(c => new StaffCommentDto
            {
                Id = c.Id, Kind = "anime", TargetId = c.AnimeId, TargetTitle = titles.GetValueOrDefault(c.AnimeId),
                UserId = c.UserId, Text = c.Text, CreatedAt = c.CreatedAt
            }));
        }
        if (k is null or "" or "manga")
        {
            var q = db.MangaComments.AsNoTracking().AsQueryable();
            if (term != null) q = q.Where(c => c.Text.ToLower().Contains(term));
            total += await q.CountAsync(ct);
            var list = await q.OrderByDescending(c => c.CreatedAt).Take(take).ToListAsync(ct);
            var ids = list.Select(c => c.MangaId).Distinct().ToList();
            var titles = await db.Manga.AsNoTracking().Where(m => ids.Contains(m.Id)).Select(m => new { m.Id, m.Title }).ToDictionaryAsync(m => m.Id, m => m.Title, ct);
            rows.AddRange(list.Select(c => new StaffCommentDto
            {
                Id = c.Id, Kind = "manga", TargetId = c.MangaId, TargetTitle = titles.GetValueOrDefault(c.MangaId),
                UserId = c.UserId, Text = c.Text, CreatedAt = c.CreatedAt
            }));
        }
        if (k is null or "" or "news")
        {
            var q = db.NewsComments.AsNoTracking().AsQueryable();
            if (term != null) q = q.Where(c => c.Text.ToLower().Contains(term));
            total += await q.CountAsync(ct);
            var list = await q.OrderByDescending(c => c.CreatedAt).Take(take).ToListAsync(ct);
            var ids = list.Select(c => c.NewsId).Distinct().ToList();
            var titles = await db.NewsPosts.AsNoTracking().Where(p => ids.Contains(p.Id)).Select(p => new { p.Id, p.Title }).ToDictionaryAsync(p => p.Id, p => p.Title, ct);
            rows.AddRange(list.Select(c => new StaffCommentDto
            {
                Id = c.Id, Kind = "news", TargetId = c.NewsId, TargetTitle = titles.GetValueOrDefault(c.NewsId),
                UserId = c.UserId, Text = c.Text, CreatedAt = c.CreatedAt
            }));
        }

        var pageRows = rows.OrderByDescending(r => r.CreatedAt).Skip((page - 1) * pageSize).Take(pageSize).ToList();
        var userIds = pageRows.Select(r => r.UserId).Distinct().ToList();
        var names = await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).Select(u => new { u.Id, u.Username }).ToDictionaryAsync(u => u.Id, u => u.Username, ct);
        foreach (var r in pageRows) r.Username = names.GetValueOrDefault(r.UserId) ?? "Видалений користувач";

        return Ok(new StaffCommentsPageDto
        {
            Items = pageRows,
            TotalCount = total,
            CurrentPage = page,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize)
        });
    }
}
