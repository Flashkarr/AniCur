using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.AniList;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public class AnimeService
{
    private readonly AppDbContext _context;
    private readonly AniListService _aniListService;

    public AnimeService(AppDbContext context, AniListService aniListService)
    {
        _context = context;
        _aniListService = aniListService;
    }

    public async Task<(int Received, DateTime? SyncedAt)> SyncEpisodesAsync(Anime anime, CancellationToken ct)
    {
        var media = await _aniListService.GetAnimeByIdAsync(anime.AniListId, ct);
        if (media?.StreamingEpisodes == null)
            throw new HttpRequestException("AniList не повернув даних про серії.");
        await using var tx = await _context.Database.BeginTransactionAsync(ct);
        await EpisodeCatalog.MergeAsync(_context, anime, media.StreamingEpisodes, ct);
        await tx.CommitAsync(ct);
        return (media.StreamingEpisodes.Count, anime.EpisodesSyncedAt);
    }

    public async Task<Anime> ImportOrUpdateAnimeAsync(int aniListId, CancellationToken cancellationToken = default)
    {
        var aniListData = await _aniListService.GetAnimeByIdAsync(aniListId, cancellationToken);
        if (aniListData == null)
            throw new KeyNotFoundException($"Аніме з ID {aniListId} не знайдено в AniList.");

        await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
        await _context.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(71904201)", cancellationToken);
        var incomingGenres = aniListData.Genres ?? new List<string>();
        var existingGenres = await _context.Genres
            .Where(g => incomingGenres.Contains(g.Name))
            .ToListAsync();

        var existingGenreNames = existingGenres.Select(g => g.Name).ToHashSet();
        var newGenres = incomingGenres
            .Where(name => !existingGenreNames.Contains(name))
            .Distinct()
            .Select(name => new Genre { Name = name })
            .ToList();

        var animeGenres = existingGenres.Concat(newGenres).ToList();

        var incomingCharNodes = aniListData.Characters?.Nodes ?? new List<AniListCharacterNode>();
        var incomingCharIds = incomingCharNodes.Select(c => c.Id).Distinct().ToList();

        var existingCharacters = await _context.Characters
            .Where(c => incomingCharIds.Contains(c.AniListId))
            .ToListAsync();

        var existingCharIds = existingCharacters.Select(c => c.AniListId).ToHashSet();

        var newCharacters = incomingCharNodes
            .Where(c => !existingCharIds.Contains(c.Id))
            .Select(c => new Character
            {
                AniListId = c.Id,
                Name = c.Name.Full ?? c.Name.Native ?? "Невідомий",
                ImageUrl = c.Image?.Large
            })
            .ToList();

        var animeCharacters = existingCharacters.Concat(newCharacters).ToList();

        var existingAnime = await _context.Anime
            .Include(a => a.Genres)
            .Include(a => a.Characters)
            .FirstOrDefaultAsync(a => a.AniListId == aniListId);

        if (existingAnime != null)
        {
            MapAnime(existingAnime, aniListData);
            existingAnime.Genres.Clear();
            foreach (var genre in animeGenres)
                existingAnime.Genres.Add(genre);

            existingAnime.Characters.Clear();
            foreach (var character in animeCharacters)
                existingAnime.Characters.Add(character);

        }
        else
        {
            existingAnime = new Anime { Genres = animeGenres, Characters = animeCharacters };
            MapAnime(existingAnime, aniListData);
            _context.Anime.Add(existingAnime);
        }

        await _context.SaveChangesAsync(cancellationToken);
        await EpisodeCatalog.MergeAsync(_context, existingAnime, aniListData.StreamingEpisodes, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return existingAnime;
    }

    private static void MapAnime(Anime anime, AniListMedia data)
    {
        anime.AniListId = data.Id;
        anime.Title = data.Title.English ?? data.Title.Romaji ?? data.Title.Native ?? "Без назви";
        anime.OriginalTitle = data.Title.Native;
        anime.Description = data.Description;
        anime.CoverImageUrl = data.CoverImage?.ExtraLarge ?? data.CoverImage?.Large;
        anime.Episodes = data.Episodes;
        anime.Rating = data.AverageScore.HasValue
            ? data.AverageScore.Value / 10.0
            : null;

        anime.Year = data.StartDate?.Year;
        anime.Month = data.StartDate?.Month;
        anime.Country = data.CountryOfOrigin switch
        {
            "JP" => "Японія",
            "CN" => "Китай",
            "KR" => "Південна Корея",
            "TW" => "Тайвань",
            null or "" => null,
            var c => c
        };
        anime.Duration = data.Duration;
        anime.AgeRating = data.IsAdult == true ? "18+" : data.IsAdult == false ? "Не 18+" : null;
        anime.BannerUrl = data.BannerImage;
        anime.TrailerId = string.Equals(data.Trailer?.Site, "youtube", StringComparison.OrdinalIgnoreCase)
            ? data.Trailer?.Id
            : null;

        var directorRoles = new[] { "Director", "Chief Director", "Series Director" };
        var directors = (data.Staff?.Edges ?? new List<AniListStaffEdge?>())
            .Where(e => e?.Role != null && directorRoles.Contains(e.Role, StringComparer.OrdinalIgnoreCase))
            .Select(e => e!.Node?.Name?.Full)
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .Distinct()
            .Take(2)
            .ToList();
        anime.Director = directors.Count > 0 ? string.Join(", ", directors) : null;

        var actors = data.Characters?.Edges?
            .SelectMany(e => e?.VoiceActors ?? new List<AniListStaffNode?>())
            .Select(v => v?.Name?.Full)
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .Distinct()
            .Take(6)
            .ToList();
        anime.VoiceActors = actors is { Count: > 0 } ? string.Join(", ", actors) : null;
    }
}
