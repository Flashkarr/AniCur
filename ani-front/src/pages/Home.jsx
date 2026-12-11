import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import AnimeCard from "../components/AnimeCard";
import Sidebar from "../components/Sidebar";
import "../styles/home.css";

export default function Home() {
  const [items, setItems] = useState([]);
  const [popular, setPopular] = useState([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const stripRef = useRef(null);

  useEffect(() => {
    api.getAnimeList({ pageSize: 20 })
      .then((d) => setItems(d.items))
      .catch((e) => setError(e.message === "Failed to fetch" ? "Бекенд недоступний. Запущено dotnet run?" : e.message));
  }, []);

  // Найпопулярніші аніме (за переглядами): 3 сторінки по 10
  useEffect(() => {
    let active = true;
    api.getAnimeList({ sort: "popular", page, pageSize: 10 })
      .then((d) => active && setPopular(d.items))
      .catch(() => {});
    return () => { active = false; };
  }, [page]);

  // Прокрутка стрічки одразу на 2 постери (вперед або назад)
  const skip = (dir) => {
    const el = stripRef.current;
    const first = el?.firstElementChild;
    if (!el || !first) return;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    el.scrollBy({ left: dir * 2 * (first.offsetWidth + gap), behavior: "smooth" });
  };

  return (
    <div className="home">
      {/* Стрічка аніме: рамка з постером і назва під нею */}
      <div className="strip-wrap">
        <button type="button" className="strip-prev" aria-label="Назад" onClick={() => skip(-1)}>‹</button>
        <div className="strip" ref={stripRef}>
          {items.map((a) => (
            <Link key={a.id} to={`/anime/${a.id}`} className="strip-item">
              <div className="strip-poster">{a.coverImageUrl && <img src={a.coverImageUrl} alt="" loading="lazy" />}</div>
              <div className="strip-name">{a.title}</div>
            </Link>
          ))}
        </div>
        <button type="button" className="strip-next" aria-label="Далі" onClick={() => skip(1)}>›</button>
      </div>

      {/* Банер з артом (картинка: public/banner.jpg) */}
      <div className="banner"><h1>Вітаємо на нашому сайті</h1></div>

      <div className="home-grid">
        <section className="home-main">
          <h2 className="home-title">популярні аніме!</h2>
          {error && <div className="state error">{error}</div>}
          {!error && items.length === 0 && popular.length === 0 && <div className="state">Поки порожньо — імпортуйте аніме через Swagger.</div>}
          <div className="cards-grid">
            {popular.map((a) => <AnimeCard key={a.id} anime={a} />)}
          </div>
          <div className="pagination">
            {[1, 2, 3].map((p) => (
              <button key={p} type="button" className={`page-btn ${p === page ? "active" : ""}`}
                onClick={() => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{p}</button>
            ))}
          </div>
        </section>
        <Sidebar />
      </div>
    </div>
  );
}
