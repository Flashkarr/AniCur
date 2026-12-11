namespace AnimeWiki.Api.Models;

public class Anime
{
    public int Id { get; set; }
    public int AniListId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? OriginalTitle { get; set; }
    public string? Description { get; set; }
    public string? CoverImageUrl { get; set; }
    public DateTime? EpisodesSyncedAt { get; set; }
    public int? Episodes { get; set; }
    public double? Rating { get; set; }
    public int? Year { get; set; }
    public int? Month { get; set; }
    public int Views { get; set; }
    public string? Country { get; set; }
    public string? Director { get; set; }
    public int? Duration { get; set; }
    public string? AgeRating { get; set; }
    public string? Translation { get; set; }
    public string? VoiceActors { get; set; }
    public string? TrailerId { get; set; }
    public string? BannerUrl { get; set; }

    public ICollection<Genre> Genres { get; set; } = new List<Genre>();
    public ICollection<Character> Characters { get; set; } = new List<Character>();
}
