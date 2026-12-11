using AnimeWiki.Api.Data;
using AnimeWiki.Api.DTOs.Social;
using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Services;

public static class CommentDtoFactory
{
    /// <summary>Перетворює коментарі на DTO (плоский список): автор, аватар, лайки.</summary>
    public static async Task<List<CommentDto>> BuildAsync(AppDbContext db, List<Comment> comments, int? currentUserId, CancellationToken ct = default)
    {
        var ids = comments.Select(c => c.Id).ToList();
        var userIds = comments.Select(c => c.UserId).Distinct().ToList();

        var likeCounts = await db.CommentLikes.AsNoTracking()
            .Where(l => ids.Contains(l.CommentId))
            .GroupBy(l => l.CommentId)
            .Select(g => new { Id = g.Key, N = g.Count() })
            .ToDictionaryAsync(x => x.Id, x => x.N, ct);

        var mine = new HashSet<int>();
        if (currentUserId.HasValue)
        {
            var uid = currentUserId.Value;
            mine = (await db.CommentLikes.AsNoTracking()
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
                AnimeId = c.AnimeId,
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
