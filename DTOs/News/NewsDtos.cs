namespace AnimeWiki.Api.DTOs.News;

/// <summary>Картка новини чи статті у списках.</summary>
public class NewsCardDto
{
    public int Id { get; set; }
    public string Category { get; set; } = "site";
    public string Title { get; set; } = string.Empty;
    public string? Subtitle { get; set; }
    public string Excerpt { get; set; } = string.Empty;
    public string? CoverUrl { get; set; }
    /// <summary>Дата публікації (а для ще не опублікованих — дата створення).</summary>
    public DateTime Date { get; set; }
    public int CommentsCount { get; set; }
    public int Views { get; set; }
    public int AuthorId { get; set; }
    public string AuthorName { get; set; } = string.Empty;
    public string Status { get; set; } = "published";
    public string? RejectReason { get; set; }
}

public class NewsDetailDto : NewsCardDto
{
    public string Content { get; set; } = string.Empty;
    public string? AuthorAvatarUrl { get; set; }
    public string AuthorRole { get; set; } = "User";
    public bool CanEdit { get; set; }
}

public class NewsListDto
{
    public List<NewsCardDto> Items { get; set; } = new();
    public int TotalCount { get; set; }
    public int CurrentPage { get; set; }
    public int TotalPages { get; set; }
    /// <summary>Скільки матеріалів чекає перевірки (заповнюється лише для персоналу).</summary>
    public int PendingCount { get; set; }
}

public class NewsRequest
{
    public string Category { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Subtitle { get; set; }
    public string Content { get; set; } = string.Empty;
    public string? CoverUrl { get; set; }
    /// <summary>Дата публікації. Враховується лише для персоналу й лише для опублікованих матеріалів; порожньо — не змінювати.</summary>
    public DateTime? PublishedAt { get; set; }
}

public class RejectRequest
{
    public string Reason { get; set; } = string.Empty;
}

public class NewsContactDto
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? AvatarUrl { get; set; }
    /// <summary>Модератори, до яких теж можна звернутися (до трьох).</summary>
    public List<NewsContactPersonDto> Moderators { get; set; } = new();
}

public class NewsContactPersonDto
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
}

public class StaffSummaryDto
{
    public int Pending { get; set; }
    public int Published { get; set; }
    public int Rejected { get; set; }
}

/// <summary>Один коментар у стрічці модератора (аніме, манга або новини).</summary>
public class StaffCommentDto
{
    public int Id { get; set; }
    public string Kind { get; set; } = "anime";
    public int TargetId { get; set; }
    public string? TargetTitle { get; set; }
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string Text { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
}

public class StaffCommentsPageDto
{
    public List<StaffCommentDto> Items { get; set; } = new();
    public int TotalCount { get; set; }
    public int CurrentPage { get; set; }
    public int TotalPages { get; set; }
}
