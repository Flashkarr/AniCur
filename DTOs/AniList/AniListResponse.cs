using System.Text.Json.Serialization;

namespace AnimeWiki.Api.DTOs.AniList;

public class AniListResponse
{
    [JsonPropertyName("data")]
    public AniListData? Data { get; set; }
}

public class AniListData
{
    [JsonPropertyName("Media")]
    public AniListMedia? Media { get; set; }
}

public record StreamingEpisode(string? Title, string? Thumbnail, string? Url, string? Site);

/// <summary>Зовнішнє посилання тайтлу на AniList. Type = STREAMING — офіційний сервіс, де аніме можна дивитися.</summary>
public record AniListExternalLink(string? Site, string? Url, string? Type, string? Language, bool? IsDisabled);

public class AniListMedia
{
    public List<StreamingEpisode?>? StreamingEpisodes { get; set; }

    public List<AniListExternalLink?>? ExternalLinks { get; set; }

    [JsonPropertyName("id")]
    public int Id { get; set; }

    /// <summary>Id цього аніме на MyAnimeList (за ним Jikan віддає список серій).</summary>
    [JsonPropertyName("idMal")]
    public int? IdMal { get; set; }

    [JsonPropertyName("title")]
    public AniListTitle Title { get; set; } = new();

    [JsonPropertyName("description")]
    public string? Description { get; set; }

    [JsonPropertyName("coverImage")]
    public AniListCoverImage? CoverImage { get; set; }

    [JsonPropertyName("episodes")]
    public int? Episodes { get; set; }

    [JsonPropertyName("averageScore")]
    public int? AverageScore { get; set; }

    [JsonPropertyName("genres")]
    public List<string> Genres { get; set; } = new();

    [JsonPropertyName("characters")]
    public AniListCharacterConnection? Characters { get; set; }

    [JsonPropertyName("startDate")]
    public AniListDate? StartDate { get; set; }

    [JsonPropertyName("countryOfOrigin")]
    public string? CountryOfOrigin { get; set; }

    [JsonPropertyName("duration")]
    public int? Duration { get; set; }

    [JsonPropertyName("isAdult")]
    public bool? IsAdult { get; set; }

    [JsonPropertyName("bannerImage")]
    public string? BannerImage { get; set; }

    [JsonPropertyName("trailer")]
    public AniListTrailer? Trailer { get; set; }

    [JsonPropertyName("staff")]
    public AniListStaffConnection? Staff { get; set; }
}

public class AniListDate
{
    [JsonPropertyName("year")]
    public int? Year { get; set; }

    [JsonPropertyName("month")]
    public int? Month { get; set; }
}

public class AniListTrailer
{
    [JsonPropertyName("id")]
    public string? Id { get; set; }

    [JsonPropertyName("site")]
    public string? Site { get; set; }
}

public class AniListStaffConnection
{
    [JsonPropertyName("edges")]
    public List<AniListStaffEdge?>? Edges { get; set; }
}

public class AniListStaffEdge
{
    [JsonPropertyName("role")]
    public string? Role { get; set; }

    [JsonPropertyName("node")]
    public AniListStaffNode? Node { get; set; }
}

public class AniListStaffNode
{
    [JsonPropertyName("name")]
    public AniListCharacterName? Name { get; set; }
}

public class AniListCharacterEdge
{
    [JsonPropertyName("voiceActors")]
    public List<AniListStaffNode?>? VoiceActors { get; set; }
}

public class AniListCoverImage
{
    [JsonPropertyName("extraLarge")]
    public string? ExtraLarge { get; set; }

    [JsonPropertyName("large")]
    public string? Large { get; set; }
}

public class AniListTitle
{
    [JsonPropertyName("romaji")]
    public string? Romaji { get; set; }

    [JsonPropertyName("english")]
    public string? English { get; set; }

    [JsonPropertyName("native")]
    public string? Native { get; set; }
}

public class AniListCharacterConnection
{
    [JsonPropertyName("edges")]
    public List<AniListCharacterEdge?>? Edges { get; set; }

    [JsonPropertyName("nodes")]
    public List<AniListCharacterNode> Nodes { get; set; } = new();
}

public class AniListCharacterNode
{
    [JsonPropertyName("id")]
    public int Id { get; set; }

    [JsonPropertyName("name")]
    public AniListCharacterName Name { get; set; } = new();

    [JsonPropertyName("image")]
    public AniListCharacterImage? Image { get; set; }
}

public class AniListCharacterName
{
    [JsonPropertyName("full")]
    public string? Full { get; set; }

    [JsonPropertyName("native")]
    public string? Native { get; set; }
}

public class AniListCharacterImage
{
    [JsonPropertyName("large")]
    public string? Large { get; set; }
}
