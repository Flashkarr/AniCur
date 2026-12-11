using System.ComponentModel.DataAnnotations;

namespace AnimeWiki.Api.DTOs.Admin;

public sealed class PopularImportRequest
{
    public int Count { get; set; } = 100;
}

public class AnimeUpsertRequest
{
    [Range(1, int.MaxValue, ErrorMessage = "Вкажіть коректний AniList ID.")]
    public int AniListId { get; set; }

    [Required, StringLength(250, MinimumLength = 1)]
    public string Title { get; set; } = string.Empty;

    [StringLength(250)]
    public string? OriginalTitle { get; set; }

    [StringLength(10000)]
    public string? Description { get; set; }

    [StringLength(2000)]
    public string? CoverImageUrl { get; set; }

    [Range(1, 100000)]
    public int? Episodes { get; set; }

    [Range(0, 10)]
    public double? Rating { get; set; }

    public List<int> GenreIds { get; set; } = new();
}

public class GenreRequest
{
    [Required, StringLength(100, MinimumLength = 1)]
    public string Name { get; set; } = string.Empty;
}

public class AdminAnimeDto
{
    public int Id { get; set; }
    public int AniListId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? OriginalTitle { get; set; }
    public string? Description { get; set; }
    public string? CoverImageUrl { get; set; }
    public int? Episodes { get; set; }
    public double? Rating { get; set; }
    public List<int> GenreIds { get; set; } = new();
    public List<string> Genres { get; set; } = new();
    public int CharactersCount { get; set; }
}

public class AdminGenreDto
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public int AnimeCount { get; set; }
    public int MangaCount { get; set; }
}

public class AdminUserDto
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Role { get; set; } = "User";
    public DateTime CreatedAt { get; set; }
    public string? AvatarUrl { get; set; }
}

public class AdminOverviewDto
{
    public int AnimeCount { get; set; }
    public int GenreCount { get; set; }
    public int CharacterCount { get; set; }
    public int UserCount { get; set; }
    public int AdminCount { get; set; }
    public int ModeratorCount { get; set; }
    public int NewsCount { get; set; }
    public int PendingNewsCount { get; set; }
    public List<AdminAnimeDto> RecentAnime { get; set; } = new();
}

public class SetRoleRequest
{
    public string Role { get; set; } = string.Empty;
}
