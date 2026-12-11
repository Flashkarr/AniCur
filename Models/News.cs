namespace AnimeWiki.Api.Models;

public static class NewsCategories
{
    /// <summary>Новини сайту: пишуть лише адміністратор і модератор.</summary>
    public const string Site = "site";
    /// <summary>Новини аніме: можуть запропонувати й користувачі (проходять перевірку).</summary>
    public const string Anime = "anime";
    /// <summary>Статті: можуть запропонувати й користувачі (проходять перевірку).</summary>
    public const string Article = "article";

    public static bool IsValid(string? value) => value is Site or Anime or Article;
}

public static class NewsStatuses
{
    public const string Pending = "pending";
    public const string Published = "published";
    public const string Rejected = "rejected";

    public static bool IsValid(string? value) => value is Pending or Published or Rejected;
}

/// <summary>Новина або стаття. Матеріали користувачів потрапляють на перевірку (Pending), а модератор їх публікує або відхиляє.</summary>
public class NewsPost
{
    public int Id { get; set; }
    public string Category { get; set; } = NewsCategories.Site;
    public string Title { get; set; } = string.Empty;
    public string? Subtitle { get; set; }
    public string Content { get; set; } = string.Empty;
    public string? CoverUrl { get; set; }
    public int AuthorId { get; set; }
    public string Status { get; set; } = NewsStatuses.Pending;
    public string? RejectReason { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? PublishedAt { get; set; }
    public int? ReviewedById { get; set; }
    public int Views { get; set; }
}

public class NewsComment
{
    public int Id { get; set; }
    public int NewsId { get; set; }
    public int UserId { get; set; }
    public int? ParentId { get; set; }
    public string Text { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class NewsCommentLike
{
    public int CommentId { get; set; }
    public int UserId { get; set; }
}
