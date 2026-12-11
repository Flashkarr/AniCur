import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, assetUrl } from "../api";
import { yearsList } from "../calendar";
import { useLang } from "../i18n/LangContext";
import { ChatIcon } from "./NewsIcons";
import { fmtDate } from "../news";
import "../styles/news.css";

// Права колонка головної: новини аніме (до 6), нові статті (до 8), календар і нова манга
const YEARS = yearsList();
const NEWS_COUNT = 6;
const ARTICLES_COUNT = 8;

// Випадаючий вибір (рік або місяць)
function Picker({ label, value, options, cols, onChange, render = (o) => o }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div className="pick" ref={ref}>
      <button type="button" className={`pick-btn${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)}>
        <span className="pick-arrow">‹</span>
        <span className={value ? "pick-val" : ""}>{value ? render(value) : label}</span>
      </button>
      {open && (
        <div className="pick-list" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {value && <button type="button" className="pick-clear" style={{ gridColumn: `1 / -1` }} onClick={() => { onChange(""); setOpen(false); }}>✕ {label}</button>}
          {options.map((o) => (
            <button key={o} type="button" className={o === value ? "on" : ""} onClick={() => { onChange(o); setOpen(false); }}>{render(o)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Sidebar() {
  const navigate = useNavigate();
  const [year, setYear] = useState("");
  const [manga, setManga] = useState([]);
  const [news, setNews] = useState(null); // null — ще вантажиться
  const [articles, setArticles] = useState(null);
  const { lang } = useLang();
  const mangaRef = useRef(null);
  useEffect(() => {
    let active = true;
    api.getManga({ sort: "popular", pageSize: 20 }).then((d) => active && setManga(d.items)).catch(() => {});
    api.getNews({ category: "anime", pageSize: NEWS_COUNT }).then((d) => active && setNews(d.items)).catch(() => active && setNews([]));
    api.getNews({ category: "article", pageSize: ARTICLES_COUNT }).then((d) => active && setArticles(d.items)).catch(() => active && setArticles([]));
    return () => { active = false; };
  }, []);
  // Прокрутка одразу на 2 обкладинки, як стрічка зверху
  const skip = (dir) => {
    const el = mangaRef.current;
    const first = el?.firstElementChild;
    if (!el || !first) return;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    el.scrollBy({ left: dir * 2 * (first.offsetWidth + gap), behavior: "smooth" });
  };

  // Календар
  const go = () => {
    navigate(year ? `/anime?year=${year}` : "/anime");
  };

  return (
    <aside className="sidebar">
      <section className="side-box" aria-label="Аніме новини">
        <h3><Link to="/articles?category=anime" style={{ color: "inherit" }}>Аніме новини</Link></h3>
        {news === null && <div className="sn-empty">Завантаження…</div>}
        {news?.length === 0 && <div className="sn-empty">Поки що новин немає.</div>}
        {news?.length > 0 && (
          <div className="sn-list">
            {news.slice(0, NEWS_COUNT).map((n) => (
              <Link key={n.id} to={`/articles/${n.id}`} className="sn-item">
                <span className="sn-thumb">
                  {n.coverUrl ? <img src={assetUrl(n.coverUrl)} alt="" loading="lazy" /> : <span className="sn-ph"><img src="/logo.png" alt="" /></span>}
                </span>
                <span className="sn-body">
                  <span className="sn-title" data-notranslate>{n.title}</span>
                  <span className="sn-meta"><time dateTime={n.date}>{fmtDate(n.date, lang)}</time><span className="sn-count"><ChatIcon /> {n.commentsCount}</span></span>
                </span>
              </Link>
            ))}
          </div>
        )}
        <Link to="/articles?category=anime" className="side-more">Усі новини →</Link>
      </section>

      <section className="side-box" aria-label="Нові статті">
        <h3><Link to="/articles?category=article" style={{ color: "inherit" }}>Нові статті</Link></h3>
        {articles === null && <div className="sn-empty">Завантаження…</div>}
        {articles?.length === 0 && <div className="sn-empty">Поки що статей немає.</div>}
        {articles?.length > 0 && (
          <div className="sa-list">
            {articles.slice(0, ARTICLES_COUNT).map((a) => (
              <Link key={a.id} to={`/articles/${a.id}`} className="sa-item">
                <span className="sa-title" data-notranslate>{a.title}</span>
                <time className="sa-date" dateTime={a.date}>{fmtDate(a.date, lang)}</time>
              </Link>
            ))}
          </div>
        )}
        <Link to="/articles?category=article" className="side-more">Усі статті →</Link>
      </section>

      <section className="side-box">
        <h3>Аніме календар</h3>
        <Picker label="Рік" value={year} options={YEARS} cols={4} onChange={setYear} />
        <button type="button" className="cal-search" onClick={go} disabled={!year}>Пошук</button>
      </section>

      <section className="side-box">
        <h3><Link to="/manga" style={{color:"inherit"}}>Нова манга</Link></h3>
        <div className="side-strip">
          <button type="button" aria-label="Назад" onClick={() => skip(-1)}>‹</button>
          <div className="side-strip-list" ref={mangaRef}>
            {manga.map((m) => (
              <Link key={m.id} to={`/manga/${m.id}`} className="side-strip-item" title={m.title}>
                <img src={m.cover} alt="" loading="lazy" />
                <span>{m.title}</span>
              </Link>
            ))}
          </div>
          <button type="button" aria-label="Далі" onClick={() => skip(1)}>›</button>
        </div>
      </section>
    </aside>
  );
}
