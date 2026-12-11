import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import Comments from "../components/Comments";
import Stars from "../components/Stars";
import Player from "../components/Player";
import { isBookmarked, toggleBookmark } from "../bookmarks";
import "../styles/details.css";

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

export default function AnimeDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const [anime, setAnime] = useState(null);
  const [error, setError] = useState("");
  const [top, setTop] = useState([]);
  const [similar, setSimilar] = useState([]);
  const [saved, setSaved] = useState(() => isBookmarked(id));
  const [rating, setRating] = useState(null);
  const [rateMsg, setRateMsg] = useState("");
  const [hover, setHover] = useState(0);
  const [episodes, setEpisodes] = useState(null);
  const [epIndex, setEpIndex] = useState(0);

  useEffect(() => { setSaved(isBookmarked(id)); setEpIndex(0); setRateMsg(""); }, [id]);

  // Оцінки користувачів (середня + моя)
  useEffect(() => {
    let cancelled = false;
    api.getRating(id).then((r) => !cancelled && setRating(r)).catch(() => {});
    return () => { cancelled = true; };
  }, [id, user?.id]);

  // Лічильник переглядів: один раз за сеанс браузера (захист від подвійного виклику в StrictMode)
  useEffect(() => {
    const key = `viewed:${id}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* без захисту */ }
    api.registerView(id).catch(() => {});
  }, [id]);

  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); } catch { /* буфер недоступний */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // Історія переглядів для залогіненого користувача
  useEffect(() => {
    if (user) api.addHistory(id).catch(() => {});
  }, [id, user?.id]);

  const selectEpisode = (i) => {
    setEpIndex(i);
    if (user) api.addHistory(id, episodes?.[i]?.number ?? null).catch(() => {});
  };

  const rate = async (n) => {
    if (!user) { setRateMsg("Увійдіть, щоб оцінити аніме."); return; }
    try { setRating(await api.setRating(id, n)); setRateMsg(""); } catch (e) { setRateMsg(e.message); }
  };
  const clearRate = async () => {
    try { setRating(await api.clearRating(id)); setRateMsg(""); } catch (e) { setRateMsg(e.message); }
  };
  const myRate = rating?.mine ?? 0;

  useEffect(() => {
    let cancelled = false;
    setAnime(null);
    setError("");
    api.getAnime(id)
      .then((d) => !cancelled && setAnime(d))
      .catch((e) => !cancelled && setError(e.status === 404 ? "Аніме не знайдено." : e.message));
    return () => { cancelled = true; };
  }, [id]);

  // Серії та джерела відео (GET /api/anime/{id}/episodes)
  useEffect(() => {
    let cancelled = false;
    setEpisodes(null);
    api.getEpisodes(id)
      .then((d) => {
        if (cancelled) return;
        setEpisodes(d);
        // Одразу відкриваємо першу серію зі справжнім відео (інакше — першу)
        const i = d.findIndex((e) => e.sources?.some((s) => (s.type === "video" || s.type === "embed") && !s.demo));
        setEpIndex(i >= 0 ? i : 0);
      })
      .catch(() => !cancelled && setEpisodes([]));
    return () => { cancelled = true; };
  }, [id]);

  // Топ 3
  useEffect(() => {
    api.getAnimeList({ pageSize: 3 }).then((d) => setTop(d.items)).catch(() => {});
  }, []);

  // «Вам також може сподобатися» — за першим жанром
  useEffect(() => {
    if (!anime?.genres?.length) return;
    api.getAnimeList({ genre: anime.genres[0], pageSize: 6 })
      .then((d) => setSimilar(d.items.filter((a) => String(a.id) !== String(id)).slice(0, 4)))
      .catch(() => {});
  }, [anime, id]);

  if (error) return <div className="state error">{error} <Link to="/anime" className="link">До каталогу</Link></div>;
  if (!anime) return <div className="state">Завантаження…</div>;

  // Опис з AniList приходить з HTML-тегами — прибираємо їх
  const description = (anime.description || "Опису немає.").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
  const rows = [
    ["Дата виходу", anime.year],
    ["Країна", anime.country],
    ["Режисер", anime.director],
    ["Жанр", anime.genres?.join(", ")],
    ["Вік", anime.ageRating],
    ["Час серій", anime.duration ? `${anime.duration} хв` : null],
  ];

  return (
    <div>
      <Link to="/anime" className="back">← До каталогу</Link>
      <h1 className="page-title">{anime.title}</h1>
      {anime.bannerUrl && <div className="d-banner"><img src={anime.bannerUrl} alt="" /></div>}

      <section className="d-top">
        <div className="d-left">
          <div className="d-poster">{anime.coverImageUrl && <img src={anime.coverImageUrl} alt={anime.title} />}</div>
          {anime.trailerId ? (
            <a className="d-trailer" href={`https://www.youtube.com/watch?v=${anime.trailerId}`} target="_blank" rel="noopener noreferrer">Дивитися трейлер</a>
          ) : (
            <button type="button" className="d-trailer" disabled title="Трейлера немає">Дивитися трейлер</button>
          )}
        </div>

        <div className="d-info">
          <div className="d-row">
            <span className="d-label">Рейтинг:</span>
            <Stars rating={anime.rating ?? 0} />
            {anime.rating != null && <span className="badge">{anime.rating.toFixed(1)}</span>}
          </div>
          {rows.map(([label, value]) => (
            <div key={label} className="d-row">
              <span className="d-label">{label}:</span>
              <span>{value ?? "—"}</span>
            </div>
          ))}
        </div>

        <aside className="d-top3">
          <h3>Топ 3 аніме</h3>
          {top.map((a) => (
            <Link key={a.id} to={`/anime/${a.id}`} className="d-top-item">
              <div className="d-top-poster">{a.coverImageUrl && <img src={a.coverImageUrl} alt="" loading="lazy" />}</div>
              <div className="d-top-name">{a.title}</div>
              <div className="d-top-sub">{a.rating != null ? `★ ${a.rating.toFixed(1)}` : "—"}</div>
            </Link>
          ))}
        </aside>
      </section>

      <hr className="d-hr" />
      <h2 className="section-title">Про що аніме</h2>
      <div className="d-desc" data-notranslate>{description}</div>

      <Player key={anime.id} title={anime.title} episodes={episodes} index={epIndex} onIndex={selectEpisode} />

      <div className="d-rate">
        <span>Оцініть аніме:</span>
        <div className="d-rate-stars">
          {range(10).map((n) => (
            <button key={n} type="button" className={n <= (hover || myRate) ? "on" : ""}
              onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(0)} onClick={() => rate(n)}>★</button>
          ))}
        </div>
        <span className="d-share-wrap">
          <button type="button" className="d-share" title="Скопіювати посилання" onClick={copyLink}><img src="/share.png" alt="" /></button>
          {copied && <span className="toast" role="status">Скопійовано!</span>}
        </span>
        <button type="button" className="d-bookmark" onClick={() => setSaved(toggleBookmark(id))}>{saved ? "В закладках ✓" : "Додати в закладки"}</button>
      </div>
      <div className="d-rate-info">
        {myRate > 0 && <>Ваша оцінка: <b>{myRate}</b> · </>}
        {rating?.count > 0 ? <>Оцінка користувачів: <b>{rating.average}</b> ({rating.count})</> : "Оцінок користувачів поки немає"}
        {myRate > 0 && <> · <button type="button" className="d-rate-clear" onClick={clearRate}>Скинути</button></>}
        {rateMsg && <span className="error"> {rateMsg}</span>}
      </div>

      <h2 className="section-title">Інші серії</h2>
      {!episodes || episodes.length === 0 ? (
        <div className="muted">Серій поки немає.</div>
      ) : (
        <div className="d-tiles">
          {episodes.slice(0, 24).map((e, i) => {
            const label = e.number != null ? `Серія ${e.number}` : e.title;
            return (
              <button key={e.id} type="button" className="d-tile d-tile-btn"
                onClick={() => { selectEpisode(i); document.getElementById("player")?.scrollIntoView({ behavior: "smooth" }); }}>
                <div className="d-tile-poster">{e.thumbnail && <img src={e.thumbnail} alt="" loading="lazy" />}</div>
                <b>{label}{e.sources?.some((s) => s.type === "video" || s.type === "embed") ? " ▶" : ""}</b>
                {e.title && e.title !== label && <span>{e.title}</span>}
              </button>
            );
          })}
        </div>
      )}

      <h2 className="section-title">Вам також може сподобатися</h2>
      {similar.length === 0 ? (
        <div className="muted">Поки що немає схожих аніме.</div>
      ) : (
        <div className="d-tiles">
          {similar.map((a) => (
            <Link key={a.id} to={`/anime/${a.id}`} className="d-tile">
              <div className="d-tile-poster">{a.coverImageUrl && <img src={a.coverImageUrl} alt="" loading="lazy" />}</div><b>{a.title}</b>
              <span>{a.rating != null ? `★ ${a.rating.toFixed(1)}` : "—"}</span>
            </Link>
          ))}
        </div>
      )}

      {anime.characters.length > 0 && (
        <>
          <h2 className="section-title">Персонажі</h2>
          <div className="characters">
            {anime.characters.map((c) => (
              <div key={c.id} className="character">
                {c.imageUrl ? <img src={c.imageUrl} alt={c.name} loading="lazy" /> : <div className="character-ph" />}
                <div className="small">{c.name}</div>
              </div>
            ))}
          </div>
        </>
      )}

      <Comments animeId={id} />
    </div>
  );
}
