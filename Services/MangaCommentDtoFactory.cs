using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.Social;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public static class MangaCommentDtoFactory
{
    /// <summary>Перетворює коментарі до манги на DTO (плоский список): автор, аватар, лайки. Формат такий самий, як у коментарів аніме.</summary>
    public static async Task<List<CommentDto>> BuildAsync(AppDbContext db, List<MangaComment> comments, int? currentUserId, CancellationToken ct = default)
    {
        var ids = comments.Select(c => c.Id).ToList();
        var userIds = comments.Select(c => c.UserId).Distinct().ToList();

        var likeCounts = await db.MangaCommentLikes.AsNoTracking()
            .Where(l => ids.Contains(l.CommentId))
            .GroupBy(l => l.CommentId)
            .Select(g => new { Id = g.Key, N = g.Count() })
            .ToDictionaryAsync(x => x.Id, x => x.N, ct);

        var mine = new HashSet<int>();
        if (currentUserId.HasValue)
        {
            var uid = currentUserId.Value;
            mine = (await db.MangaCommentLikes.AsNoTracking()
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
                Kind = "manga",
                MangaId = c.MangaId,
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

public static class CommentCounts
{
    /// <summary>Скільки коментарів залишив користувач: до аніме, манги та новин разом.</summary>
    public static async Task<int> ForUserAsync(AppDbContext db, int userId, CancellationToken ct = default) =>
        await db.Comments.CountAsync(c => c.UserId == userId, ct) +
        await db.MangaComments.CountAsync(c => c.UserId == userId, ct) +
        await db.NewsComments.CountAsync(c => c.UserId == userId, ct);
}
