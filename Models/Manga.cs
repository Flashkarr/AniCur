namespace AnimeWiki.Api.Models;

public class Manga
{
    public int Id { get; set; } // AniList media ID
    public string Title { get; set; } = "";
    public string Romaji { get; set; } = "";
    public string? Native { get; set; }
    public string? Cover { get; set; }
    public string[] Genres { get; set; } = [];
    public int? Chapters { get; set; }
    public int? Volumes { get; set; }
    public string Url { get; set; } = "";
    public int Popularity { get; set; } // 1 = найпопулярніша (порядок у manga.json)
    public int? Year { get; set; }
    public string? Country { get; set; }
    public double? Rating { get; set; } // 0–10 оцінка
    public string? AgeRating { get; set; } // 18+ або не 18+
    public int Views { get; set; }
    /// <summary>Коли востаннє шукали розділи на MangaDex (щоб фонова служба не перевіряла одне й те саме щодня).</summary>
    public DateTime? ChaptersCheckedAt { get; set; }
}

/// <summary>Розділ манги. Source = "upload" (сторінки завантажені на сервер) або "mangadex" (сторінки беруться з MangaDex).</summary>
public class MangaChapter
{
    public int Id { get; set; }
    public int MangaId { get; set; }
    public decimal? Number { get; set; }
    public string Title { get; set; } = "";
    public string Language { get; set; } = "";
    public string Source { get; set; } = "upload";
    public string? ExternalId { get; set; }
    public string[] Pages { get; set; } = [];
    public int PageCount { get; set; }
}
