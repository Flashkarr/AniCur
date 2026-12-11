import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import AnimeCard from "../components/AnimeCard";
import MangaCard from "../components/MangaCard";
import "../styles/card.css";
import "../styles/manga.css";

const PER_KIND = 6;

// Усі результати пошуку з шапки: аніме і манга окремими блоками
export default function Search() {
  const [params] = useSearchParams();
  const q = (params.get("q") || "").trim();
  const [anime, setAnime] = useState(null); // null — ще вантажиться
  const [manga, setManga] = useState(null);

  useEffect(() => {
    if (!q) { setAnime({ items: [], totalCount: 0 }); setManga({ items: [], totalCount: 0 }); return; }
    let cancelled = false;
    const empty = { items: [], totalCount: 0 };
    setAnime(null); setManga(null);
    api.getAnimeList({ search: q, pageSize: PER_KIND }).then((d) => !cancelled && setAnime(d)).catch(() => !cancelled && setAnime(empty));
    api.getManga({ search: q, pageSize: PER_KIND }).then((d) => !cancelled && setManga(d)).catch(() => !cancelled && setManga(empty));
    return () => { cancelled = true; };
  }, [q]);

  const nothing = anime && manga && anime.items.length === 0 && manga.items.length === 0;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{q ? <>Результати пошуку: <span data-notranslate>«{q}»</span></> : "Пошук"}</h1>
      </div>
      {!q && <div className="state">Введіть назву аніме або манги в рядок пошуку.</div>}
      {q && (!anime || !manga) && <div className="state">Шукаємо…</div>}
      {nothing && <div className="state">За запитом нічого не знайдено.</div>}

      {anime && anime.items.length > 0 && (
        <section className="search-block">
          <div className="search-head">
            <h2 className="section-title">{`Аніме (${anime.totalCount})`}</h2>
            {anime.totalCount > anime.items.length && <Link className="link" to={`/anime?search=${encodeURIComponent(q)}`}>Усі аніме →</Link>}
          </div>
          <div className="cards-grid">{anime.items.map((a) => <AnimeCard key={a.id} anime={a} />)}</div>
        </section>
      )}

      {manga && manga.items.length > 0 && (
        <section className="search-block">
          <div className="search-head">
            <h2 className="section-title">{`Манга (${manga.totalCount})`}</h2>
            {manga.totalCount > manga.items.length && <Link className="link" to={`/manga?search=${encodeURIComponent(q)}`}>Уся манга →</Link>}
          </div>
          <div className="cards-grid">{manga.items.map((m) => <MangaCard key={m.id} m={m} />)}</div>
        </section>
      )}
    </>
  );
}
