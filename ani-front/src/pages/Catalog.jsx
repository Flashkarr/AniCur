import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import AnimeCard from "../components/AnimeCard";
import { yearsList } from "../calendar";

// Окремого методу для жанрів в API немає, тому список задано вручну
const GENRES = [
  "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Mahou Shoujo", "Mecha",
  "Music", "Mystery", "Psychological", "Romance", "Sci-Fi", "Slice of Life", "Sports",
  "Supernatural", "Thriller",
];

const SORT_TITLES = { popular: "Найпопулярніші аніме", new: "Нещодавні релізи", old: "Старі релізи" };

// 1 2 3 … 9 10 11 … 153 154
function pageList(current, total) {
  const set = new Set([1, 2, 3, total - 1, total, current - 1, current, current + 1]);
  const pages = [...set].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1] > 1) out.push(`gap-${i}`);
    out.push(p);
  });
  return out;
}

export default function Catalog() {
  const [params, setParams] = useSearchParams();
  const search = params.get("search") || "";
  const genre = params.get("genre") || "";
  const year = params.get("year") || "";
  const sort = params.get("sort") || "";
  const page = Number(params.get("page")) || 1;

  const [searchInput, setSearchInput] = useState(search);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next);
  };

  // Пошук із затримкою
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== search) update({ search: searchInput, page: "" });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api
      .getAnimeList({ search, genre, year, sort, page, pageSize: 10 })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message === "Failed to fetch" ? "Бекенд недоступний. Запущено dotnet run?" : e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [search, genre, year, sort, page]);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{SORT_TITLES[sort] || "Аніме"}</h1>
        <div className="filters">
          <select className="select" value={genre} onChange={(e) => update({ genre: e.target.value, page: "" })}>
            <option value="">Жанр</option>
            {GENRES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <select className="select cal" value={year} onChange={(e) => update({ year: e.target.value, page: "" })}>
            <option value="">Рік</option>
            {yearsList().map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <input
            className="input"
            placeholder="Пошук за назвою…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
      </div>

      {year && (
        <div className="cat-filter">
          Обрано: <b>{year}</b>
          <button type="button" className="cat-reset" onClick={() => update({ year: "", page: "" })}>Скинути фільтр</button>
        </div>
      )}

      {loading && <div className="state">Завантаження…</div>}
      {error && <div className="state error">{error}</div>}
      {!loading && !error && data?.items.length === 0 && <div className="state">Нічого не знайдено.</div>}

      {!loading && !error && data?.items.length > 0 && (
        <>
          <div className="cards-grid">
            {data.items.map((a) => (
              <AnimeCard key={a.id} anime={a} />
            ))}
          </div>

          {data.totalPages > 1 && (
            <div className="pagination">
              {pageList(page, data.totalPages).map((p) =>
                typeof p === "string" ? (
                  <span key={p} className="page-gap">…</span>
                ) : (
                  <button key={p} className={`page-btn ${p === page ? "active" : ""}`} onClick={() => update({ page: p })}>
                    {p}
                  </button>
                )
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
