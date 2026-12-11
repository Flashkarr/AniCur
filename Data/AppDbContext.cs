using AnimeWiki.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<Anime> Anime => Set<Anime>();
    public DbSet<Manga> Manga => Set<Manga>();
    public DbSet<MangaChapter> MangaChapters => Set<MangaChapter>();
    public DbSet<Genre> Genres => Set<Genre>();
    public DbSet<Character> Characters => Set<Character>();
    public DbSet<User> Users => Set<User>();
    public DbSet<Comment> Comments => Set<Comment>();
    public DbSet<CommentLike> CommentLikes => Set<CommentLike>();
    public DbSet<AnimeRating> AnimeRatings => Set<AnimeRating>();
    public DbSet<WatchHistoryEntry> WatchHistory => Set<WatchHistoryEntry>();
    public DbSet<MangaComment> MangaComments => Set<MangaComment>();
    public DbSet<MangaCommentLike> MangaCommentLikes => Set<MangaCommentLike>();
    public DbSet<MangaRating> MangaRatings => Set<MangaRating>();
    public DbSet<MangaHistoryEntry> MangaHistory => Set<MangaHistoryEntry>();
    public DbSet<NewsPost> NewsPosts => Set<NewsPost>();
    public DbSet<NewsComment> NewsComments => Set<NewsComment>();
    public DbSet<NewsCommentLike> NewsCommentLikes => Set<NewsCommentLike>();

    public DbSet<AnimeEpisode> AnimeEpisodes => Set<AnimeEpisode>();
    public DbSet<EpisodeSource> EpisodeSources => Set<EpisodeSource>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        // Id манги — це AniList ID (або 1000000+ для доданої вручну), тому БД його не генерує
        modelBuilder.Entity<Manga>().Property(m => m.Id).ValueGeneratedNever();
        modelBuilder.Entity<MangaChapter>().HasOne<Manga>().WithMany().HasForeignKey(c => c.MangaId).OnDelete(DeleteBehavior.Cascade);
        modelBuilder.Entity<MangaChapter>().HasIndex(c => new { c.MangaId, c.Number });
        modelBuilder.Entity<AnimeEpisode>().HasOne<Anime>().WithMany().HasForeignKey(e => e.AnimeId);
        modelBuilder.Entity<AnimeEpisode>().HasIndex(e => new { e.AnimeId, e.Number }).IsUnique();
        modelBuilder.Entity<EpisodeSource>().HasIndex(s => new { s.AnimeEpisodeId, s.Url }).IsUnique();

        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("Users");
            entity.HasKey(u => u.Id);
            entity.Property(u => u.Username).HasMaxLength(50).IsRequired();
            entity.Property(u => u.NormalizedUsername).HasMaxLength(50).IsRequired();
            entity.Property(u => u.Email).HasMaxLength(256).IsRequired();
            entity.Property(u => u.NormalizedEmail).HasMaxLength(256).IsRequired();
            entity.Property(u => u.PasswordHash).IsRequired();
            entity.Property(u => u.Role).HasMaxLength(20).HasDefaultValue("User").IsRequired();
            entity.Property(u => u.CreatedAt).IsRequired();
            entity.HasIndex(u => u.NormalizedUsername).IsUnique();
            entity.HasIndex(u => u.NormalizedEmail).IsUnique();
        });

        modelBuilder.Entity<User>().Property(u => u.Status).HasMaxLength(10).IsRequired();
        modelBuilder.Entity<Comment>(e =>
        {
            e.ToTable("Comments");
            e.Property(c => c.Text).HasMaxLength(2000).IsRequired();
            e.HasIndex(c => new { c.AnimeId, c.CreatedAt });
            e.HasIndex(c => c.UserId);
        });
        modelBuilder.Entity<CommentLike>(e => { e.ToTable("CommentLikes"); e.HasKey(l => new { l.CommentId, l.UserId }); });
        modelBuilder.Entity<AnimeRating>(e => { e.ToTable("AnimeRatings"); e.HasKey(r => new { r.AnimeId, r.UserId }); });
        modelBuilder.Entity<WatchHistoryEntry>(e => { e.ToTable("WatchHistory"); e.HasKey(h => new { h.UserId, h.AnimeId }); });
        modelBuilder.Entity<MangaComment>(e =>
        {
            e.ToTable("MangaComments");
            e.Property(c => c.Text).HasMaxLength(2000).IsRequired();
            e.HasIndex(c => new { c.MangaId, c.CreatedAt });
            e.HasIndex(c => c.UserId);
        });
        modelBuilder.Entity<MangaCommentLike>(e => { e.ToTable("MangaCommentLikes"); e.HasKey(l => new { l.CommentId, l.UserId }); });
        modelBuilder.Entity<MangaRating>(e => { e.ToTable("MangaRatings"); e.HasKey(r => new { r.MangaId, r.UserId }); });
        modelBuilder.Entity<MangaHistoryEntry>(e => { e.ToTable("MangaHistory"); e.HasKey(h => new { h.UserId, h.MangaId }); });
        modelBuilder.Entity<NewsPost>(e =>
        {
            e.ToTable("NewsPosts");
            e.Property(n => n.Category).HasMaxLength(20).IsRequired();
            e.Property(n => n.Title).HasMaxLength(200).IsRequired();
            e.Property(n => n.Subtitle).HasMaxLength(300);
            e.Property(n => n.Content).IsRequired();
            e.Property(n => n.CoverUrl).HasMaxLength(500);
            e.Property(n => n.Status).HasMaxLength(20).IsRequired();
            e.Property(n => n.RejectReason).HasMaxLength(500);
            e.HasIndex(n => new { n.Status, n.Category, n.PublishedAt });
            e.HasIndex(n => n.AuthorId);
        });
        modelBuilder.Entity<NewsComment>(e =>
        {
            e.ToTable("NewsComments");
            e.Property(c => c.Text).HasMaxLength(2000).IsRequired();
            e.HasOne<NewsPost>().WithMany().HasForeignKey(c => c.NewsId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(c => new { c.NewsId, c.CreatedAt });
            e.HasIndex(c => c.UserId);
        });
        modelBuilder.Entity<NewsCommentLike>(e => { e.ToTable("NewsCommentLikes"); e.HasKey(l => new { l.CommentId, l.UserId }); });

        modelBuilder.Entity<Anime>()
            .HasIndex(a => a.AniListId)
            .IsUnique();

        modelBuilder.Entity<Genre>()
            .HasIndex(g => g.Name)
            .IsUnique();

        modelBuilder.Entity<Character>()
            .HasIndex(c => c.AniListId)
            .IsUnique();

        modelBuilder.Entity<Anime>()
            .HasMany(a => a.Genres)
            .WithMany(g => g.Animes)
            .UsingEntity(j => j.ToTable("AnimeGenre"));

        modelBuilder.Entity<Anime>()
            .HasMany(a => a.Characters)
            .WithMany(c => c.Animes)
            .UsingEntity(j => j.ToTable("AnimeCharacter"));
    }
}
