// Адреса сервера береться зі змінної VITE_API_URL (.env), http://localhost:5080.
const BASE = import.meta.env.VITE_API_URL || "http://localhost:5080";

// Відносні адреси (наприклад, аватари з /api/users/…) перетворюються на повні
export const assetUrl = (u) => (!u ? null : /^(https?:|data:|blob:)/.test(u) ? u : `${BASE}${u}`);

// Токен авторизації зберігається в localStorage браузера
export const getToken = () => localStorage.getItem("token");
export const setToken = (t) => localStorage.setItem("token", t);
export const clearToken = () => localStorage.removeItem("token");

// Базовий запит: додає токен (Authorization: Bearer ...), розбирає JSON і при помилці кидає Error із повідомленням (err.status — код HTTP)
async function request(path, options = {}) {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const text = await res.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = {};
  }

  // Текст помилки: помилки валідації, або message / title відповіді, або загальний напис
  if (!res.ok) {
    const validation = body.errors ? Object.values(body.errors).flat().join(" ") : null;
    const err = new Error(validation || body.message || body.title || `Помилка API (${res.status})`);
    err.status = res.status;
    if (res.status === 404 && !body.message)
      err.message = "Метод API не знайдено (404). Оновіть код бекенду та перезапустіть dotnet run.";
    throw err;
  }
  return body;
}

// Об'єкт api: методи згруповані за розділами сайту
export const api = {
  // ===== Вхід і реєстрація ==============================================
  register: (username, email, password) =>
    request("/api/auth/register", { method: "POST", body: JSON.stringify({ username, email, password }) }),
  login: (emailOrUsername, password) =>
    request("/api/auth/login", { method: "POST", body: JSON.stringify({ emailOrUsername, password }) }),
  me: () => request("/api/auth/me"),

  // ===== Користувачі ====================================================
  getUser: (id) => request(`/api/users/${id}`),

  // ===== Каталог аніме ==================================================
  getAnimeList: ({ search, genre, year, month, sort, page = 1, pageSize = 20 }) => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (genre) p.set("genre", genre);
    if (year) p.set("year", year);
    if (month) p.set("month", month);
    if (sort) p.set("sort", sort);
    p.set("page", page);
    p.set("pageSize", pageSize);
    return request(`/api/anime?${p}`);
  },
  // ===== Манга ==========================================================
  // Манга: search, genre, sort (popular | new | old), page, pageSize
  getMangaGenres: () => request("/api/manga/genres"),
  getManga: ({ search, genre, age, sort, page = 1, pageSize = 10 } = {}) => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (genre) p.set("genre", genre);
    if (age) p.set("age", age);
    if (sort) p.set("sort", sort);
    p.set("page", page);
    p.set("pageSize", pageSize);
    return request(`/api/manga?${p}`);
  },
  getMangaItem: (id) => request(`/api/manga/${id}`),
  // Підтягнути розділи манги з MangaDex
  syncMangaChapters: (id) => request(`/api/manga/${id}/sync`, { method: "POST" }),
  getMangaChapter: (chapterId) => request(`/api/manga/chapters/${chapterId}`),
  // ===== Перегляди, сторінка аніме та його серії ========================
  registerView: (id) => request(`/api/anime/${id}/view`, { method: "POST" }),
  registerMangaView: (id) => request(`/api/manga/${id}/view`, { method: "POST" }),
  getAnime: (id) => request(`/api/anime/${id}`),
  getEpisodes: (id) => request(`/api/anime/${id}/episodes`),

  // Оцінки
  getRating: (id) => request(`/api/anime/${id}/rating`),
  setRating: (id, value) => request(`/api/anime/${id}/rating`, { method: "PUT", body: JSON.stringify({ value }) }),
  clearRating: (id) => request(`/api/anime/${id}/rating`, { method: "DELETE" }),

  // Коментарі
  getComments: (id, { sort = "recent", page = 1, pageSize = 4 } = {}) =>
    request(`/api/anime/${id}/comments?sort=${sort}&page=${page}&pageSize=${pageSize}`),
  addComment: (id, text, parentId = null) =>
    request(`/api/anime/${id}/comments`, { method: "POST", body: JSON.stringify({ text, parentId }) }),
  deleteComment: (commentId) => request(`/api/comments/${commentId}`, { method: "DELETE" }),
  toggleLike: (commentId) => request(`/api/comments/${commentId}/like`, { method: "POST" }),

  // Коментарі та оцінки манги (так само, як в аніме)
  getMangaComments: (id, { sort = "recent", page = 1, pageSize = 4 } = {}) =>
    request(`/api/manga/${id}/comments?sort=${sort}&page=${page}&pageSize=${pageSize}`),
  addMangaComment: (id, text, parentId = null) =>
    request(`/api/manga/${id}/comments`, { method: "POST", body: JSON.stringify({ text, parentId }) }),
  deleteMangaComment: (commentId) => request(`/api/manga/comments/${commentId}`, { method: "DELETE" }),
  toggleMangaLike: (commentId) => request(`/api/manga/comments/${commentId}/like`, { method: "POST" }),
  getMangaRating: (id) => request(`/api/manga/${id}/rating`),
  setMangaRating: (id, value) => request(`/api/manga/${id}/rating`, { method: "PUT", body: JSON.stringify({ value }) }),
  clearMangaRating: (id) => request(`/api/manga/${id}/rating`, { method: "DELETE" }),

  // Новини та статті
  // sort: new (за замовчуванням) | old | popular
  getNews: ({ category, page = 1, pageSize = 10, sort } = {}) => {
    const p = new URLSearchParams();
    if (category) p.set("category", category);
    if (sort && sort !== "new") p.set("sort", sort);
    p.set("page", page);
    p.set("pageSize", pageSize);
    return request(`/api/news?${p}`);
  },
  // Контакт для зв'язку з модераторами
  getNewsContact: () => request("/api/news/contact"),
  getNewsItem: (id) => request(`/api/news/${id}`),
  registerNewsView: (id) => request(`/api/news/${id}/view`, { method: "POST" }),
  // Матеріали поточного користувача (із статусами перевірки)
  myNews: () => request("/api/news/mine"),
  createNews: (data) => request("/api/news", { method: "POST", body: JSON.stringify(data) }),
  updateNews: (id, data) => request(`/api/news/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteNews: (id) => request(`/api/news/${id}`, { method: "DELETE" }),
  // Обкладинка: multipart, тому без JSON-заголовка
  uploadNewsCover: async (file) => {
    const form = new FormData();
    form.append("file", file);
    const token = getToken();
    let res;
    try {
      res = await fetch(`${BASE}/api/news/cover`, { method: "POST", body: form, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    } catch { throw new Error("Бекенд недоступний. Запущено dotnet run?"); }
    const text = await res.text();
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { body = {}; }
    if (!res.ok) throw new Error(body.message || body.title || `Помилка API (${res.status})`);
    return body;
  },
  getNewsComments: (id, { sort = "recent", page = 1, pageSize = 4 } = {}) =>
    request(`/api/news/${id}/comments?sort=${sort}&page=${page}&pageSize=${pageSize}`),
  addNewsComment: (id, text, parentId = null) =>
    request(`/api/news/${id}/comments`, { method: "POST", body: JSON.stringify({ text, parentId }) }),
  deleteNewsComment: (commentId) => request(`/api/news/comments/${commentId}`, { method: "DELETE" }),
  toggleNewsLike: (commentId) => request(`/api/news/comments/${commentId}/like`, { method: "POST" }),

  // Профіль, історія
  updateProfile: (data) => request("/api/me/profile", { method: "PUT", body: JSON.stringify(data) }),
  setStatus: (status) => request("/api/me/status", { method: "PUT", body: JSON.stringify({ status }) }),
  myComments: () => request("/api/me/comments"),
  getHistory: () => request("/api/me/history"),
  // Записати перегляд аніме (і серії) в історію; потрібен вхід
  addHistory: (animeId, episode = null) =>
    request("/api/me/history", { method: "POST", body: JSON.stringify({ animeId: Number(animeId), episode }) }),
  addMangaHistory: (mangaId, chapter = null) =>
    request("/api/me/history/manga", { method: "POST", body: JSON.stringify({ mangaId: Number(mangaId), chapter }) }),
  clearHistory: () => request("/api/me/history", { method: "DELETE" }),
  removeHistory: (animeId) => request(`/api/me/history/${animeId}`, { method: "DELETE" }),
  removeMangaHistory: (mangaId) => request(`/api/me/history/manga/${mangaId}`, { method: "DELETE" }),
};
