namespace AnimeWiki.Api.Models;

public class AnimeEpisode
{
    public int Id { get; set; }
    public int AnimeId { get; set; }
    public decimal? Number { get; set; }
    public string Title { get; set; } = "";
    public string? Thumbnail { get; set; }
    public bool Edited { get; set; }
    /// <summary>Секунда відео, з якої починаються титри. Якщо не задано, плеєр визначає її сам (останні ~12% серії).</summary>
    public int? OutroStart { get; set; }
    public Guid Revision { get; set; } = Guid.NewGuid();
    public List<EpisodeSource> Sources { get; set; } = [];
}

public class EpisodeSource
{
    public int Id { get; set; }
    public int AnimeEpisodeId { get; set; }
    public string Label { get; set; } = "";
    public string Type { get; set; } = "video";
    public string Url { get; set; } = "";
    public bool Imported { get; set; }
}
