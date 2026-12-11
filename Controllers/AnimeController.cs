using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AnimeController : ControllerBase
{
    private readonly AppDbContext _context;

    public AnimeController(AppDbContext context)
    {
        _context = context;
    }

    /// <summary>Отримує список аніме з пошуком, фільтрацією за жанром та пагінацією.</summary>
    [HttpGet]
    public async Task<ActionResult<PagedResponse<AnimeListItemDto>>> GetAnimeList(
        [FromQuery] string? search,
        [FromQuery] string? genre,
        [FromQuery] int? year,
        [FromQuery] int? month,
        [FromQuery] string? sort,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        if (page < 1) page = 1;
        if (pageSize < 1) pageSize = 20;
        if (pageSize > 100) pageSize = 100;

        var query = _context.Anime.AsQueryable();

        if (!string.IsNullOrWhiteSpace(search))
        {
            var searchLower = search.Trim().ToLower();
            query = query.Where(a =>
                a.Title.ToLower().Contains(searchLower) ||
                (a.OriginalTitle != null && a.OriginalTitle.ToLower().Contains(searchLower)));
        }

        if (!string.IsNullOrWhiteSpace(genre))
        {
            var genreLower = genre.Trim().ToLower();
            query = query.Where(a => a.Genres.Any(g => g.Name.ToLower() == genreLower));
        }

        // Календар: рік та (необов'язково) місяць виходу
        if (year.HasValue)
            query = query.Where(a => a.Year == year.Value);
        if (month.HasValue)
            query = query.Where(a => a.Month == month.Value);

        var totalCount = await query.CountAsync();

        // sort: popular — за переглядами, new — найновіші, old — найстаріші, інакше — за рейтингом
        var ordered = (sort ?? "").ToLowerInvariant() switch
        {
            "popular" => query.OrderByDescending(a => a.Views).ThenByDescending(a => a.Rating).ThenBy(a => a.Title),
            "new" => query.OrderByDescending(a => a.Year.HasValue).ThenByDescending(a => a.Year).ThenByDescending(a => a.Month).ThenBy(a => a.Title),
            "old" => query.OrderByDescending(a => a.Year.HasValue).ThenBy(a => a.Year).ThenBy(a => a.Month).ThenBy(a => a.Title),
            _ => query.OrderByDescending(a => a.Rating.HasValue).ThenByDescending(a => a.Rating).ThenBy(a => a.Title),
        };

        var items = await ordered
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(a => new AnimeListItemDto
            {
                Id = a.Id,
                Title = a.Title,
                CoverImageUrl = a.CoverImageUrl,
                Episodes = a.Episodes,
                Rating = a.Rating,
                Year = a.Year,
                Month = a.Month,
                Views = a.Views,
                BannerUrl = a.BannerUrl,
                Country = a.Country,
                AgeRating = a.AgeRating,
                Genres = a.Genres.Select(g => g.Name).ToList(),
                CommentsCount = _context.Comments.Count(c => c.AnimeId == a.Id)
            })
            .ToListAsync();

        return Ok(new PagedResponse<AnimeListItemDto>
        {
            Items = items,
            TotalCount = totalCount,
            CurrentPage = page,
            TotalPages = (int)Math.Ceiling(totalCount / (double)pageSize)
        });
    }

    /// <summary>Зараховує перегляд сторінки аніме (фронтенд викликає один раз за сеанс).</summary>
    [HttpPost("{id:int}/view")]
    public async Task<IActionResult> RegisterView(int id)
    {
        var updated = await _context.Anime.Where(a => a.Id == id)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.Views, a => a.Views + 1));
        return updated == 0 ? NotFound() : NoContent();
    }

    /// <summary>Отримує детальну інформацію про аніме з жанрами та персонажами.</summary>
    [HttpGet("{id:int}")]
    public async Task<ActionResult<AnimeDetailDto>> GetAnimeDetails(int id)
    {
        var anime = await _context.Anime
            .AsNoTracking()
            .Include(a => a.Genres)
            .Include(a => a.Characters)
            .FirstOrDefaultAsync(a => a.Id == id);

        if (anime == null)
            return NotFound(new { message = $"Аніме з ID {id} не знайдено." });

        var dto = new AnimeDetailDto
        {
            Id = anime.Id,
            Title = anime.Title,
            OriginalTitle = anime.OriginalTitle,
            Description = anime.Description,
            CoverImageUrl = anime.CoverImageUrl,
            Episodes = anime.Episodes,
            Rating = anime.Rating,
            Year = anime.Year,
            Month = anime.Month,
            Views = anime.Views,
            Country = anime.Country,
            Director = anime.Director,
            Duration = anime.Duration,
            AgeRating = anime.AgeRating,
            Translation = anime.Translation,
            VoiceActors = anime.VoiceActors,
            TrailerId = anime.TrailerId,
            BannerUrl = anime.BannerUrl,
            Genres = anime.Genres.Select(g => g.Name).ToList(),
            Characters = anime.Characters.Select(c => new CharacterDto
            {
                Id = c.Id,
                Name = c.Name,
                ImageUrl = c.ImageUrl
            }).ToList()
        };

        return Ok(dto);
    }
}
