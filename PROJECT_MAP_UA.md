# Карта проєкту AniComfort (AniTube-клон): де що лежить

Короткий путівник, щоб швидко знаходити потрібний файл. У коді тепер є українські коментарі:
на початку кожного файлу — банер `// ===== … =====` з описом, далі — коментарі до функцій, станів і блоків розмітки.
Швидкий пошук у VS Code: `Ctrl+Shift+F` → шукайте за словом із банера (наприклад «коментарі», «плеєр», «імпорт»).

## Як усе запускається

| Що | Де | Команда | Адреса |
|---|---|---|---|
| База PostgreSQL 16 | `docker-compose.yml` | `docker compose up -d` | `localhost:5433` |
| Бекенд (ASP.NET Core 8) | корінь проєкту | `dotnet run --launch-profile http` | http://localhost:5080 (Swagger: `/swagger`) |
| Сайт (React + Vite) | `ani-front/` | `npm install` → `npm run dev` | http://localhost:5173 |
| Адмінка (React + Vite) | `admin/` | `npm ci` → `npm run dev` | http://localhost:5175 |

Після зміни C#-файлів бекенд треба зупинити (`Ctrl+C`) і запустити знову. Зміни у `ani-front` та `admin` Vite підхоплює сам.
Докладніше про перший запуск і видачу ролі Admin — у `START_HERE_UA.md`.

## Схема роботи

```
Браузер (ani-front :5173) ─┐
                           ├─►  ASP.NET Core API :5080  ─►  PostgreSQL :5433
Адмінка (admin :5175) ─────┘          │
                                      ├─► AniList (GraphQL): каталог аніме та манги
                                      ├─► Jikan / MyAnimeList: серії
                                      └─► MangaDex: розділи манги
```

Сайт і адмінка ходять в один і той самий API. Роль користувача (User / Moderator / Admin) сервер щоразу читає з бази,
тому зміна ролі діє одразу після нового входу.

## Бекенд (корінь проєкту)

| Файл / папка | Для чого |
|---|---|
| `Program.cs` | Точка входу: підключення БД, JWT, CORS, обмеження запитів, фонові сервіси, Swagger |
| `appsettings.json`, `appsettings.Development.json` | Налаштування: рядок підключення до БД, JWT, дозволені адреси фронтенду (CORS) |
| `Properties/launchSettings.json` | Профіль запуску `http` (порт 5080) |
| `AnimeWiki.Api.csproj`, `AnimeWiki.sln` | Файли проєкту .NET |
| `Models/` | Таблиці бази (класи Entity Framework): `Anime`, `Genre`, `Character`, `AnimeEpisode`, `Manga`, `News`, `Social` (коментарі, лайки, оцінки, історія), `MangaSocial`, `User`, `Roles` |
| `Data/AppDbContext.cs` | Опис зв'язків між таблицями |
| `Data/DatabaseInitializer.cs` | Створює базу та при кожному запуску безпечно оновлює схему (`IF NOT EXISTS`), тому ручні міграції не потрібні |
| `DTOs/` | Форми запитів і відповідей API (що приходить з фронтенду і що йому віддається) |
| `Controllers/` | Адреси API (див. нижче) |
| `Services/` | Уся «важка» логіка (див. нижче) |
| `Media/` | Файли, завантажені через сайт: відео серій (`videos/`) і обкладинки новин (`news/`); віддаються за адресою `/media/...` |
| `Database/` | Допоміжні SQL-скрипти для ручного запуску; `manga.json` — початковий каталог манги (100 тайтлів), який бекенд сам завантажує при першому запуску. Таблиці бекенд створює сам |
| `Tests/*.http` | Готові запити для перевірки API (VS Code REST Client) |
| `Import-PopularAnime.ps1` | Скрипт PowerShell: імпорт популярних аніме через API |
| `Examples/frontend/authApi.js` | Приклад клієнта авторизації |

### Controllers: які адреси за що відповідають

| Файл | Адреса | Призначення |
|---|---|---|
| `AuthController` | `/api/auth` | Реєстрація, вхід, «хто я» (`/me`) |
| `AnimeController` | `/api/anime` | Публічний каталог аніме (список з фільтрами, сторінка аніме, лічильник переглядів) |
| `EpisodesController` | `/api/admin/anime/{id}/episodes` | Серії аніме та їхні джерела відео (лише Admin) |
| `SocialController` | `/api/anime/{id}/comments`, `/api/anime/{id}/rating`, `/api/comments/...` | Коментарі, лайки й оцінки аніме |
| `MangaController` | `/api/manga` | Каталог манги, жанри, сторінка манги, розділи й сторінки читалки |
| `MangaSocialController` | `/api/manga/{id}/comments`, `/api/manga/...` | Коментарі, лайки й оцінки манги |
| `NewsController` | `/api/news` | Новини сайту, новини аніме та статті; створення, редагування, коментарі |
| `MeController` | `/api/me`, `/api/users` | Мій профіль і статус, мої коментарі, історія переглядів (аніме й манга); публічні профілі та аватари користувачів |
| `StaffController` | `/api/staff` | Робота модераторів (черга матеріалів, коментарі), ролі Admin і Moderator |
| `AdminController` | `/api/admin` | Адмінка: аніме, жанри, користувачі й ролі (лише Admin) |
| `MangaAdminController` | `/api/admin/manga` | Керування мангою й розділами (лише Admin) |
| `EpisodeToolsController` | `/api/admin/episodes` | Масові дії над серіями всього каталогу (лише Admin) |
| `MediaController` | `/api/admin/media` | Завантаження відеофайлів серій (лише Admin) |
| `ImportController` | `/api/import` | Імпорт одного аніме з AniList (лише Admin) |

### Services: що де робиться

| Файл | Призначення |
|---|---|
| `AniListService` | Запити до AniList (GraphQL) |
| `AnimeService` | Імпорт і оновлення аніме у нашій базі |
| `AnimeBulkImportService` | Масовий імпорт «топ-N аніме» у фоні з прогресом |
| `MangaImportService`, `MangaMetaService` | Імпорт манги з AniList і додаткові дані (рік, країна, рейтинг, 18+) |
| `MangaDexService`, `MangaChapterSyncService` | Розділи манги з MangaDex, фоновий пошук розділів |
| `EpisodeCatalog`, `EpisodeSyncService` | Створення й синхронізація серій (AniList, Jikan) |
| `JwtSettings`, `JwtTokenService` | Видача JWT-токенів |
| `CommentDtoFactory`, `MangaCommentDtoFactory`, `NewsMapper` | Збирання DTO коментарів і новин для відповіді |

## Сайт: `ani-front/`

| Файл / папка | Для чого |
|---|---|
| `index.html`, `vite.config.js`, `eslint.config.js`, `package.json` | Службові файли Vite / ESLint / npm |
| `public/` | Картинки без обробки: логотип, банер, фони вікон входу, іконки |
| `src/main.jsx` | Точка входу: підключає стилі й обгортки (мова, авторизація, вікно входу) |
| `src/App.jsx` | Каркас сайту і **таблиця маршрутів** (адреса → сторінка) |
| `src/api.js` | **Усі запити до бекенду** в одному місці; адреса API — змінна `VITE_API_URL` (за замовчуванням `http://localhost:5080`) |
| `src/AuthContext.jsx` | Хто увійшов (токен, профіль, вихід) |
| `src/AuthModalContext.jsx` | Вікно входу / реєстрації / коду підтвердження |
| `src/bookmarks.js`, `status.js`, `calendar.js`, `news.js` | Дрібна спільна логіка: закладки (зберігаються в браузері, `localStorage`), статуси користувача, місяці й роки, довідники новин |
| `src/cities.js`, `regions.js` | Довідники міст і областей України для профілю |
| `src/aboutText.js`, `privacyText.js` | Тексти сторінок «Про сайт» і «Політика конфіденційності» |
| `src/i18n/` | Переклад інтерфейсу UA ⇄ EN: `LangContext.jsx` (поточна мова), `translator.js` (перекладає готовий DOM), `en.js` (англійський словник) |
| `src/components/` | Багаторазові блоки (див. нижче) |
| `src/pages/` | Сторінки (див. нижче) |
| `src/index.css`, `src/styles/*.css` | Стилі (див. нижче) |

### Сторінки (`src/pages/`) за адресами

| Адреса | Файл | Що це |
|---|---|---|
| `/` | `Home.jsx` | Головна: стрічка аніме, банер, популярні аніме, права колонка |
| `/anime` | `Catalog.jsx` | Каталог аніме з фільтрами |
| `/anime/:id` | `AnimeDetails.jsx` | Сторінка аніме: плеєр, оцінка, закладки, коментарі |
| `/search` | `Search.jsx` | Результати пошуку (аніме та манга) |
| `/manga` | `Manga.jsx` | Каталог манги |
| `/manga/:id` | `MangaDetails.jsx` | Сторінка манги та розділи |
| `/manga/:id/chapter/:chapterId` | `MangaReader.jsx` | Читалка розділу |
| `/articles`, `/articles/:id` | `Articles.jsx`, `ArticleView.jsx` | Список і сторінка новини чи статті |
| `/articles/new`, `/articles/:id/edit` | `ArticleEdit.jsx` | Форма новини чи статті |
| `/articles/mine` | `MyArticles.jsx` | Мої матеріали та їхній статус |
| `/profile`, `/profile/edit` | `Profile.jsx`, `ProfileEdit.jsx` | Мій профіль і його редагування |
| `/user/:id` | `UserProfile.jsx` | Профіль іншого користувача |
| `/comments`, `/history`, `/bookmarks` | `MyComments.jsx`, `History.jsx`, `Bookmarks.jsx` | Мої коментарі, історія, закладки |
| `/about`, `/privacy` | `About.jsx`, `Privacy.jsx` | Про сайт, політика конфіденційності |
| `/login`, `/register`, `/confirm` | `Login.jsx`, `Register.jsx`, `Confirm.jsx` | Відкривають вікно входу, реєстрації чи коду підтвердження |
| (запасна) | `Stub.jsx` | Заглушка «сторінка з'явиться пізніше» |

### Компоненти (`src/components/`)

| Файл | Що це |
|---|---|
| `Header.jsx`, `Footer.jsx`, `Sidebar.jsx` | Шапка (пошук, меню користувача), підвал, права колонка головної |
| `AnimeCard.jsx`, `MangaCard.jsx` | Картки аніме й манги |
| `Player.jsx` | Відеоплеєр: вкладки джерел, власний програвач, список серій |
| `MangaViewer.jsx` | Вбудована читалка на сторінці манги |
| `Comments.jsx` | Коментарі (аніме, манга, новини): відповіді, лайки, сортування, сторінки |
| `AuthModal.jsx` | Вікно входу, реєстрації та коду |
| `Avatar.jsx`, `Stars.jsx`, `Pager.jsx`, `LangSwitch.jsx`, `RegionPicker.jsx` | Аватар, зірки, пагінація, перемикач мови, вибір області |
| `NewsIcons.jsx`, `NewsText.jsx` | Іконки та показ тексту новин |

### Стилі

| Файл | Що в ньому |
|---|---|
| `src/index.css` | Кольорові змінні, база, кнопки, поля, картки, шапка, головна, підвал (**змінити тему — тут, у `:root`**) |
| `styles/extra.css` | Логотип, підказки пошуку, перемикач мови, календар, вибір області |
| `styles/responsive.css` | Адаптивність під телефони й планшети (підключається останнім) |
| `styles/card.css`, `media.css` | Картка аніме та обкладинки |
| `styles/home.css`, `details.css` | Головна; сторінка аніме / манги |
| `styles/player.css`, `manga.css` | Плеєр; сторінка манги й читалка |
| `styles/comments.css`, `profile.css`, `news.css`, `auth.css`, `footer.css` | Коментарі та закладки; профіль; новини й статті; вікно входу; підвал |

## Адмінка: `admin/`

| Файл | Для чого |
|---|---|
| `vite.config.js` | Порт 5175 і проксі `/api` та `/media` на бекенд |
| `src/main.jsx` | Точка входу |
| `src/App.jsx` | Вхід адміністратора, меню, огляд, каталог аніме, жанри, користувачі й ролі, імпорт |
| `src/EpisodeManager.jsx` | Серії й джерела відео одного аніме (масове додавання, синхронізація) |
| `src/MangaAdmin.jsx` | Манга: форма, розділи, пошук розділів на MangaDex |
| `src/NewsAdmin.jsx` | Новини, статті (перевірка, публікація, відхилення) та стрічка коментарів |
| `src/api.js` | Запити до API (адреса — змінна `VITE_API_BASE`, у dev йде через проксі) |
| `src/i18n.jsx`, `translator.js` | Переклад інтерфейсу адмінки UA ⇄ EN |
| `src/styles.css` | Усі стилі адмінки |

## Типові завдання: куди дивитися

- **Додати нову сторінку на сайті** → створити файл у `src/pages/`, додати маршрут у `src/App.jsx`, запит — у `src/api.js`.
- **Змінити колір чи шрифт** → змінні `:root` у `src/index.css` (сайт) і на початку `admin/src/styles.css` (адмінка).
- **Новий запит до бекенду** → метод у відповідному `Controllers/…Controller.cs`, форма даних у `DTOs/`, виклик у `ani-front/src/api.js`.
- **Нове поле в таблиці** → клас у `Models/`, рядок `ALTER TABLE … ADD COLUMN IF NOT EXISTS` у `Data/DatabaseInitializer.cs`, потім DTO.
- **Переклад інтерфейсу** → українські фрази пишуться прямо в JSX; англійські відповідники додаються у `src/i18n/en.js` (сайт) і в `admin/src/i18n.jsx` (адмінка).
- **Чому не видно змін у бекенді** → перезапустіть `dotnet run`; фронтенд оновлюється сам.
- **Права доступу** → ролі в `Models/Roles.cs`; захист адрес — атрибути `[Authorize(...)]` на контролерах.

## Правило для коментарів у коді

- Рядок `// ===== … =====` у C# і JS — банер: опис файлу або розділу.
- У C# `/// <summary>` показується підказкою при наведенні в VS Code; у JSX коментарі виглядають як `{/* … */}`, у CSS — `/* … */`.
- Коментарі не впливають на роботу сайту: код під ними не змінювався.
