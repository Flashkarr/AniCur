namespace AnimeWiki.Api.Models;

/// <summary>
/// Ролі сайту. Admin має всі права і видає ролі. Moderator працює з новинами, статтями та коментарями,
/// але не додає серій, аніме, мангу тощо. User — звичайний користувач.
/// </summary>
public static class Roles
{
    public const string User = "User";
    public const string Moderator = "Moderator";
    public const string Admin = "Admin";

    public static readonly string[] All = [User, Moderator, Admin];

    public static bool IsStaff(string? role) => role == Admin || role == Moderator;
}
