namespace AnimeWiki.Api.DTOs.Auth;

public class UserResponse
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Role { get; set; } = "User";
    public DateTime CreatedAt { get; set; }
    public string? City { get; set; }
    public string? About { get; set; }
    public string? AvatarUrl { get; set; }
    public string Status { get; set; } = "online";
    public DateTime? LastSeenAt { get; set; }
    public int CommentsCount { get; set; }

    public static UserResponse From(Models.User user, int commentsCount = 0) => new()
    {
        Id = user.Id,
        Username = user.Username,
        Email = user.Email,
        Role = user.Role,
        CreatedAt = user.CreatedAt,
        City = user.City,
        About = user.About,
        AvatarUrl = string.IsNullOrEmpty(user.AvatarData) ? null : $"/api/users/{user.Id}/avatar?v={user.AvatarVersion}",
        Status = user.Status,
        LastSeenAt = user.LastSeenAt,
        CommentsCount = commentsCount
    };
}

public class AuthResponse
{
    public string Token { get; set; } = string.Empty;
    public string TokenType { get; set; } = "Bearer";
    public DateTime ExpiresAt { get; set; }
    public UserResponse User { get; set; } = new();
}
