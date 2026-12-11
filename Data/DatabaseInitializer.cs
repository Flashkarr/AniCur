using Microsoft.EntityFrameworkCore;

namespace AnimeWiki.Api.Data;

public static class DatabaseInitializer
{
    public static async Task InitializeAsync(AppDbContext db)
    {
        // EnsureCreated не оновлює схему вже наявної БД, тому додаємо Users окремо.
        await db.Database.EnsureCreatedAsync();

        using var schema = new StreamReader(typeof(DatabaseInitializer).Assembly.GetManifestResourceStream("episodes.sql")!);
        await db.Database.ExecuteSqlRawAsync(await schema.ReadToEndAsync());
        // Секунда, з якої починаються титри серії (з неї плеєр пропонує «наступну серію»)
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE \"AnimeEpisodes\" ADD COLUMN IF NOT EXISTS \"OutroStart\" integer;");

        // Манга: таблиця і початковий каталог із Database/manga.json (100 тайтлів з AniList).
        // Працює і для нової, і для наявної БД; повторний запуск лише оновлює популярність.
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "Manga" (
                "Id" integer PRIMARY KEY, "Title" text NOT NULL, "Romaji" text NOT NULL,
                "Native" text, "Cover" text, "Genres" text[] NOT NULL,
                "Chapters" integer, "Volumes" integer, "Url" text NOT NULL,
                "Popularity" integer NOT NULL DEFAULT 0
            );
            ALTER TABLE "Manga" ADD COLUMN IF NOT EXISTS "Popularity" integer NOT NULL DEFAULT 0;
            ALTER TABLE "Manga" ADD COLUMN IF NOT EXISTS "Year" integer;
            ALTER TABLE "Manga" ADD COLUMN IF NOT EXISTS "Country" text;
            ALTER TABLE "Manga" ADD COLUMN IF NOT EXISTS "Rating" double precision;
            ALTER TABLE "Manga" ADD COLUMN IF NOT EXISTS "AgeRating" text;
            ALTER TABLE "Manga" ADD COLUMN IF NOT EXISTS "Views" integer NOT NULL DEFAULT 0;
            ALTER TABLE "Manga" ALTER COLUMN "Views" SET DEFAULT 0;
            ALTER TABLE "Manga" ADD COLUMN IF NOT EXISTS "ChaptersCheckedAt" timestamp with time zone;
            """);
        // Початковий каталог манги (100 тайтлів) додається лише один раз: якщо адмін видалить мангу, після перезапуску вона не повертається.
        await db.Database.ExecuteSqlRawAsync("""CREATE TABLE IF NOT EXISTS "AppSettings" ("Key" text PRIMARY KEY, "Value" text NOT NULL);""");
        var seeded = await db.Database.SqlQuery<int>($"""SELECT COUNT(*)::int AS "Value" FROM "AppSettings" WHERE "Key" = 'MangaSeeded'""").FirstAsync();
        if (seeded == 0)
        {
            if (!await db.Manga.AnyAsync())
            {
                using var mangaSeed = new StreamReader(typeof(DatabaseInitializer).Assembly.GetManifestResourceStream("manga.json")!);
                var catalog = await mangaSeed.ReadToEndAsync();
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO "Manga" ("Id","Title","Romaji","Native","Cover","Genres","Chapters","Volumes","Url","Popularity")
                    SELECT id,title,romaji,native,cover,genres,chapters,volumes,url,popularity
                    FROM jsonb_to_recordset(CAST({catalog} AS jsonb))
                      AS m(id int,title text,romaji text,native text,cover text,genres text[],chapters int,volumes int,url text,popularity int)
                    ON CONFLICT ("Id") DO UPDATE SET "Popularity" = EXCLUDED."Popularity"
                    """);
            }
            await db.Database.ExecuteSqlRawAsync("""INSERT INTO "AppSettings" ("Key","Value") VALUES ('MangaSeeded','1') ON CONFLICT DO NOTHING""");
        }

        // демо з'являється лише там, де адмін сам обрав його в серії.
        var demoCleared = await db.Database.SqlQuery<int>($"""SELECT COUNT(*)::int AS "Value" FROM "AppSettings" WHERE "Key" = 'DemoCleared'""").FirstAsync();
        if (demoCleared == 0)
        {
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM "EpisodeSources" WHERE "Url" = '/media/videos/demo.mp4'""");
            await db.Database.ExecuteSqlRawAsync("""INSERT INTO "AppSettings" ("Key","Value") VALUES ('DemoCleared','1') ON CONFLICT DO NOTHING""");
        }

        var linksCleared = await db.Database.SqlQuery<int>($"""SELECT COUNT(*)::int AS "Value" FROM "AppSettings" WHERE "Key" = 'ExternalLinksRemoved'""").FirstAsync();
        if (linksCleared == 0)
        {
            await db.Database.ExecuteSqlRawAsync("""
                UPDATE "AnimeEpisodes" SET "Revision" = gen_random_uuid()
                WHERE "Id" IN (SELECT "AnimeEpisodeId" FROM "EpisodeSources" WHERE "Type" = 'external')
                """);
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM "EpisodeSources" WHERE "Type" = 'external'""");
            await db.Database.ExecuteSqlRawAsync("""INSERT INTO "AppSettings" ("Key","Value") VALUES ('ExternalLinksRemoved','1') ON CONFLICT DO NOTHING""");
        }

        // Вік за жанром, доки точне значення не прийшло з AniList
        await db.Database.ExecuteSqlRawAsync("""
            UPDATE "Manga" SET "AgeRating" = CASE WHEN 'Hentai' = ANY("Genres") THEN '18+' ELSE 'Не 18+' END WHERE "AgeRating" IS NULL
            """);

        // Розділи манги та жанри, які є в манзі, але ще не додані до таблиці Genres
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "MangaChapters" (
                "Id" integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                "MangaId" integer NOT NULL REFERENCES "Manga"("Id") ON DELETE CASCADE,
                "Number" numeric NULL,
                "Title" text NOT NULL DEFAULT '',
                "Language" text NOT NULL DEFAULT '',
                "Source" text NOT NULL DEFAULT 'upload',
                "ExternalId" text NULL,
                "Pages" text[] NOT NULL DEFAULT ARRAY[]::text[],
                "PageCount" integer NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS "IX_MangaChapters_MangaId_Number" ON "MangaChapters" ("MangaId", "Number");
            INSERT INTO "Genres" ("Name")
            SELECT DISTINCT g FROM "Manga", unnest("Genres") AS g
            WHERE NOT EXISTS (SELECT 1 FROM "Genres" x WHERE lower(x."Name") = lower(g));
            """);

        // Older versions of create_database.sql used singular join-column names.
        await db.Database.ExecuteSqlRawAsync("""
            DO $$
            DECLARE col record;
            BEGIN
                FOR col IN SELECT * FROM (VALUES
                    ('AnimeGenre', 'AnimeId', 'AnimesId'),
                    ('AnimeGenre', 'GenreId', 'GenresId'),
                    ('AnimeCharacter', 'AnimeId', 'AnimesId'),
                    ('AnimeCharacter', 'CharacterId', 'CharactersId')
                ) AS columns_to_rename(tbl, old_name, new_name)
                LOOP
                    IF EXISTS (SELECT 1 FROM information_schema.columns
                               WHERE table_schema = current_schema() AND table_name = col.tbl
                                 AND column_name = col.old_name) THEN
                        EXECUTE format('ALTER TABLE %I RENAME COLUMN %I TO %I',
                                       col.tbl, col.old_name, col.new_name);
                    END IF;
                END LOOP;
            END $$;
            """);

        // Додати посилання на постери в уже наявну базу, не видаляючи аніме
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "CoverImageUrl" text;
            """);

        // Додаткові поля картки аніме (рік, країна, режисер тощо).
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "Year" integer;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "Country" text;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "Director" text;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "Month" integer;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "Views" integer NOT NULL DEFAULT 0;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "Duration" integer;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "AgeRating" text;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "Translation" text;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "VoiceActors" text;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "TrailerId" text;
            ALTER TABLE "Anime" ADD COLUMN IF NOT EXISTS "BannerUrl" text;
            """);

        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "Users" (
                "Id" integer GENERATED BY DEFAULT AS IDENTITY,
                "Username" character varying(50) NOT NULL,
                "NormalizedUsername" character varying(50) NOT NULL,
                "Email" character varying(256) NOT NULL,
                "NormalizedEmail" character varying(256) NOT NULL,
                "PasswordHash" text NOT NULL,
                "Role" character varying(20) NOT NULL DEFAULT 'User',
                "CreatedAt" timestamp with time zone NOT NULL,
                CONSTRAINT "PK_Users" PRIMARY KEY ("Id")
            );
            """);

        // Існуючим користувачам додається роль User без втрати їхніх даних.
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "Role"
            character varying(20) NOT NULL DEFAULT 'User';
            """);

        // Профіль, коментарі, лайки, оцінки та історія переглядів.
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "City" text;
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "About" text;
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "AvatarData" text;
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "AvatarVersion" integer NOT NULL DEFAULT 0;
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "Status" character varying(10) NOT NULL DEFAULT 'online';
            ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "LastSeenAt" timestamp with time zone;

            CREATE TABLE IF NOT EXISTS "Comments" (
                "Id" integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                "AnimeId" integer NOT NULL,
                "UserId" integer NOT NULL,
                "ParentId" integer NULL,
                "Text" character varying(2000) NOT NULL,
                "CreatedAt" timestamp with time zone NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_Comments_AnimeId_CreatedAt" ON "Comments" ("AnimeId", "CreatedAt");
            CREATE INDEX IF NOT EXISTS "IX_Comments_UserId" ON "Comments" ("UserId");

            CREATE TABLE IF NOT EXISTS "CommentLikes" (
                "CommentId" integer NOT NULL,
                "UserId" integer NOT NULL,
                PRIMARY KEY ("CommentId", "UserId")
            );

            CREATE TABLE IF NOT EXISTS "AnimeRatings" (
                "AnimeId" integer NOT NULL,
                "UserId" integer NOT NULL,
                "Value" integer NOT NULL,
                PRIMARY KEY ("AnimeId", "UserId")
            );

            CREATE TABLE IF NOT EXISTS "WatchHistory" (
                "UserId" integer NOT NULL,
                "AnimeId" integer NOT NULL,
                "Episode" integer NULL,
                "ViewedAt" timestamp with time zone NOT NULL,
                PRIMARY KEY ("UserId", "AnimeId")
            );
            """);

        // Коментарі, лайки та оцінки манги: окремі таблиці, щоб id манги не змішувалися з id аніме.
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "MangaComments" (
                "Id" integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                "MangaId" integer NOT NULL,
                "UserId" integer NOT NULL,
                "ParentId" integer NULL,
                "Text" character varying(2000) NOT NULL,
                "CreatedAt" timestamp with time zone NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_MangaComments_MangaId_CreatedAt" ON "MangaComments" ("MangaId", "CreatedAt");
            CREATE INDEX IF NOT EXISTS "IX_MangaComments_UserId" ON "MangaComments" ("UserId");

            CREATE TABLE IF NOT EXISTS "MangaCommentLikes" (
                "CommentId" integer NOT NULL,
                "UserId" integer NOT NULL,
                PRIMARY KEY ("CommentId", "UserId")
            );

            CREATE TABLE IF NOT EXISTS "MangaRatings" (
                "MangaId" integer NOT NULL,
                "UserId" integer NOT NULL,
                "Value" integer NOT NULL,
                PRIMARY KEY ("MangaId", "UserId")
            );

            CREATE TABLE IF NOT EXISTS "MangaHistory" (
                "UserId" integer NOT NULL,
                "MangaId" integer NOT NULL,
                "Chapter" numeric NULL,
                "ViewedAt" timestamp with time zone NOT NULL,
                PRIMARY KEY ("UserId", "MangaId")
            );
            """);

        // Новини та статті (з перевіркою модератором), їхні коментарі та лайки коментарів.
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "NewsPosts" (
                "Id" integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                "Category" character varying(20) NOT NULL,
                "Title" character varying(200) NOT NULL,
                "Subtitle" character varying(300) NULL,
                "Content" text NOT NULL,
                "CoverUrl" character varying(500) NULL,
                "AuthorId" integer NOT NULL,
                "Status" character varying(20) NOT NULL,
                "RejectReason" character varying(500) NULL,
                "CreatedAt" timestamp with time zone NOT NULL,
                "PublishedAt" timestamp with time zone NULL,
                "ReviewedById" integer NULL,
                "Views" integer NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS "IX_NewsPosts_Status_Category_PublishedAt" ON "NewsPosts" ("Status", "Category", "PublishedAt");
            CREATE INDEX IF NOT EXISTS "IX_NewsPosts_AuthorId" ON "NewsPosts" ("AuthorId");

            CREATE TABLE IF NOT EXISTS "NewsComments" (
                "Id" integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                "NewsId" integer NOT NULL REFERENCES "NewsPosts"("Id") ON DELETE CASCADE,
                "UserId" integer NOT NULL,
                "ParentId" integer NULL,
                "Text" character varying(2000) NOT NULL,
                "CreatedAt" timestamp with time zone NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_NewsComments_NewsId_CreatedAt" ON "NewsComments" ("NewsId", "CreatedAt");
            CREATE INDEX IF NOT EXISTS "IX_NewsComments_UserId" ON "NewsComments" ("UserId");

            CREATE TABLE IF NOT EXISTS "NewsCommentLikes" (
                "CommentId" integer NOT NULL,
                "UserId" integer NOT NULL,
                PRIMARY KEY ("CommentId", "UserId")
            );
            """);

        // Сортування «Нещодавні / Старі / Популярні», працюють лише тоді, якщо є хоча б 3 опубліковані новини, і вони опубліковані майже водночас (протягом 2 днів).
        var datesSpread = await db.Database.SqlQuery<int>($"""SELECT COUNT(*)::int AS "Value" FROM "AppSettings" WHERE "Key" = 'NewsDatesSpread'""").FirstAsync();
        if (datesSpread == 0)
        {
            await db.Database.ExecuteSqlRawAsync("""
                WITH pub AS (
                    SELECT "Id", "PublishedAt", ROW_NUMBER() OVER (ORDER BY "Id") AS rn
                    FROM "NewsPosts"
                    WHERE "Status" = 'published' AND "PublishedAt" IS NOT NULL
                ), flat AS (
                    SELECT COUNT(*) AS n, MAX("PublishedAt") - MIN("PublishedAt") AS span FROM pub
                )
                UPDATE "NewsPosts" AS p
                SET "PublishedAt" = pub."PublishedAt" + (ARRAY[-26, -3, 2, -12, -1, 5, -19, -7])[((pub.rn - 1) % 8)::int + 1] * INTERVAL '1 day'
                FROM pub, flat
                WHERE p."Id" = pub."Id" AND flat.n >= 3 AND flat.span < INTERVAL '2 days'
                """);
            await db.Database.ExecuteSqlRawAsync("""INSERT INTO "AppSettings" ("Key","Value") VALUES ('NewsDatesSpread','1') ON CONFLICT DO NOTHING""");
        }

        await db.Database.ExecuteSqlRawAsync("""
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_Users_NormalizedEmail"
            ON "Users" ("NormalizedEmail");
            """);

        await db.Database.ExecuteSqlRawAsync("""
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_Users_NormalizedUsername"
            ON "Users" ("NormalizedUsername");
            """);
    }
}
