using System.Text;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.News;
using AnimeWiki.Api.DTOs.Social;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

/// <summary>Перетворення новин на DTO: автор, кількість коментарів, короткий уривок тексту.</summary>
public static class NewsMapper
{
    /// <summary>Короткий уривок для картки: без службових позначок розмітки, обрізаний по слову.</summary>
    public static string Excerpt(string? content, int max = 220)
    {
        if (string.IsNullOrWhiteSpace(content)) return "";
        var sb = new StringBuilder();
        foreach (var raw in content.Split('\n'))
        {
            var line = raw.Trim().TrimStart('#', '-', '*').Trim();
            if (line.Length == 0) continue;
            if (sb.Length > 0) sb.Append(' ');
            sb.Append(line);
            if (sb.Length > max + 60) break;
        }
        var text = sb.ToString();
        if (text.Length <= max) return text;
        var cut = text.LastIndexOf(' ', max);
        if (cut < max / 2) cut = max;
        return text[..cut].TrimEnd(' ', ',', '.', ';', ':', '-', '—') + "…";
    }

    public static async Task<List<NewsCardDto>> CardsAsync(AppDbContext db, List<NewsPost> posts, CancellationToken ct)
    {
        if (posts.Count == 0) return new List<NewsCardDto>();
        var ids = posts.Select(p => p.Id).ToList();
        var authorIds = posts.Select(p => p.AuthorId).Distinct().ToList();

        var counts = await db.NewsComments.AsNoTracking()
            .Where(c => ids.Contains(c.NewsId))
            .GroupBy(c => c.NewsId)
            .Select(g => new { Id = g.Key, N = g.Count() })
            .ToDictionaryAsync(x => x.Id, x => x.N, ct);
        var authors = await db.Users.AsNoTracking()
            .Where(u => authorIds.Contains(u.Id))
            .Select(u => new { u.Id, u.Username })
            .ToDictionaryAsync(u => u.Id, u => u.Username, ct);

        return posts.Select(p => new NewsCardDto
        {
            Id = p.Id,
            Category = p.Category,
            Title = p.Title,
            Subtitle = p.Subtitle,
            Excerpt = Excerpt(p.Content),
            CoverUrl = p.CoverUrl,
            Date = p.PublishedAt ?? p.CreatedAt,
            CommentsCount = counts.GetValueOrDefault(p.Id),
            Views = p.Views,
            AuthorId = p.AuthorId,
            AuthorName = authors.GetValueOrDefault(p.AuthorId) ?? "Видалений користувач",
            Status = p.Status,
            RejectReason = p.RejectReason
        }).ToList();
    }

    public static async Task<NewsDetailDto> DetailAsync(AppDbContext db, NewsPost post, bool canEdit, CancellationToken ct)
    {
        var card = (await CardsAsync(db, new List<NewsPost> { post }, ct))[0];
        var author = await db.Users.AsNoTracking()
            .Where(u => u.Id == post.AuthorId)
            .Select(u => new { u.Role, HasAvatar = u.AvatarData != null && u.AvatarData != "", u.AvatarVersion })
            .FirstOrDefaultAsync(ct);
        return new NewsDetailDto
        {
            Id = card.Id, Category = card.Category, Title = card.Title, Subtitle = card.Subtitle, Excerpt = card.Excerpt,
            CoverUrl = card.CoverUrl, Date = card.Date, CommentsCount = card.CommentsCount, Views = card.Views,
            AuthorId = card.AuthorId, AuthorName = card.AuthorName, Status = card.Status, RejectReason = card.RejectReason,
            Content = post.Content,
            AuthorRole = author?.Role ?? Roles.User,
            AuthorAvatarUrl = author != null && author.HasAvatar ? $"/api/users/{post.AuthorId}/avatar?v={author.AvatarVersion}" : null,
            CanEdit = canEdit
        };
    }
}

public static class NewsCommentDtoFactory
{
    /// <summary>Перетворює коментарі до новин на DTO (плоский список). Формат такий самий, як у коментарів аніме та манги.</summary>
    public static async Task<List<CommentDto>> BuildAsync(AppDbContext db, List<NewsComment> comments, int? currentUserId, CancellationToken ct = default)
    {
        var ids = comments.Select(c => c.Id).ToList();
        var userIds = comments.Select(c => c.UserId).Distinct().ToList();

        var likeCounts = await db.NewsCommentLikes.AsNoTracking()
            .Where(l => ids.Contains(l.CommentId))
            .GroupBy(l => l.CommentId)
            .Select(g => new { Id = g.Key, N = g.Count() })
            .ToDictionaryAsync(x => x.Id, x => x.N, ct);

        var mine = new HashSet<int>();
        if (currentUserId.HasValue)
        {
            var uid = currentUserId.Value;
            mine = (await db.NewsCommentLikes.AsNoTracking()
                .Where(l => l.UserId == uid && ids.Contains(l.CommentId))
                .Select(l => l.CommentId)
                .ToListAsync(ct)).ToHashSet();
        }

        var users = await db.Users.AsNoTracking()
            .Where(u => userIds.Contains(u.Id))
            .Select(u => new { u.Id, u.Username, HasAvatar = u.AvatarData != null && u.AvatarData != "", u.AvatarVersion, u.Status })
            .ToDictionaryAsync(u => u.Id, ct);

        return comments.Select(c =>
        {
            users.TryGetValue(c.UserId, out var author);
            return new CommentDto
            {
                Id = c.Id,
                Kind = "news",
                NewsId = c.NewsId,
                ParentId = c.ParentId,
                UserId = c.UserId,
                Username = author?.Username ?? "Видалений користувач",
                AvatarUrl = author != null && author.HasAvatar ? $"/api/users/{c.UserId}/avatar?v={author.AvatarVersion}" : null,
                Status = author?.Status ?? "offline",
                Text = c.Text,
                CreatedAt = c.CreatedAt,
                Likes = likeCounts.GetValueOrDefault(c.Id),
                LikedByMe = mine.Contains(c.Id)
            };
        }).ToList();
    }
}
