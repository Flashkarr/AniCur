// Закладки зберігаються в браузері (localStorage), поки в API немає відповідного методу
const KEY = "bookmarks";
export const getBookmarks = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
};
export const isBookmarked = (id) => getBookmarks().includes(String(id));
export const toggleBookmark = (id) => {
  const s = String(id);
  const list = getBookmarks();
  const next = list.includes(s) ? list.filter((x) => x !== s) : [...list, s];
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next.includes(s);
};
