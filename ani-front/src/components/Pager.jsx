import { pageNumbers } from "../news";

// Пагінація: 1 2 3 … ‹ ›
export default function Pager({ page, total, onPage }) {
  if (total <= 1) return null;
  return (
    <nav className="pager" aria-label="Сторінки">
      {pageNumbers(page, total).map((n, i) => n === "…"
        ? <span key={`g${i}`} className="pager-gap">…</span>
        : <button key={n} type="button" className={`pager-btn${n === page ? " on" : ""}`} aria-current={n === page ? "page" : undefined} onClick={() => onPage(n)}>{n}</button>)}
      <button type="button" className="pager-btn arrow" disabled={page <= 1} aria-label="Попередня сторінка" onClick={() => onPage(page - 1)}>‹</button>
      <button type="button" className="pager-btn arrow" disabled={page >= total} aria-label="Наступна сторінка" onClick={() => onPage(page + 1)}>›</button>
    </nav>
  );
}
