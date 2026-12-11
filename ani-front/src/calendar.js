export const MONTHS = ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"];
export const FIRST_YEAR = 1960;
export const yearsList = () => {
  const last = new Date().getFullYear() + 1;
  return Array.from({ length: last - FIRST_YEAR + 1 }, (_, i) => last - i);
};
// 1234 -> "1.2 тис.", 2 500 000 -> "2.5 млн" (переклад «тис.» робить перекладач інтерфейсу)
export function fmtViews(n = 0) {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${+(n / 1000).toFixed(n < 10000 ? 1 : 0)} тис.`;
  return `${+(n / 1_000_000).toFixed(1)} млн`;
}
