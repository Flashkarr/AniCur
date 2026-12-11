namespace AnimeWiki.Api.Models;

// Коментарі, лайки та оцінки манги. Це окремі таблиці (а не стовпець у Comments), тому id манги
// ніколи не змішуються з id аніме, а наявні коментарі аніме не змінюються.

public class MangaComment
{
    public int Id { get; set; }
    public int MangaId { get; set; }
    public int UserId { get; set; }
    public int? ParentId { get; set; }
    public string Text { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class MangaCommentLike
{
    public int CommentId { get; set; }
    public int UserId { get; set; }
}

public class MangaRating
{
    public int MangaId { get; set; }
    public int UserId { get; set; }
    public int Value { get; set; }
}

/// <summary>Історія читання манги: остання відкрита манга та номер розділу (як WatchHistory для аніме).</summary>
public class MangaHistoryEntry
{
    public int UserId { get; set; }
    public int MangaId { get; set; }
    public decimal? Chapter { get; set; }
    public DateTime ViewedAt { get; set; } = DateTime.UtcNow;
}
