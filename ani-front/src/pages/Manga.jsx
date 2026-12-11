import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import MangaCard from "../components/MangaCard";
import "../styles/card.css";
import "../styles/manga.css";

const SORTS = [["", "За назвою"], ["popular", "Найпопулярніші"], ["rating", "За рейтингом"], ["new", "Нещодавні"], ["old", "Старі"]];
const AGES = [["", "Вік"], ["safe", "Не 18+"], ["adult", "18+"]];
const TITLES = { popular: "Найпопулярніша манга", rating: "Манга з найвищим рейтингом", new: "Нещодавні релізи манги", old: "Старі релізи манги" };
const SHOWN_GENRES = 14;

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

export default function Manga() {
  const [params, setParams] = useSearchParams();
  const search = params.get("search") || "";
  const genre = params.get("genre") || "";
  const age = params.get("age") || "";
  const sort = params.get("sort") || "";
  const page = Number(params.get("page")) || 1;
  const [searchInput, setSearchInput] = useState(search);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [genres, setGenres] = useState([]);
  const [allGenres, setAllGenres] = useState(false);
  const picked = genre ? genre.split(",").filter(Boolean) : [];
  const toggleGenre = (name) => update({ genre: (picked.includes(name) ? picked.filter((g) => g !== name) : [...picked, name]).join(","), page: "" });

  useEffect(() => { api.getMangaGenres().then(setGenres).catch(() => {}); }, []);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next);
  };

  useEffect(() => { setSearchInput(search); }, [search]);
  useEffect(() => {
    const t = setTimeout(() => { if (searchInput !== search) update({ search: searchInput, page: "" }); }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api.getManga({ search, genre, age, sort, page, pageSize: 10 })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message === "Failed to fetch" ? "Бекенд недоступний. Запущено dotnet run?" : e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [search, genre, age, sort, page]);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{TITLES[sort] || "Манга"}</h1>
        <div className="filters">
          <select className="select" value={age} onChange={(e) => update({ age: e.target.value, page: "" })} aria-label="Вік">
            {AGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="select" value={sort} onChange={(e) => update({ sort: e.target.value, page: "" })}>
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <input className="input" placeholder="Пошук за назвою…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
      </div>

      {genres.length > 0 && (
        <div className="genre-chips" role="group" aria-label="Жанри">
          {(allGenres ? genres : genres.slice(0, SHOWN_GENRES)).map((g) => (
            <button key={g.name} type="button" className={`chip ${picked.includes(g.name) ? "on" : ""}`} aria-pressed={picked.includes(g.name)} onClick={() => toggleGenre(g.name)}>
              {g.name} <small>{g.count}</small>
            </button>
          ))}
          {genres.length > SHOWN_GENRES && <button type="button" className="chip more" onClick={() => setAllGenres(!allGenres)}>{allGenres ? "Згорнути" : `Ще ${genres.length - SHOWN_GENRES}…`}</button>}
          {picked.length > 0 && <button type="button" className="chip reset" onClick={() => update({ genre: "", page: "" })}>Скинути жанри ✕</button>}
        </div>
      )}

      {loading && <div className="state">Завантаження…</div>}
      {error && <div className="state error">{error}</div>}
      {!loading && !error && data?.items.length === 0 && (
        <div className="state">{search || genre || age ? "Нічого не знайдено." : "Поки що немає манги для читання. Розділи підтягуються автоматично, зазирніть за кілька хвилин."}</div>
      )}

      {!loading && !error && data?.items.length > 0 && (
        <>
          <div className="cards-grid">{data.items.map((m) => <MangaCard key={m.id} m={m} />)}</div>
          {data.totalPages > 1 && (
            <div className="pagination">
              {pageList(page, data.totalPages).map((p) =>
                typeof p === "string" ? <span key={p} className="page-gap">…</span> : (
                  <button key={p} className={`page-btn ${p === page ? "active" : ""}`} onClick={() => update({ page: p })}>{p}</button>
                ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
