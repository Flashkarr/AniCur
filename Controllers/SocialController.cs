using System.Security.Claims;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.Social;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

public static class ClaimsExtensions
{
    public static int? GetUserId(this ClaimsPrincipal principal) =>
        int.TryParse(principal.FindFirst("sub")?.Value, out var id) ? id : null;

    /// <summary>Адміністратор (усі права).</summary>
    public static bool IsAdmin(this ClaimsPrincipal principal) => principal.FindFirst("role")?.Value == Roles.Admin;

    /// <summary>Адміністратор або модератор: можуть видаляти коментарі та працювати з новинами.</summary>
    public static bool IsStaff(this ClaimsPrincipal principal) => Roles.IsStaff(principal.FindFirst("role")?.Value);
}

/// <summary>Коментарі, лайки та оцінки аніме.</summary>
[ApiController]
public class SocialController : ControllerBase
{
    private readonly AppDbContext _db;

    public SocialController(AppDbContext db) => _db = db;

    /// <summary>Коментарі до аніме. sort: recent (нещодавні), popular (найпопулярніші), all (усі за порядком). По 4 на сторінку.</summary>
    [HttpGet("api/anime/{animeId:int}/comments")]
    public async Task<ActionResult<CommentsPageDto>> GetComments(
        int animeId, [FromQuery] string sort = "recent", [FromQuery] int page = 1, [FromQuery] int pageSize = 4)
    {
        if (page < 1) page = 1;
        if (pageSize < 1) pageSize = 4;
        if (pageSize > 50) pageSize = 50;
        var uid = User.GetUserId();

        var roots = _db.Comments.AsNoTracking().Where(c => c.AnimeId == animeId && c.ParentId == null);
        var total = await roots.CountAsync();

        IQueryable<Comment> ordered = sort switch
        {
            "popular" => roots
                .OrderByDescending(c => _db.CommentLikes.Count(l => l.CommentId == c.Id))
                .ThenByDescending(c => c.CreatedAt),
            "all" => roots.OrderBy(c => c.CreatedAt),
            _ => roots.OrderByDescending(c => c.CreatedAt)
        };

        var pageItems = await ordered.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync();
        var rootIds = pageItems.Select(c => c.Id).ToList();
        var replies = await _db.Comments.AsNoTracking()
            .Where(c => c.ParentId != null && rootIds.Contains(c.ParentId.Value))
            .OrderBy(c => c.CreatedAt)
            .ToListAsync();

        var dtos = await CommentDtoFactory.BuildAsync(_db, pageItems.Concat(replies).ToList(), uid);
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
    [HttpPost("api/anime/{animeId:int}/comments")]
    public async Task<ActionResult<CommentDto>> CreateComment(int animeId, [FromBody] CreateCommentRequest request)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });

        var text = request.Text.Trim();
        if (text.Length == 0)
            return BadRequest(new { message = "Введіть текст коментаря." });

        if (!await _db.Anime.AnyAsync(a => a.Id == animeId))
            return NotFound(new { message = "Аніме не знайдено." });

        int? parentId = null;
        if (request.ParentId.HasValue)
        {
            var parent = await _db.Comments.AsNoTracking()
                .FirstOrDefaultAsync(c => c.Id == request.ParentId.Value && c.AnimeId == animeId);
            if (parent == null)
                return BadRequest(new { message = "Коментар, на який ви відповідаєте, не знайдено." });
            parentId = parent.ParentId ?? parent.Id;
        }

        var comment = new Comment { AnimeId = animeId, UserId = uid.Value, ParentId = parentId, Text = text, CreatedAt = DateTime.UtcNow };
        _db.Comments.Add(comment);
        await _db.SaveChangesAsync();

        var dto = (await CommentDtoFactory.BuildAsync(_db, new List<Comment> { comment }, uid)).First();
        return Ok(dto);
    }

    /// <summary>Видаляє коментар (автор, модератор або адмін) разом із відповідями та лайками.</summary>
    [Authorize]
    [HttpDelete("api/comments/{id:int}")]
    public async Task<IActionResult> DeleteComment(int id)
    {
        var uid = User.GetUserId();
        var comment = await _db.Comments.FirstOrDefaultAsync(c => c.Id == id);
        if (comment == null) return NotFound(new { message = "Коментар не знайдено." });

        if (comment.UserId != uid && !User.IsStaff())
            return Forbid();

        var ids = await _db.Comments.Where(c => c.ParentId == id).Select(c => c.Id).ToListAsync();
        ids.Add(id);
        _db.CommentLikes.RemoveRange(_db.CommentLikes.Where(l => ids.Contains(l.CommentId)));
        _db.Comments.RemoveRange(_db.Comments.Where(c => ids.Contains(c.Id)));
        await _db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>Поставити або прибрати лайк коментаря.</summary>
    [Authorize]
    [HttpPost("api/comments/{id:int}/like")]
    public async Task<ActionResult<LikeResultDto>> ToggleLike(int id)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (!await _db.Comments.AnyAsync(c => c.Id == id))
            return NotFound(new { message = "Коментар не знайдено." });

        var like = await _db.CommentLikes.FirstOrDefaultAsync(l => l.CommentId == id && l.UserId == uid.Value);
        bool liked;
        if (like == null)
        {
            _db.CommentLikes.Add(new CommentLike { CommentId = id, UserId = uid.Value });
            liked = true;
        }
        else
        {
            _db.CommentLikes.Remove(like);
            liked = false;
        }
        await _db.SaveChangesAsync();

        return Ok(new LikeResultDto { Likes = await _db.CommentLikes.CountAsync(l => l.CommentId == id), Liked = liked });
    }

    /// <summary>Середня оцінка користувачів сайту та оцінка поточного користувача.</summary>
    [HttpGet("api/anime/{animeId:int}/rating")]
    public async Task<ActionResult<RatingDto>> GetRating(int animeId)
    {
        var uid = User.GetUserId();
        return Ok(await BuildRatingAsync(animeId, uid));
    }

    /// <summary>Зберігає (або змінює) оцінку 1–10.</summary>
    [Authorize]
    [HttpPut("api/anime/{animeId:int}/rating")]
    public async Task<ActionResult<RatingDto>> SetRating(int animeId, [FromBody] SetRatingRequest request)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (!await _db.Anime.AnyAsync(a => a.Id == animeId))
            return NotFound(new { message = "Аніме не знайдено." });

        var rating = await _db.AnimeRatings.FirstOrDefaultAsync(r => r.AnimeId == animeId && r.UserId == uid.Value);
        if (rating == null)
            _db.AnimeRatings.Add(new AnimeRating { AnimeId = animeId, UserId = uid.Value, Value = request.Value });
        else
            rating.Value = request.Value;
        await _db.SaveChangesAsync();

        return Ok(await BuildRatingAsync(animeId, uid));
    }

    /// <summary>Прибирає оцінку поточного користувача.</summary>
    [Authorize]
    [HttpDelete("api/anime/{animeId:int}/rating")]
    public async Task<ActionResult<RatingDto>> DeleteRating(int animeId)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        var rating = await _db.AnimeRatings.FirstOrDefaultAsync(r => r.AnimeId == animeId && r.UserId == uid.Value);
        if (rating != null)
        {
            _db.AnimeRatings.Remove(rating);
            await _db.SaveChangesAsync();
        }
        return Ok(await BuildRatingAsync(animeId, uid));
    }

    private async Task<RatingDto> BuildRatingAsync(int animeId, int? uid)
    {
        var values = await _db.AnimeRatings.AsNoTracking().Where(r => r.AnimeId == animeId).Select(r => r.Value).ToListAsync();
        int? mine = null;
        if (uid.HasValue)
        {
            var userId = uid.Value;
            mine = await _db.AnimeRatings.AsNoTracking()
                .Where(r => r.AnimeId == animeId && r.UserId == userId)
                .Select(r => (int?)r.Value)
                .FirstOrDefaultAsync();
        }
        return new RatingDto
        {
            Count = values.Count,
            Average = values.Count > 0 ? Math.Round(values.Average(), 1) : null,
            Mine = mine
        };
    }
}
