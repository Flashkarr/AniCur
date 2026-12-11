using System.Text.Json.Serialization;

namespace AnimeWiki.Api.Models;

public class User
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    [JsonIgnore]
    public string NormalizedUsername { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    [JsonIgnore]
    public string NormalizedEmail { get; set; } = string.Empty;
    [JsonIgnore]
    public string PasswordHash { get; set; } = string.Empty;
    public string Role { get; set; } = "User";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? City { get; set; }
    public string? About { get; set; }
    [JsonIgnore]
    public string? AvatarData { get; set; }
    public int AvatarVersion { get; set; }
    public string Status { get; set; } = "online";
    public DateTime? LastSeenAt { get; set; }
}
