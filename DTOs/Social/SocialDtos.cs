using System.ComponentModel.DataAnnotations;

namespace AnimeWiki.Api.DTOs.Social;

public class CommentDto
{
    public int Id { get; set; }
    public int AnimeId { get; set; }
    public string? AnimeTitle { get; set; }
    /// <summary>"anime", "manga" або "news": до чого залишено коментар (потрібно в «Моїх коментарях»).</summary>
    public string Kind { get; set; } = "anime";
    public int? MangaId { get; set; }
    public string? MangaTitle { get; set; }
    public int? NewsId { get; set; }
    public string? NewsTitle { get; set; }
    public int? ParentId { get; set; }
    public int UserId { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? AvatarUrl { get; set; }
    public string Text { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public string Status { get; set; } = "online";
    public int Likes { get; set; }
    public bool LikedByMe { get; set; }
    public List<CommentDto> Replies { get; set; } = new();
}

public class PublicProfileDto
{
    public int Id { get; set; }
    public string Username { get; set; } = string.Empty;
    public string? AvatarUrl { get; set; }
    public string Status { get; set; } = "online";
    public string? City { get; set; }
    public string? About { get; set; }
    public string Role { get; set; } = "User";
    public DateTime CreatedAt { get; set; }
    public DateTime? LastSeenAt { get; set; }
    public int CommentsCount { get; set; }
}

public class CommentsPageDto
{
    public List<CommentDto> Items { get; set; } = new();
    public int TotalCount { get; set; }
    public int CurrentPage { get; set; }
    public int TotalPages { get; set; }
}

public class CreateCommentRequest
{
    [Required(ErrorMessage = "Введіть текст коментаря.")]
    [StringLength(1000, MinimumLength = 1, ErrorMessage = "Коментар має містити від 1 до 1000 символів.")]
    public string Text { get; set; } = string.Empty;

    public int? ParentId { get; set; }
}

public class LikeResultDto
{
    public int Likes { get; set; }
    public bool Liked { get; set; }
}

public class RatingDto
{
    public double? Average { get; set; }
    public int Count { get; set; }
    public int? Mine { get; set; }
}

public class SetRatingRequest
{
    [Range(1, 10, ErrorMessage = "Оцінка має бути від 1 до 10.")]
    public int Value { get; set; }
}

public class HistoryItemDto
{
    /// <summary>Тип запису: "anime" або "manga".</summary>
    public string Kind { get; set; } = "anime";
    /// <summary>Id аніме або манги (залежно від Kind).</summary>
    public int Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? CoverImageUrl { get; set; }
    /// <summary>Останній відкритий епізод (лише для аніме).</summary>
    public int? Episode { get; set; }
    /// <summary>Останній відкритий розділ (лише для манги).</summary>
    public decimal? Chapter { get; set; }
    public DateTime ViewedAt { get; set; }
}

public class AddHistoryRequest
{
    public int AnimeId { get; set; }
    public int? Episode { get; set; }
}

public class AddMangaHistoryRequest
{
    public int MangaId { get; set; }
    public decimal? Chapter { get; set; }
}

public class UpdateStatusRequest
{
    public string Status { get; set; } = "online";
}

public class UpdateProfileRequest
{
    [Required(ErrorMessage = "Вкажіть ім'я користувача.")]
    [StringLength(50, MinimumLength = 3, ErrorMessage = "Ім'я користувача має містити від 3 до 50 символів.")]
    [RegularExpression(@"^[\p{L}\p{N}_.-]+$", ErrorMessage = "У імені дозволені літери, цифри, _, . та -.")]
    public string Username { get; set; } = string.Empty;

    [Required(ErrorMessage = "Вкажіть електронну пошту.")]
    [EmailAddress(ErrorMessage = "Некоректна електронна пошта.")]
    [StringLength(256)]
    public string Email { get; set; } = string.Empty;

    [StringLength(100, ErrorMessage = "Назва міста занадто довга.")]
    public string? City { get; set; }

    [StringLength(1000, ErrorMessage = "Текст «О собі» занадто довгий (до 1000 символів).")]
    public string? About { get; set; }

    /// <summary>null — не змінювати, "" — видалити, інакше data URL (png/jpeg/webp).</summary>
    public string? AvatarData { get; set; }

    public string? CurrentPassword { get; set; }

    [StringLength(128, MinimumLength = 8, ErrorMessage = "Новий пароль має містити від 8 до 128 символів.")]
    public string? NewPassword { get; set; }
}
