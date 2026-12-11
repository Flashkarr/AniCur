using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.Social;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

/// <summary>Коментарі, лайки та оцінки манги. Працює так само, як SocialController для аніме, але в окремих таблицях.</summary>
[ApiController]
public class MangaSocialController(AppDbContext db) : ControllerBase
{
    /// <summary>Коментарі до манги. sort: recent (нещодавні), popular (найпопулярніші), all (усі за порядком). По 4 на сторінку.</summary>
    [HttpGet("api/manga/{mangaId:int}/comments")]
    public async Task<ActionResult<CommentsPageDto>> GetComments(
        int mangaId, [FromQuery] string sort = "recent", [FromQuery] int page = 1, [FromQuery] int pageSize = 4, CancellationToken ct = default)
    {
        if (page < 1) page = 1;
        if (pageSize < 1) pageSize = 4;
        if (pageSize > 50) pageSize = 50;
        var uid = User.GetUserId();

        var roots = db.MangaComments.AsNoTracking().Where(c => c.MangaId == mangaId && c.ParentId == null);
        var total = await roots.CountAsync(ct);

        IQueryable<MangaComment> ordered = sort switch
        {
            "popular" => roots
                .OrderByDescending(c => db.MangaCommentLikes.Count(l => l.CommentId == c.Id))
                .ThenByDescending(c => c.CreatedAt),
            "all" => roots.OrderBy(c => c.CreatedAt),
            _ => roots.OrderByDescending(c => c.CreatedAt)
        };

        var pageItems = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        var rootIds = pageItems.Select(c => c.Id).ToList();
        var replies = await db.MangaComments.AsNoTracking()
            .Where(c => c.ParentId != null && rootIds.Contains(c.ParentId.Value))
            .OrderBy(c => c.CreatedAt)
            .ToListAsync(ct);

        var dtos = await MangaCommentDtoFactory.BuildAsync(db, pageItems.Concat(replies).ToList(), uid, ct);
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

    /// <summary>Додає коментар або відповідь (parentId). Відповіді на відповіді прикріплюються до головного коментаря.</summary>
    [Authorize]
    [HttpPost("api/manga/{mangaId:int}/comments")]
    public async Task<ActionResult<CommentDto>> CreateComment(int mangaId, [FromBody] CreateCommentRequest request, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });

        var text = request.Text.Trim();
        if (text.Length == 0)
            return BadRequest(new { message = "Введіть текст коментаря." });

        if (!await db.Manga.AnyAsync(m => m.Id == mangaId, ct))
            return NotFound(new { message = "Мангу не знайдено." });

        int? parentId = null;
        if (request.ParentId.HasValue)
        {
            var parent = await db.MangaComments.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == request.ParentId.Value && c.MangaId == mangaId, ct);
            if (parent == null)
                return BadRequest(new { message = "Коментар, на який ви відповідаєте, не знайдено." });
            parentId = parent.ParentId ?? parent.Id;
        }

        var comment = new MangaComment { MangaId = mangaId, UserId = uid.Value, ParentId = parentId, Text = text, CreatedAt = DateTime.UtcNow };
        db.MangaComments.Add(comment);
        await db.SaveChangesAsync(ct);

        var dto = (await MangaCommentDtoFactory.BuildAsync(db, new List<MangaComment> { comment }, uid, ct)).First();
        return Ok(dto);
    }

    /// <summary>Видаляє коментар (автор, модератор або адмін) разом із відповідями та лайками.</summary>
    [Authorize]
    [HttpDelete("api/manga/comments/{id:int}")]
    public async Task<IActionResult> DeleteComment(int id, CancellationToken ct)
    {
        var uid = User.GetUserId();
        var comment = await db.MangaComments.FirstOrDefaultAsync(c => c.Id == id, ct);
        if (comment == null) return NotFound(new { message = "Коментар не знайдено." });

        if (comment.UserId != uid && !User.IsStaff())
            return Forbid();

        var ids = await db.MangaComments.Where(c => c.ParentId == id).Select(c => c.Id).ToListAsync(ct);
        ids.Add(id);
        db.MangaCommentLikes.RemoveRange(db.MangaCommentLikes.Where(l => ids.Contains(l.CommentId)));
        db.MangaComments.RemoveRange(db.MangaComments.Where(c => ids.Contains(c.Id)));
        await db.SaveChangesAsync(ct);
        return NoContent();
    }

    /// <summary>Поставити або прибрати лайк коментаря до манги.</summary>
    [Authorize]
    [HttpPost("api/manga/comments/{id:int}/like")]
    public async Task<ActionResult<LikeResultDto>> ToggleLike(int id, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (!await db.MangaComments.AnyAsync(c => c.Id == id, ct))
            return NotFound(new { message = "Коментар не знайдено." });

        var like = await db.MangaCommentLikes.FirstOrDefaultAsync(l => l.CommentId == id && l.UserId == uid.Value, ct);
        bool liked;
        if (like == null)
        {
            db.MangaCommentLikes.Add(new MangaCommentLike { CommentId = id, UserId = uid.Value });
            liked = true;
        }
        else
        {
            db.MangaCommentLikes.Remove(like);
            liked = false;
        }
        await db.SaveChangesAsync(ct);

        return Ok(new LikeResultDto { Likes = await db.MangaCommentLikes.CountAsync(l => l.CommentId == id, ct), Liked = liked });
    }

    /// <summary>Середня оцінка користувачів сайту та оцінка поточного користувача.</summary>
    [HttpGet("api/manga/{mangaId:int}/rating")]
    public async Task<ActionResult<RatingDto>> GetRating(int mangaId, CancellationToken ct)
    {
        return Ok(await BuildRatingAsync(mangaId, User.GetUserId(), ct));
    }

    /// <summary>Зберігає (або змінює) оцінку 1–10.</summary>
    [Authorize]
    [HttpPut("api/manga/{mangaId:int}/rating")]
    public async Task<ActionResult<RatingDto>> SetRating(int mangaId, [FromBody] SetRatingRequest request, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (!await db.Manga.AnyAsync(m => m.Id == mangaId, ct))
            return NotFound(new { message = "Мангу не знайдено." });

        var rating = await db.MangaRatings.FirstOrDefaultAsync(r => r.MangaId == mangaId && r.UserId == uid.Value, ct);
        if (rating == null)
            db.MangaRatings.Add(new MangaRating { MangaId = mangaId, UserId = uid.Value, Value = request.Value });
        else
            rating.Value = request.Value;
        await db.SaveChangesAsync(ct);

        return Ok(await BuildRatingAsync(mangaId, uid, ct));
    }

    /// <summary>Прибирає оцінку поточного користувача.</summary>
    [Authorize]
    [HttpDelete("api/manga/{mangaId:int}/rating")]
    public async Task<ActionResult<RatingDto>> DeleteRating(int mangaId, CancellationToken ct)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        var rating = await db.MangaRatings.FirstOrDefaultAsync(r => r.MangaId == mangaId && r.UserId == uid.Value, ct);
        if (rating != null)
        {
            db.MangaRatings.Remove(rating);
            await db.SaveChangesAsync(ct);
        }
        return Ok(await BuildRatingAsync(mangaId, uid, ct));
    }

    private async Task<RatingDto> BuildRatingAsync(int mangaId, int? uid, CancellationToken ct)
    {
        var values = await db.MangaRatings.AsNoTracking().Where(r => r.MangaId == mangaId).Select(r => r.Value).ToListAsync(ct);
        int? mine = null;
        if (uid.HasValue)
        {
            var userId = uid.Value;
            mine = await db.MangaRatings.AsNoTracking()
                .Where(r => r.MangaId == mangaId && r.UserId == userId)
                .Select(r => (int?)r.Value)
                .FirstOrDefaultAsync(ct);
        }
        return new RatingDto
        {
            Count = values.Count,
            Average = values.Count > 0 ? Math.Round(values.Average(), 1) : null,
            Mine = mine
        };
    }
}
