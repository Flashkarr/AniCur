// Спільне для новин і статей

// Кнопки-фільтри на сторінці статей: [значення для API, підпис]
export const CATEGORIES = [["", "Усі"], ["site", "Новини сайту"], ["anime", "Новини аніме"], ["article", "Статті"]];
// Позначка (тег) на картці
export const TAG = { site: "Новини сайту", anime: "Новини аніме", article: "Стаття" };
export const STATUS = { pending: "На перевірці", published: "Опубліковано", rejected: "Відхилено" };

export const isStaff = (u) => u?.role === "Admin" || u?.role === "Moderator";

// «22 липня 2026» / «22 July 2026»: залежить від мови сайту
export function fmtDate(value, lang) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const loc = lang === "en" ? "en-GB" : "uk-UA";
  return `${d.toLocaleDateString(loc, { day: "numeric", month: "long" })} ${d.getFullYear()}`;
}

// Номери сторінок із «…»
export function pageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, 2, total - 1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total));
  const out = [];
  [...set].sort((a, b) => a - b).forEach((n, i, arr) => {
    if (i > 0 && n - arr[i - 1] > 1) out.push("…");
    out.push(n);
  });
  return out;
}
