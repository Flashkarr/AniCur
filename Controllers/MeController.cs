using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.Auth;
using AnimeWiki.Api.DTOs.Social;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace AnimeWiki.Api.Controllers;

/// <summary>Профіль поточного користувача: редагування, статус, мої коментарі, історія.</summary>
[ApiController]
[Authorize]
[Route("api/me")]
public class MeController : ControllerBase
{
    private static readonly string[] Statuses = { "online", "offline", "dnd" };
    private static readonly string[] AvatarPrefixes =
        { "data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64," };

    private readonly AppDbContext _db;
    private readonly IPasswordHasher<User> _hasher;

    public MeController(AppDbContext db, IPasswordHasher<User> hasher)
    {
        _db = db;
        _hasher = hasher;
    }

    /// <summary>Зберігає дані профілю, аватар і (за потреби) новий пароль.</summary>
    [HttpPut("profile")]
    public async Task<ActionResult<UserResponse>> UpdateProfile([FromBody] UpdateProfileRequest request)
    {
        var uid = User.GetUserId();
        var user = uid == null ? null : await _db.Users.FirstOrDefaultAsync(u => u.Id == uid.Value);
        if (user == null) return Unauthorized(new { message = "Користувача не знайдено." });

        var username = request.Username.Trim();
        var email = request.Email.Trim();
        var nUser = username.ToUpperInvariant();
        var nEmail = email.ToUpperInvariant();

        if (await _db.Users.AnyAsync(x => x.Id != user.Id && x.NormalizedEmail == nEmail))
            return Conflict(new { message = "Ця електронна пошта вже зайнята." });
        if (await _db.Users.AnyAsync(x => x.Id != user.Id && x.NormalizedUsername == nUser))
            return Conflict(new { message = "Таке ім'я користувача вже зайняте." });

        if (!string.IsNullOrEmpty(request.NewPassword))
        {
            if (string.IsNullOrEmpty(request.CurrentPassword) ||
                _hasher.VerifyHashedPassword(user, user.PasswordHash, request.CurrentPassword) == PasswordVerificationResult.Failed)
                return BadRequest(new { message = "Старий пароль вказано неправильно." });
            user.PasswordHash = _hasher.HashPassword(user, request.NewPassword);
        }

        if (request.AvatarData != null)
        {
            if (request.AvatarData.Length == 0)
            {
                user.AvatarData = null;
                user.AvatarVersion++;
            }
            else
            {
                var prefix = AvatarPrefixes.FirstOrDefault(p => request.AvatarData.StartsWith(p, StringComparison.Ordinal));
                if (prefix == null || request.AvatarData.Length > 400_000)
                    return BadRequest(new { message = "Аватар має бути зображенням PNG, JPEG або WebP до ~300 КБ." });
                try { Convert.FromBase64String(request.AvatarData[prefix.Length..]); }
                catch (FormatException) { return BadRequest(new { message = "Некоректне зображення аватара." }); }
                user.AvatarData = request.AvatarData;
                user.AvatarVersion++;
            }
        }

        user.Username = username;
        user.NormalizedUsername = nUser;
        user.Email = email;
        user.NormalizedEmail = nEmail;
        user.City = string.IsNullOrWhiteSpace(request.City) ? null : request.City.Trim();
        user.About = string.IsNullOrWhiteSpace(request.About) ? null : request.About.Trim();

        try
        {
            await _db.SaveChangesAsync();
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Conflict(new { message = "Ця пошта або ім'я користувача вже використовується." });
        }

        return Ok(UserResponse.From(user, await CommentCounts.ForUserAsync(_db, user.Id)));
    }

    /// <summary>Статус: online (в мережі), offline (не в мережі), dnd (не турбувати).</summary>
    [HttpPut("status")]
    public async Task<ActionResult<UserResponse>> UpdateStatus([FromBody] UpdateStatusRequest request)
    {
        var status = (request.Status ?? "").Trim().ToLowerInvariant();
        if (!Statuses.Contains(status))
            return BadRequest(new { message = "Невідомий статус." });

        var uid = User.GetUserId();
        var user = uid == null ? null : await _db.Users.FirstOrDefaultAsync(u => u.Id == uid.Value);
        if (user == null) return Unauthorized(new { message = "Користувача не знайдено." });

        user.Status = status;
        await _db.SaveChangesAsync();
        return Ok(UserResponse.From(user, await CommentCounts.ForUserAsync(_db, user.Id)));
    }

    /// <summary>Усі коментарі та відповіді поточного користувача (нові зверху).</summary>
    [HttpGet("comments")]
    public async Task<ActionResult<List<CommentDto>>> MyComments()
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });

        var comments = await _db.Comments.AsNoTracking()
            .Where(c => c.UserId == uid.Value)
            .OrderByDescending(c => c.CreatedAt)
            .Take(200)
            .ToListAsync();

        var dtos = await CommentDtoFactory.BuildAsync(_db, comments, uid);
        var animeIds = dtos.Select(d => d.AnimeId).Distinct().ToList();
        var titles = await _db.Anime.AsNoTracking()
            .Where(a => animeIds.Contains(a.Id))
            .Select(a => new { a.Id, a.Title })
            .ToDictionaryAsync(a => a.Id, a => a.Title);
        foreach (var d in dtos)
            d.AnimeTitle = titles.GetValueOrDefault(d.AnimeId);

        // Коментарі до манги показуються в тому самому списку (Kind = "manga")
        var mangaComments = await _db.MangaComments.AsNoTracking()
            .Where(c => c.UserId == uid.Value)
            .OrderByDescending(c => c.CreatedAt)
            .Take(200)
            .ToListAsync();
        if (mangaComments.Count > 0)
        {
            var mangaDtos = await MangaCommentDtoFactory.BuildAsync(_db, mangaComments, uid);
            var mangaIds = mangaDtos.Select(d => d.MangaId ?? 0).Distinct().ToList();
            var mangaTitles = await _db.Manga.AsNoTracking()
                .Where(m => mangaIds.Contains(m.Id))
                .Select(m => new { m.Id, m.Title })
                .ToDictionaryAsync(m => m.Id, m => m.Title);
            foreach (var d in mangaDtos)
                d.MangaTitle = mangaTitles.GetValueOrDefault(d.MangaId ?? 0);
            dtos = dtos.Concat(mangaDtos).OrderByDescending(d => d.CreatedAt).Take(200).ToList();
        }

        // Коментарі до новин і статей (Kind = "news")
        var newsComments = await _db.NewsComments.AsNoTracking()
            .Where(c => c.UserId == uid.Value)
            .OrderByDescending(c => c.CreatedAt)
            .Take(200)
            .ToListAsync();
        if (newsComments.Count > 0)
        {
            var newsDtos = await NewsCommentDtoFactory.BuildAsync(_db, newsComments, uid);
            var newsIds = newsDtos.Select(d => d.NewsId ?? 0).Distinct().ToList();
            var newsTitles = await _db.NewsPosts.AsNoTracking()
                .Where(p => newsIds.Contains(p.Id))
                .Select(p => new { p.Id, p.Title })
                .ToDictionaryAsync(p => p.Id, p => p.Title);
            foreach (var d in newsDtos)
                d.NewsTitle = newsTitles.GetValueOrDefault(d.NewsId ?? 0);
            dtos = dtos.Concat(newsDtos).OrderByDescending(d => d.CreatedAt).Take(200).ToList();
        }
        return Ok(dtos);
    }

    /// <summary>Історія переглядів: аніме та манга разом, нові зверху (останні 100).</summary>
    [HttpGet("history")]
    public async Task<ActionResult<List<HistoryItemDto>>> GetHistory()
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        var userId = uid.Value;

        var anime = await (
            from h in _db.WatchHistory.AsNoTracking()
            where h.UserId == userId
            join a in _db.Anime.AsNoTracking() on h.AnimeId equals a.Id
            orderby h.ViewedAt descending
            select new HistoryItemDto
            {
                Kind = "anime",
                Id = a.Id,
                Title = a.Title,
                CoverImageUrl = a.CoverImageUrl,
                Episode = h.Episode,
                ViewedAt = h.ViewedAt
            }).Take(100).ToListAsync();

        var manga = await (
            from h in _db.MangaHistory.AsNoTracking()
            where h.UserId == userId
            join m in _db.Manga.AsNoTracking() on h.MangaId equals m.Id
            orderby h.ViewedAt descending
            select new HistoryItemDto
            {
                Kind = "manga",
                Id = m.Id,
                Title = m.Title,
                CoverImageUrl = m.Cover,
                Chapter = h.Chapter,
                ViewedAt = h.ViewedAt
            }).Take(100).ToListAsync();

        var items = anime.Concat(manga).OrderByDescending(x => x.ViewedAt).Take(100).ToList();
        return Ok(items);
    }

    /// <summary>Записує перегляд (оновлює час, якщо запис уже є).</summary>
    [HttpPost("history")]
    public async Task<IActionResult> AddHistory([FromBody] AddHistoryRequest request)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (!await _db.Anime.AnyAsync(a => a.Id == request.AnimeId))
            return NotFound(new { message = "Аніме не знайдено." });

        var entry = await _db.WatchHistory.FirstOrDefaultAsync(h => h.UserId == uid.Value && h.AnimeId == request.AnimeId);
        if (entry == null)
            _db.WatchHistory.Add(new WatchHistoryEntry { UserId = uid.Value, AnimeId = request.AnimeId, Episode = request.Episode, ViewedAt = DateTime.UtcNow });
        else
        {
            entry.ViewedAt = DateTime.UtcNow;
            if (request.Episode.HasValue) entry.Episode = request.Episode;
        }
        try { await _db.SaveChangesAsync(); }
        catch (DbUpdateException) { /* гонка двох однакових запитів — запис уже створений */ }
        return NoContent();
    }

    /// <summary>Записує читання манги (оновлює час і розділ, якщо запис уже є).</summary>
    [HttpPost("history/manga")]
    public async Task<IActionResult> AddMangaHistory([FromBody] AddMangaHistoryRequest request)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        if (!await _db.Manga.AnyAsync(m => m.Id == request.MangaId))
            return NotFound(new { message = "Мангу не знайдено." });

        var entry = await _db.MangaHistory.FirstOrDefaultAsync(h => h.UserId == uid.Value && h.MangaId == request.MangaId);
        if (entry == null)
            _db.MangaHistory.Add(new MangaHistoryEntry { UserId = uid.Value, MangaId = request.MangaId, Chapter = request.Chapter, ViewedAt = DateTime.UtcNow });
        else
        {
            entry.ViewedAt = DateTime.UtcNow;
            if (request.Chapter.HasValue) entry.Chapter = request.Chapter;
        }
        try { await _db.SaveChangesAsync(); }
        catch (DbUpdateException) { /* гонка двох однакових запитів — запис уже створений */ }
        return NoContent();
    }

    /// <summary>Очищає всю історію (аніме й мангу).</summary>
    [HttpDelete("history")]
    public async Task<IActionResult> ClearHistory()
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        _db.WatchHistory.RemoveRange(_db.WatchHistory.Where(h => h.UserId == uid.Value));
        _db.MangaHistory.RemoveRange(_db.MangaHistory.Where(h => h.UserId == uid.Value));
        await _db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>Видаляє мангу з історії.</summary>
    [HttpDelete("history/manga/{mangaId:int}")]
    public async Task<IActionResult> RemoveMangaHistory(int mangaId)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        _db.MangaHistory.RemoveRange(_db.MangaHistory.Where(h => h.UserId == uid.Value && h.MangaId == mangaId));
        await _db.SaveChangesAsync();
        return NoContent();
    }

    /// <summary>Видаляє одне аніме з історії.</summary>
    [HttpDelete("history/{animeId:int}")]
    public async Task<IActionResult> RemoveHistory(int animeId)
    {
        var uid = User.GetUserId();
        if (uid == null) return Unauthorized(new { message = "Некоректний токен." });
        _db.WatchHistory.RemoveRange(_db.WatchHistory.Where(h => h.UserId == uid.Value && h.AnimeId == animeId));
        await _db.SaveChangesAsync();
        return NoContent();
    }
}

/// <summary>Публічна віддача аватарів користувачів.</summary>
[ApiController]
[Route("api/users")]
public class UsersController : ControllerBase
{
    private readonly AppDbContext _db;

    public UsersController(AppDbContext db) => _db = db;

    /// <summary>Публічний профіль користувача (без пошти).</summary>
    [AllowAnonymous]
    [HttpGet("{id:int}")]
    public async Task<ActionResult<PublicProfileDto>> Profile(int id)
    {
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id);
        if (user == null) return NotFound(new { message = "Користувача не знайдено." });
        var full = UserResponse.From(user, await CommentCounts.ForUserAsync(_db, id));
        return Ok(new PublicProfileDto
        {
            Id = user.Id, Username = user.Username, AvatarUrl = full.AvatarUrl, Status = user.Status,
            City = user.City, About = user.About, Role = user.Role, CreatedAt = user.CreatedAt,
            LastSeenAt = user.LastSeenAt, CommentsCount = full.CommentsCount
        });
    }

    [AllowAnonymous]
    [HttpGet("{id:int}/avatar")]
    public async Task<IActionResult> Avatar(int id)
    {
        var data = await _db.Users.AsNoTracking().Where(u => u.Id == id).Select(u => u.AvatarData).FirstOrDefaultAsync();
        if (string.IsNullOrEmpty(data)) return NotFound();

        var comma = data.IndexOf(',');
        if (comma < 0 || !data.StartsWith("data:image/", StringComparison.Ordinal)) return NotFound();
        var mime = data[5..data.IndexOf(';')];
        try
        {
            var bytes = Convert.FromBase64String(data[(comma + 1)..]);
            Response.Headers.CacheControl = "public, max-age=86400";
            return File(bytes, mime);
        }
        catch (FormatException)
        {
            return NotFound();
        }
    }
}
