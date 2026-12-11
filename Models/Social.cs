namespace AnimeWiki.Api.Models;

public class Comment
{
    public int Id { get; set; }
    public int AnimeId { get; set; }
    public int UserId { get; set; }
    public int? ParentId { get; set; }
    public string Text { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class CommentLike
{
    public int CommentId { get; set; }
    public int UserId { get; set; }
}

public class AnimeRating
{
    public int AnimeId { get; set; }
    public int UserId { get; set; }
    public int Value { get; set; }
}

public class WatchHistoryEntry
{
    public int UserId { get; set; }
    public int AnimeId { get; set; }
    public int? Episode { get; set; }
    public DateTime ViewedAt { get; set; } = DateTime.UtcNow;
}
