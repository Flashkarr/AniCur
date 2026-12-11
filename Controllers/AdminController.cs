using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs;
using AnimeWiki.Api.DTOs.Admin;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace AnimeWiki.Api.Controllers;

/// <summary>Адміністративні операції. Усі маршрути потребують JWT з роллю Admin.</summary>
[ApiController]
[Authorize(Roles = "Admin")]
[Route("api/admin")]
public class AdminController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly AnimeService _animeService;
    private readonly AnimeBulkImportService _bulkImport;
    private readonly IWebHostEnvironment _env;

    public AdminController(AppDbContext db, AnimeService animeService, AnimeBulkImportService bulkImport, IWebHostEnvironment env)
    {
        _db = db;
        _animeService = animeService;
        _bulkImport = bulkImport;
        _env = env;
    }

    [HttpGet("overview")]
    public async Task<ActionResult<AdminOverviewDto>> Overview()
    {
        var recent = await _db.Anime.AsNoTracking()
            .OrderByDescending(x => x.Id)
            .Take(5)
            .Include(x => x.Genres)
            .Include(x => x.Characters)
            .AsSplitQuery()
            .ToListAsync();

        return Ok(new AdminOverviewDto
        {
            AnimeCount = await _db.Anime.CountAsync(),
            GenreCount = await _db.Genres.CountAsync(),
            CharacterCount = await _db.Characters.CountAsync(),
            UserCount = await _db.Users.CountAsync(),
            AdminCount = await _db.Users.CountAsync(x => x.Role == "Admin"),
            ModeratorCount = await _db.Users.CountAsync(x => x.Role == "Moderator"),
            NewsCount = await _db.NewsPosts.CountAsync(x => x.Status == "published"),
            PendingNewsCount = await _db.NewsPosts.CountAsync(x => x.Status == "pending"),
            RecentAnime = recent.Select(ToAnimeDto).ToList()
        });
    }

    [HttpGet("anime")]
    public async Task<ActionResult<PagedResponse<AdminAnimeDto>>> ListAnime(
        [FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 12)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = _db.Anime.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var value = search.Trim().ToLower();
            query = query.Where(x => x.Title.ToLower().Contains(value) ||
                (x.OriginalTitle != null && x.OriginalTitle.ToLower().Contains(value)));
        }

        var count = await query.CountAsync();
        var items = await query.OrderByDescending(x => x.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Include(x => x.Genres).Include(x => x.Characters)
            .AsSplitQuery().ToListAsync();

        return Ok(new PagedResponse<AdminAnimeDto>
        {
            Items = items.Select(ToAnimeDto).ToList(),
            TotalCount = count,
            CurrentPage = page,
            TotalPages = (int)Math.Ceiling(count / (double)pageSize)
        });
    }

    [HttpGet("anime/{id:int}")]
    public async Task<ActionResult<AdminAnimeDto>> GetAnime(int id)
    {
        var anime = await _db.Anime.AsNoTracking()
            .Include(x => x.Genres).Include(x => x.Characters)
            .AsSplitQuery().FirstOrDefaultAsync(x => x.Id == id);
        return anime == null ? NotFound() : Ok(ToAnimeDto(anime));
    }

    [HttpPost("anime")]
    public async Task<ActionResult<AdminAnimeDto>> CreateAnime([FromBody] AnimeUpsertRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Title))
            return BadRequest(new { message = "Назва аніме обов'язкова." });
        if (await _db.Anime.AnyAsync(x => x.AniListId == request.AniListId))
            return Conflict(new { message = "Такий AniList ID уже використовується." });

        var genreIds = request.GenreIds.Distinct().ToArray();
        var genres = await _db.Genres.Where(x => genreIds.Contains(x.Id)).ToListAsync();
        if (genres.Count != genreIds.Length)
            return BadRequest(new { message = "Один або декілька жанрів не існують." });

        var anime = new Anime();
        ApplyAnime(anime, request);
        anime.Genres = genres;
        _db.Anime.Add(anime);
        try
        {
            await _db.SaveChangesAsync();
        }
        catch (DbUpdateException ex) when (IsUniqueViolation(ex))
        {
            return Conflict(new { message = "Такий AniList ID уже використовується." });
        }
        return CreatedAtAction(nameof(GetAnime), new { id = anime.Id }, ToAnimeDto(anime));
    }

    [HttpPut("anime/{id:int}")]
    public async Task<ActionResult<AdminAnimeDto>> UpdateAnime(
        int id, [FromBody] AnimeUpsertRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Title))
            return BadRequest(new { message = "Назва аніме обов'язкова." });
        var anime = await _db.Anime.Include(x => x.Genres)
            .Include(x => x.Characters).FirstOrDefaultAsync(x => x.Id == id);
        if (anime == null) return NotFound();
        if (await _db.Anime.AnyAsync(x => x.Id != id && x.AniListId == request.AniListId))
            return Conflict(new { message = "Такий AniList ID уже використовується." });

        var genreIds = request.GenreIds.Distinct().ToArray();
        var genres = await _db.Genres.Where(x => genreIds.Contains(x.Id)).ToListAsync();
        if (genres.Count != genreIds.Length)
            return BadRequest(new { message = "Один або декілька жанрів не існують." });

        ApplyAnime(anime, request);
        anime.Genres.Clear();
        foreach (var genre in genres) anime.Genres.Add(genre);
        try
        {
            await _db.SaveChangesAsync();
        }
        catch (DbUpdateException ex) when (IsUniqueViolation(ex))
        {
            return Conflict(new { message = "Такий AniList ID уже використовується." });
        }
        return Ok(ToAnimeDto(anime));
    }

    [HttpDelete("anime/{id:int}")]
    public async Task<IActionResult> DeleteAnime(int id)
    {
        var anime = await _db.Anime.FindAsync(id);
        if (anime == null) return NotFound();
        _db.Anime.Remove(anime);
        await _db.SaveChangesAsync();
        return NoContent();
    }

    public record AnimeBulkDeleteRequest(int[]? Ids);
    public record AnimeDeleteAllRequest(string? Confirm);

    /// <summary>
    /// Видалити вибрані аніме разом із серіями, коментарями, оцінками та історією переглядів.
    /// Жанри й персонажі лишаються (вони спільні для інших аніме).
    /// </summary>
    [HttpPost("anime/bulk-delete")]
    public async Task<IActionResult> BulkDeleteAnime([FromBody] AnimeBulkDeleteRequest request, CancellationToken ct)
    {
        var ids = (request.Ids ?? []).Distinct().Take(1000).ToArray();
        if (ids.Length == 0) return BadRequest(new { message = "Не вибрано жодного аніме." });
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        await _db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "CommentLikes" WHERE "CommentId" IN (SELECT "Id" FROM "Comments" WHERE "AnimeId" = ANY({ids}))""", ct);
        await _db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "Comments" WHERE "AnimeId" = ANY({ids})""", ct);
        await _db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "AnimeRatings" WHERE "AnimeId" = ANY({ids})""", ct);
        await _db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "WatchHistory" WHERE "AnimeId" = ANY({ids})""", ct);
        var deleted = await _db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM "Anime" WHERE "Id" = ANY({ids})""", ct);
        await tx.CommitAsync(ct);
        return Ok(new { deleted });
    }

    /// <summary>Очистити весь каталог аніме (для нового імпорту з нуля). Потрібне підтвердження confirm = "delete".</summary>
    [HttpPost("anime/delete-all")]
    public async Task<IActionResult> DeleteAllAnime([FromBody] AnimeDeleteAllRequest request, CancellationToken ct)
    {
        if (request.Confirm != "delete") return BadRequest(new { message = "Потрібне підтвердження видалення." });
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        await _db.Database.ExecuteSqlRawAsync("""DELETE FROM "CommentLikes";""", ct);
        await _db.Database.ExecuteSqlRawAsync("""DELETE FROM "Comments";""", ct);
        await _db.Database.ExecuteSqlRawAsync("""DELETE FROM "AnimeRatings";""", ct);
        await _db.Database.ExecuteSqlRawAsync("""DELETE FROM "WatchHistory";""", ct);
        var deleted = await _db.Database.ExecuteSqlRawAsync("""DELETE FROM "Anime";""", ct);
        await tx.CommitAsync(ct);
        return Ok(new { deleted });
    }

    [HttpPost("anime/import/{aniListId:int}")]
    public async Task<IActionResult> ImportFromAniList(int aniListId)
    {
        if (aniListId < 1) return BadRequest(new { message = "Некоректний AniList ID." });
        try
        {
            var anime = await _animeService.ImportOrUpdateAnimeAsync(aniListId);
            // Серії 1…N створюються одразу (без демо-відео: справжнє відео чи демо адмін додає сам)
            await EpisodeCatalog.PrepareAsync(_db, anime.Id, false, HttpContext.RequestAborted);
            return Ok(new { anime.Id, anime.AniListId, anime.Title });
        }
        catch (KeyNotFoundException)
        {
            return NotFound(new { message = "Аніме не знайдено на AniList." });
        }
        catch (HttpRequestException)
        {
            return StatusCode(502, new { message = "AniList тимчасово недоступний." });
        }
    }

    [HttpGet("anime/import/popular/status")]
    public ActionResult<AnimeImportProgress> PopularImportStatus()
    {
        return Ok(_bulkImport.GetProgress());
    }

    [HttpPost("anime/import/popular")]
    public IActionResult ImportPopular([FromBody] PopularImportRequest request)
    {
        if (request.Count < 1 || request.Count > 500)
            return BadRequest(new { message = "Можна імпортувати від 1 до 500 аніме за один запуск." });

        if (!_bulkImport.TryStart(request.Count, out var progress))
            return Conflict(new { message = "Імпорт уже виконується. Дочекайся завершення або зупини його.", progress });

        return Accepted(progress);
    }

    [HttpPost("anime/import/popular/cancel")]
    public IActionResult CancelPopularImport()
    {
        return _bulkImport.TryCancel()
            ? Ok(_bulkImport.GetProgress())
            : Conflict(new { message = "Зараз немає активного імпорту." });
    }

    [HttpGet("genres")]
    public async Task<ActionResult<List<AdminGenreDto>>> ListGenres()
    {
        var genres = await _db.Genres.AsNoTracking()
            .OrderBy(x => x.Name)
            .Select(x => new AdminGenreDto
            {
                Id = x.Id,
                Name = x.Name,
                AnimeCount = x.Animes.Count
            }).ToListAsync();

        // Скільки манги в кожному жанрі (жанри манги зберігаються масивом назв)
        var mangaCounts = (await _db.Manga.AsNoTracking().Select(m => m.Genres).ToListAsync())
            .SelectMany(g => g)
            .GroupBy(g => g, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);
        foreach (var g in genres) g.MangaCount = mangaCounts.GetValueOrDefault(g.Name);
        return Ok(genres);
    }

    [HttpPost("genres")]
    public async Task<ActionResult<AdminGenreDto>> CreateGenre([FromBody] GenreRequest request)
    {
        var name = request.Name.Trim();
        if (name.Length == 0) return BadRequest(new { message = "Вкажіть назву жанру." });
        if (await _db.Genres.AnyAsync(x => x.Name.ToLower() == name.ToLower()))
            return Conflict(new { message = "Такий жанр уже існує." });
        var genre = new Genre { Name = name };
        _db.Genres.Add(genre);
        try { await _db.SaveChangesAsync(); }
        catch (DbUpdateException ex) when (IsUniqueViolation(ex))
        { return Conflict(new { message = "Такий жанр уже існує." }); }
        return CreatedAtAction(nameof(ListGenres), null,
            new AdminGenreDto { Id = genre.Id, Name = genre.Name, AnimeCount = 0 });
    }

    [HttpPut("genres/{id:int}")]
    public async Task<ActionResult<AdminGenreDto>> UpdateGenre(int id, [FromBody] GenreRequest request)
    {
        var genre = await _db.Genres.FirstOrDefaultAsync(x => x.Id == id);
        if (genre == null) return NotFound();
        var name = request.Name.Trim();
        if (name.Length == 0) return BadRequest(new { message = "Вкажіть назву жанру." });
        if (await _db.Genres.AnyAsync(x => x.Id != id && x.Name.ToLower() == name.ToLower()))
            return Conflict(new { message = "Такий жанр уже існує." });
        var oldName = genre.Name;
        genre.Name = name;
        try { await _db.SaveChangesAsync(); }
        catch (DbUpdateException ex) when (IsUniqueViolation(ex))
        { return Conflict(new { message = "Такий жанр уже існує." }); }
        // Назва жанру змінилася: оновлюємо її й у манзі (там жанри зберігаються масивом назв)
        await _db.Database.ExecuteSqlInterpolatedAsync($"UPDATE \"Manga\" SET \"Genres\" = array_replace(\"Genres\", {oldName}, {name}) WHERE {oldName} = ANY(\"Genres\")");
        return Ok(new AdminGenreDto
        {
            Id = genre.Id, Name = genre.Name,
            AnimeCount = await _db.Anime.CountAsync(x => x.Genres.Any(g => g.Id == id)),
            MangaCount = await _db.Manga.CountAsync(m => m.Genres.Contains(genre.Name))
        });
    }

    [HttpDelete("genres/{id:int}")]
    public async Task<IActionResult> DeleteGenre(int id)
    {
        var genre = await _db.Genres.FindAsync(id);
        if (genre == null) return NotFound();
        _db.Genres.Remove(genre);
        await _db.SaveChangesAsync();
        await _db.Database.ExecuteSqlInterpolatedAsync($"UPDATE \"Manga\" SET \"Genres\" = array_remove(\"Genres\", {genre.Name}) WHERE {genre.Name} = ANY(\"Genres\")");
        return NoContent();
    }

    [HttpGet("users")]
    public async Task<ActionResult<PagedResponse<AdminUserDto>>> ListUsers(
        [FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 12)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = _db.Users.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var value = search.Trim().ToUpperInvariant();
            query = query.Where(x => x.NormalizedUsername.Contains(value) || x.NormalizedEmail.Contains(value));
        }

        var count = await query.CountAsync();
        var users = await query.OrderByDescending(x => x.CreatedAt)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(x => new { x.Id, x.Username, x.Email, x.Role, x.CreatedAt, HasAvatar = x.AvatarData != null && x.AvatarData != "", x.AvatarVersion })
            .ToListAsync();
        var userDtos = users.Select(x => new AdminUserDto
        {
            Id = x.Id, Username = x.Username, Email = x.Email, Role = x.Role, CreatedAt = x.CreatedAt,
            AvatarUrl = x.HasAvatar ? $"/api/users/{x.Id}/avatar?v={x.AvatarVersion}" : null
        }).ToList();
        return Ok(new PagedResponse<AdminUserDto>
        {
            Items = userDtos, TotalCount = count, CurrentPage = page,
            TotalPages = (int)Math.Ceiling(count / (double)pageSize)
        });
    }

    /// <summary>
    /// Видача ролі: User, Moderator або Admin (лише адміністратор). Роль діє одразу, без повторного входу.
    /// Свою роль змінити не можна, а також не можна прибрати роль в останнього адміністратора.
    /// </summary>
    [HttpPut("users/{id:int}/role")]
    public async Task<ActionResult<AdminUserDto>> SetRole(int id, [FromBody] SetRoleRequest request)
    {
        var wanted = request.Role?.Trim() ?? "";
        var role = Roles.All.FirstOrDefault(r => string.Equals(r, wanted, StringComparison.OrdinalIgnoreCase));
        if (role == null) return BadRequest(new { message = "Невідома роль. Доступні: User, Moderator, Admin." });

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (user == null) return NotFound(new { message = "Користувача не знайдено." });
        if (user.Id == User.GetUserId())
            return BadRequest(new { message = "Свою роль змінювати не можна." });
        if (user.Role == Roles.Admin && role != Roles.Admin && await _db.Users.CountAsync(u => u.Role == Roles.Admin) <= 1)
            return BadRequest(new { message = "Не можна прибрати роль в останнього адміністратора." });

        user.Role = role;
        await _db.SaveChangesAsync();
        return Ok(new AdminUserDto
        {
            Id = user.Id, Username = user.Username, Email = user.Email, Role = user.Role, CreatedAt = user.CreatedAt,
            AvatarUrl = string.IsNullOrEmpty(user.AvatarData) ? null : $"/api/users/{user.Id}/avatar?v={user.AvatarVersion}"
        });
    }

    private static void ApplyAnime(Anime anime, AnimeUpsertRequest request)
    {
        anime.AniListId = request.AniListId;
        anime.Title = request.Title.Trim();
        anime.OriginalTitle = string.IsNullOrWhiteSpace(request.OriginalTitle)
            ? null : request.OriginalTitle.Trim();
        anime.Description = string.IsNullOrWhiteSpace(request.Description)
            ? null : request.Description.Trim();
        anime.CoverImageUrl = string.IsNullOrWhiteSpace(request.CoverImageUrl)
            ? null : request.CoverImageUrl.Trim();
        anime.Episodes = request.Episodes;
        anime.Rating = request.Rating;
    }

    private static AdminAnimeDto ToAnimeDto(Anime x) => new()
    {
        Id = x.Id,
        AniListId = x.AniListId,
        Title = x.Title,
        OriginalTitle = x.OriginalTitle,
        Description = x.Description,
        CoverImageUrl = x.CoverImageUrl,
        Episodes = x.Episodes,
        Rating = x.Rating,
        GenreIds = x.Genres.Select(g => g.Id).ToList(),
        Genres = x.Genres.Select(g => g.Name).OrderBy(n => n).ToList(),
        CharactersCount = x.Characters.Count
    };

    private static bool IsUniqueViolation(DbUpdateException exception) =>
        exception.InnerException is PostgresException
        { SqlState: PostgresErrorCodes.UniqueViolation };
}
