// Статуси користувача: ключ як у API, підпис і колір точки
export const STATUSES = [
  { key: "online", label: "В мережі", color: "#2ecc71" },
  { key: "offline", label: "Не в мережі", color: "#8a8aa6" },
  { key: "dnd", label: "Не турбувати", color: "#ff4d4f" },
];
export const statusOf = (key) => STATUSES.find((s) => s.key === key) ?? STATUSES[0];
