// ===== Program.cs — точка входу бекенду (ASP.NET Core 8) ==============
// Тут налаштовується все для сервера: JWT-авторизація, Swagger, PostgreSQL,
// 4) CORS (дозволені адреси фронтенду),  
// 5) ліміт запитів на вхід, 
// 6) HTTP-клієнти до AniList / MangaDex / Jikan,
// 7) фонові сервіси (імпорт аніме, синхронізація розділів манги),  
// 8) роздача завантажених файлів з папки Media.
// Порядок у файлі: спочатку реєстрація сервісів (builder.Services...), потім конвеєр запитів (app.Use...).
using System.Reflection;
using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using AnimeWiki.Api.Data;
using AnimeWiki.Api.Models;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;

// ===== 1. Створення застосунку і налаштування JWT (секція "Jwt" в appsettings.json) =====
// Секція Jwt: Key (секретний ключ), Issuer / Audience (хто видав токен / для кого), ExpiresMinutes (час життя токена).
var builder = WebApplication.CreateBuilder(args);

var jwt = builder.Configuration.GetSection("Jwt").Get<JwtSettings>() ?? new JwtSettings();
// Захист від слабких налаштувань: без нормального ключа й часу життя токена сервер взагалі не стартує.
if (Encoding.UTF8.GetByteCount(jwt.Key) < 32)
    throw new InvalidOperationException("Налаштуйте Jwt:Key (мінімум 32 байти) через Jwt__Key або Development settings.");
if (string.IsNullOrWhiteSpace(jwt.Issuer) || string.IsNullOrWhiteSpace(jwt.Audience))
    throw new InvalidOperationException("Налаштуйте Jwt:Issuer і Jwt:Audience.");
if (jwt.ExpiresMinutes < 1 || jwt.ExpiresMinutes > 1440)
    throw new InvalidOperationException("Jwt:ExpiresMinutes має бути від 1 до 1440.");

// Налаштування JWT доступні в будь-якому сервісі через DI (використовує JwtTokenService)
builder.Services.AddSingleton(jwt);
// Контролери з папки Controllers — це і є REST API сайту та адмінки
builder.Services.AddControllers();
// ===== 2. Swagger — сторінка /swagger для ручної перевірки API (лише в режимі Development) =====
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "AnimeWiki API",
        Version = "v1",
        Description = "API аніме та авторизації користувачів"
    });

    // Кнопка «Authorize» у Swagger: вставляєте JWT-токен, і запити йдуть із заголовком Authorization
    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Description = "Введіть JWT-токен без слова Bearer (Swagger додасть його сам).",
        Name = "Authorization",
        In = ParameterLocation.Header,
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT"
    });
    // Вимагає токен для захищених методів у Swagger
    options.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });

    // Підтягує XML-коментарі (/// summary) з коду як описи методів у Swagger
    var xmlFilename = $"{Assembly.GetExecutingAssembly().GetName().Name}.xml";
    var xmlPath = Path.Combine(AppContext.BaseDirectory, xmlFilename);
    if (File.Exists(xmlPath))
        options.IncludeXmlComments(xmlPath, includeControllerXmlComments: true);
});

// ===== 3. База даних PostgreSQL  =====
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("DefaultConnection")));

// ===== 4. Автентифікація за JWT  =====
// Хешування паролів (PBKDF2) і видача JWT-токенів
builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddScoped<JwtTokenService>();
// Перевірка токена: підпис, видавець, одержувач і термін дії
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        // Назви клеймів лишаємо як у токені ("sub", "role"), без автоперейменування Microsoft
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
            ValidateIssuer = true,
            ValidIssuer = jwt.Issuer,
            ValidateAudience = true,
            ValidAudience = jwt.Audience,
            ValidateLifetime = true,
            RequireExpirationTime = true,
            RoleClaimType = "role",
            ClockSkew = TimeSpan.FromSeconds(30)
        };
        // Роль береться з бази на кожен запит: видача чи зняття ролі (наприклад, Модератор) діє одразу,
        // без повторного входу, а токен видаленого користувача перестає працювати.
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                if (!int.TryParse(context.Principal?.FindFirst("sub")?.Value, out var userId) ||
                    context.Principal?.Identity is not ClaimsIdentity identity)
                {
                    context.Fail("Некоректний токен.");
                    return;
                }
                var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
                var role = await db.Users.AsNoTracking()
                    .Where(u => u.Id == userId)
                    .Select(u => u.Role)
                    .FirstOrDefaultAsync(context.HttpContext.RequestAborted);
                if (role == null)
                {
                    context.Fail("Користувача не знайдено.");
                    return;
                }
                foreach (var claim in identity.FindAll("role").ToList()) identity.RemoveClaim(claim);
                identity.AddClaim(new Claim("role", role));
            }
        };
    });
// Правила доступу задаються атрибутами [Authorize] / [Authorize(Roles = ...)] у контролерах
builder.Services.AddAuthorization();

// ===== 5. CORS — які сайти можуть звертатися до API ===================
// Адреси беруться з Cors:AllowedOrigins в appsettings (зазвичай localhost:5173 — сайт і localhost:5175 — адмінка).
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
builder.Services.AddCors(options => options.AddPolicy("Frontend", policy =>
    policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod()));

// ===== 6. Ліміт запитів: політика "auth" — не більше 10 спроб за хвилину з однієї IP-адреси =====
// Політика підключається до методів входу й реєстрації атрибутом [EnableRateLimiting("auth")].
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 10,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));
});

// ===== 7. HTTP-клієнти до зовнішніх сервісів (кожен зі своєю адресою, User-Agent і таймаутом) =====
// Типізований клієнт для AniListService
builder.Services.AddHttpClient<AniListService>();
// MangaDex — каталог манги та сторінки розділів
builder.Services.AddHttpClient("mangadex", client =>
{
    client.BaseAddress = new Uri("https://api.mangadex.org/");
    client.DefaultRequestHeaders.UserAgent.ParseAdd("AniComfort/1.0");
    client.Timeout = TimeSpan.FromSeconds(25);
});
// AniList (GraphQL) — метадані аніме й манги
builder.Services.AddHttpClient("anilist", client =>
{
    client.BaseAddress = new Uri("https://graphql.anilist.co");
    client.DefaultRequestHeaders.UserAgent.ParseAdd("AniComfort/1.0");
    client.Timeout = TimeSpan.FromSeconds(30);
});
// Jikan (API MyAnimeList) — додаткові дані
builder.Services.AddHttpClient("jikan", client =>
{
    client.BaseAddress = new Uri("https://api.jikan.moe/v4/");
    client.DefaultRequestHeaders.UserAgent.ParseAdd("AniComfort/1.0");
    client.Timeout = TimeSpan.FromSeconds(15);
});
// ===== 8. Сервіси застосунку ==========================================

// Синхронізація серій аніме
builder.Services.AddScoped<EpisodeSyncService>();

// Робота з MangaDex і метаданими манги
builder.Services.AddScoped<MangaDexService>();
builder.Services.AddScoped<MangaMetaService>();

// Фонова синхронізація розділів манги: Singleton + HostedService = один екземпляр, що працює у фоні
builder.Services.AddSingleton<MangaChapterSyncService>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<MangaChapterSyncService>());

// Імпорт манги з MangaDex (запускається з адмінки)
builder.Services.AddSingleton<MangaImportService>();

// Пошук / імпорт аніме з AniList
builder.Services.AddScoped<AnimeService>();

// Масовий імпорт аніме у фоні (запускається з адмінки; прогрес видно в адмінці)
builder.Services.AddSingleton<AnimeBulkImportService>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<AnimeBulkImportService>());

// ===== Побудова застосунку і конвеєр запитів (порядок викликів Use... важливий) =====
var app = builder.Build();

// При старті створює / оновлює таблиці в базі (DatabaseInitializer) і додає початкові дані
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await DatabaseInitializer.InitializeAsync(db);
}

// Swager
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI(options =>
    {
        options.SwaggerEndpoint("/swagger/v1/swagger.json", "AnimeWiki API v1");
        options.RoutePrefix = "swagger";
    });
}

// Перенаправлення http → https (у профілі http не діє)
app.UseHttpsRedirection();

// Відео серій, завантажені через адмінку (Media/videos), віддаються як /media/videos/…
// StaticFiles підтримує Range-запити, тому перемотування у плеєрі працює.
var mediaRoot = Path.Combine(app.Environment.ContentRootPath, "Media");
Directory.CreateDirectory(Path.Combine(mediaRoot, "videos"));
Directory.CreateDirectory(Path.Combine(mediaRoot, "news")); // обкладинки новин і статей: /media/news/…
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(mediaRoot),
    RequestPath = "/media"
});

// Далі по порядку: маршрутизація -> CORS -> ліміт запитів -> автентифікація  -> авторизація  -> контролери
app.UseRouting();
app.UseCors("Frontend");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.Run();
