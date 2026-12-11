# AniCur — API та адмінка

AniCur зберігає каталог аніме в PostgreSQL. У цьому репозиторії є API на ASP.NET Core 8 і готова React-адмінка в `admin/`. Для користувацького сайту підключіть каталог, сторінку аніме та вибір серії до публічного API нижче.

**Що змінилося для фронтенду.** Раніше картка аніме містила лише загальну кількість серій. Тепер кожне аніме може мати окремі записи серій і кілька джерел на серію. Адміністратор імпортує їх з AniList або додає вручну. Фронтенд отримує готові дані одним запитом до AniCur.

## Локальний запуск

Потрібні .NET 8 SDK, Docker із запущеним рушієм і Node.js 20.19+ або 22.12+. З кореня репозиторію, де лежить `AnimeWiki.Api.csproj`, виконайте у першому терміналі:

```sh
docker compose up -d
dotnet restore AnimeWiki.Api.csproj
dotnet run --launch-profile http
```

У другому терміналі з кореня запустіть адмінку:

```sh
cd admin
npm ci
npm run dev
```

| Компонент | Локальна адреса | Як підключитися |
|---|---|---|
| API | `http://localhost:5080` | Базова адреса запитів користувацького сайту |
| Swagger | `http://localhost:5080/swagger` | Інтерактивні запити у Development. Для приватних маршрутів введіть JWT через **Authorize** |
| Адмінка | `http://localhost:5175` | Vite проксіює `/api` на порт 5080. Для окремого API задайте `VITE_API_BASE` |
| PostgreSQL 16 | `127.0.0.1:5433` | Для DBeaver: база `anime_wiki`, локальні логін і пароль `postgres` / `postgres` |

Перший запуск API готує схему, зокрема додає таблиці серій до наявної БД. У Development каталог із 0–1 записом запускає фоновий імпорт топ-100. Підготовлений SQL-каталог містить 100 тайтлів, жанри та персонажів. Серії можна підтягнути з адмінки. [Інструкція запуску та завантаження каталогу](START_HERE_UA.md)

## Як підключити сторінки сайту

| Елемент інтерфейсу | Запит | Що використовувати з відповіді |
|---|---|---|
| Каталог і пошук | `GET /api/anime?search=Naruto&page=1&pageSize=20` | `items[]` для карток, `currentPage`, `totalPages`, `totalCount` для пагінації. Додатковий параметр `genre` приймає назву жанру |
| Картка тайтлу | `GET /api/anime/{id}` | `title`, `originalTitle`, `description`, `coverImageUrl`, `episodes`, `rating`, `genres[]`, `characters[]` |
| Перемикач серій і плеєр | `GET /api/anime/{id}/episodes` | Масив серій. Кожна містить власний масив `sources[]` |
| Реєстрація | `POST /api/auth/register` | JSON із `username`, `email`, `password`. Успіх — HTTP 201 |
| Вхід | `POST /api/auth/login` | JSON із `emailOrUsername` та `password`. Успіх — HTTP 200 |
| Профіль | `GET /api/auth/me` | Потребує JWT. Повертає `id`, `username`, `email`, `role`, `createdAt` |

**Звідки брати ID.** Для картки й списку серій підставляйте локальний `items[i].id` з каталогу AniCur. Зовнішній `aniListId` використовується для імпорту. Каталог, картка і список серій відкриті без входу.

Приклад для окремого фронтенду на локальному порту 5173. Функція повертає дані для сторінки після кліку на картку:

```js
const api = 'http://localhost:5080';

async function getJson(path) {
  const response = await fetch(api + path);
  if (!response.ok) throw new Error(`HTTP ${response.status} для ${path}`);
  return response.json();
}

async function openAnime(id) {
  const [anime, episodes] = await Promise.all([
    getJson(`/api/anime/${id}`),
    getJson(`/api/anime/${id}/episodes`),
  ]);
  return { anime, episodes };
}
```

Якщо фронтенд працює на іншому origin, додайте його точну адресу до `Cors:AllowedOrigins` і перезапустіть API. Для Vite з власним проксі `/api` можна використовувати відносні URL.

## Серії та вибір плеєра

Приклад форми відповіді. ID і адреса відео умовні:

```json
[
  {
    "id": 42,
    "number": 1,
    "title": "Серія 1",
    "thumbnail": null,
    "revision": "4e3a270f-de67-4405-b22e-38cb76c30dd8",
    "sources": [
      { "id": 81, "label": "Плеєр 1", "type": "video", "url": "https://media.example.org/episode-1.mp4", "imported": false }
    ]
  }
]
```

| `source.type` | Як відобразити `source.url` |
|---|---|
| `video` | `<video controls src={source.url} />` для прямого HTTPS-посилання на MP4 або WebM |
| `embed` | `<iframe title={source.label} src={source.url} allowFullScreen />` для офіційного embed URL. Дозволені домени задає бекенд у `Playback:EmbedHosts` |
| `external` | Посилання з назвою провайдера. Саме цей тип отримують сторінки перегляду, імпортовані з AniList |

При перемиканні серії вибирайте джерело з **нової** серії. `anime.episodes` — довідкова кількість серій тайтлу. Кнопки будуйте з відповіді `/episodes`: під час перевірки Naruto мав 220 серій у картці й 26 записів від AniList. Якщо `number` дорівнює `null`, покажіть назву. Для порожнього масиву серій або джерел покажіть «Відео поки недоступне». Для невідомого ID аніме API повертає 404.

## Авторизація та адмінка

Реєстрація і вхід повертають `{ token, tokenType, expiresAt, user }`. До приватних запитів додавайте заголовок `Authorization: Bearer <token>`. Новий обліковий запис має роль `User`. Для першого адміністратора зареєструйте обліковий запис, змініть його роль у PostgreSQL за інструкцією й увійдіть повторно для отримання нового токена. Відповідь 401 означає, що потрібен дійсний токен, 403 — що бракує ролі. [Надання ролі Admin](START_HERE_UA.md) · [Приклади авторизації для фронтенду](Examples/frontend/authApi.js)

**Додати відео через інтерфейс:** відкрийте **Каталог аніме → кнопка з кіноплівкою → Серії та джерела**. Натисніть **Синхронізувати з AniList** або **Додати серію**. Для власного джерела вкажіть назву кнопки, тип і HTTPS-адресу. Після збереження серія доступна через публічний API. Повторна синхронізація зберігає ручні виправлення та власні джерела. Для першого заповнення серій наявних популярних тайтлів використайте **Топ-100/500**.

| Дія адміністратора | Маршрут |
|---|---|
| Огляд, список користувачів | `GET /api/admin/overview`, `GET /api/admin/users` |
| Каталог і жанри | `GET` або `POST` до `/api/admin/anime` чи `/api/admin/genres`; `PUT` або `DELETE` до відповідного маршруту з `/{id}` |
| Імпорт одного тайтлу | `POST /api/admin/anime/import/{aniListId}` |
| Масовий імпорт | `POST /api/admin/anime/import/popular` із JSON `{"count":100}`; прогрес — `GET` на `/status`, скасування — `POST` на `/cancel` відносно цього маршруту |
| Синхронізація серій одного тайтлу | `POST /api/admin/anime/{animeId}/episodes/sync` |
| Створення серії | `POST /api/admin/anime/{animeId}/episodes` |
| Редагування серії | `PUT /api/admin/anime/{animeId}/episodes/{episodeId}` |
| Видалення серії | `DELETE /api/admin/anime/{animeId}/episodes/{episodeId}?revision={revision}` |

Для створення й редагування передавайте `title`, `number`, `thumbnail` і масив **усіх власних** джерел із полями `label`, `type`, `url`. Джерела з `imported: true` зберігає сервер. Для редагування додайте в тіло поточну `revision` зі списку серій. Якщо версія застаріла, API відповість 409: перечитайте серію перед наступним збереженням.

## Налаштування розгортання

Параметри API містяться в `appsettings.json`. Для окремого сервера задайте власні `ConnectionStrings__DefaultConnection`, `Jwt__Key` (щонайменше 32 байти), точні адреси фронтенду в `Cors:AllowedOrigins` та домени вбудованих плеєрів у `Playback:EmbedHosts`. Локальний HTTP-профіль використовує ключ із Development-конфігурації. За замовчуванням JWT діє 120 хвилин.
