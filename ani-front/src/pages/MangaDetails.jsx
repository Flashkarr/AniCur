import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Stars from "../components/Stars";
import Comments from "../components/Comments";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import MangaViewer from "../components/MangaViewer";
import "../styles/details.css";
import "../styles/manga.css";

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
const chLabel = (c) => (c.number != null ? `Розділ ${c.number}` : c.title || "Розділ");

// Сторінка манги: інформація і список розділів, які можна читати на сайті
export default function MangaDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const [m, setM] = useState(null);
  const [error, setError] = useState("");
  const [desc, setDesc] = useState(false); // порядок розділів: від нових до старих
  const [cur, setCur] = useState(null); // розділ, відкритий у читалці на цій сторінці
  const [rating, setRating] = useState(null);
  const [rateMsg, setRateMsg] = useState("");
  const [hover, setHover] = useState(0);

  const load = useCallback((active = () => true) =>
    api.getMangaItem(id).then((d) => {
      if (!active()) return;
      setM(d);
      const saved = Number(localStorage.getItem(`mangaLast:${id}`));
      setCur((c) => (c && d.chapterList.some((x) => x.id === c)) ? c
        : d.chapterList.some((x) => x.id === saved) ? saved : d.chapterList[0]?.id ?? null);
    }).catch((e) => active() && setError(e.message)), [id]);

  useEffect(() => {
    let live = true;
    setM(null); setCur(null); setError("");
    load(() => live);
    return () => { live = false; };
  }, [id, load]);

  // Лічильник переглядів: один раз за сеанс браузера, як в аніме. Сама сторінка (GET) перегляди не рахує,
  // тому подвійний виклик ефекту в StrictMode і перезавантаження списку розділів не додають зайвих переглядів.
  useEffect(() => {
    const key = `mviewed:${id}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* без захисту */ }
    api.registerMangaView(id).catch(() => {});
  }, [id]);

  // Оцінки користувачів (середня + моя)
  useEffect(() => {
    let cancelled = false;
    setRateMsg("");
    api.getMangaRating(id).then((r) => !cancelled && setRating(r)).catch(() => {});
    return () => { cancelled = true; };
  }, [id, user?.id]);

  const rate = async (n) => {
    if (!user) { setRateMsg("Увійдіть, щоб оцінити мангу."); return; }
    try { setRating(await api.setMangaRating(id, n)); setRateMsg(""); } catch (e) { setRateMsg(e.message); }
  };
  const clearRate = async () => {
    try { setRating(await api.clearMangaRating(id)); setRateMsg(""); } catch (e) { setRateMsg(e.message); }
  };
  const myRate = rating?.mine ?? 0;

  // Історія для залогіненого користувача: яку мангу і який розділ він відкрив (запис оновлюється при зміні розділу)
  useEffect(() => {
    if (!user || !m || cur == null) return undefined;
    const chapter = m.chapterList.find((c) => c.id === cur)?.number ?? null;
    const t = setTimeout(() => { api.addMangaHistory(m.id, chapter).catch(() => {}); }, 500);
    return () => clearTimeout(t);
  }, [user?.id, m?.id, cur]); // eslint-disable-line react-hooks/exhaustive-deps

  const openChapter = useCallback((cid) => {
    setCur(cid);
    localStorage.setItem(`mangaLast:${id}`, String(cid));
  }, [id]);

  if (error) return <div className="state error">{error} <Link to="/manga" className="link">До каталогу</Link></div>;
  if (!m) return <div className="state">Завантаження манги та пошук розділів… Це може зайняти кілька секунд.</div>;

  const list = desc ? [...m.chapterList].reverse() : m.chapterList;
  const first = m.chapterList[0];
  // Критерії — у тому самому вигляді, що й на сторінці аніме: «Назва: значення», а відсутнє значення — «—»
  const lastNum = m.chapterList.reduce((mx, c) => (c.number != null && Number(c.number) > mx ? Number(c.number) : mx), 0);
  const rows = [
    ["Дата виходу", m.year],
    ["Країна", m.country],
    ["Жанр", m.genres?.length ? m.genres.join(", ") : null],
    ["Вік", m.ageRating],
    ["Розділи", m.chapters ?? (lastNum > 0 ? Math.floor(lastNum) : null)],
    ["Томи", m.volumes],
    ["Доступно на сайті", m.chapterList.length > 0 ? `${m.chapterList.length} розд.` : null],
  ];

  return (
    <div className="md">
      <Link to="/manga" className="back">← Манга</Link>
      <section className="md-top">
        <div className="md-poster">{m.cover && <img src={m.cover} alt={m.title} />}</div>
        <div className="md-info">
          <h1 className="md-title">{m.title}</h1>
          {m.native && <div className="md-orig">{m.native}</div>}
          <div className="d-info">
            <div className="d-row">
              <span className="d-label">Рейтинг:</span>
              <Stars rating={m.rating ?? 0} />
              {m.rating != null && <span className="badge">{m.rating.toFixed(1)}</span>}
            </div>
            {rows.map(([label, value]) => (
              <div key={label} className="d-row">
                <span className="d-label">{label}:</span>
                <span>{value ?? "—"}</span>
              </div>
            ))}
          </div>
          <div className="md-actions">
            {first && <button type="button" className="btn" onClick={() => { openChapter(first.id); document.getElementById("reader")?.scrollIntoView({ behavior: "smooth" }); }}>Читати з початку</button>}
          </div>
        </div>
      </section>

      <h2 className="section-title">Читати на сайті</h2>
      {m.chapterList.length === 0 && <div className="state">Розділи цієї манги ще не додано на сайт. Зазирніть пізніше.</div>}
      {cur && <MangaViewer mangaId={m.id} chapters={m.chapterList} chapterId={cur} onChapter={openChapter} />}

      <div className="d-rate">
        <span>Оцініть мангу:</span>
        <div className="d-rate-stars">
          {range(10).map((n) => (
            <button key={n} type="button" aria-label={`Оцінка ${n}`} className={n <= (hover || myRate) ? "on" : ""}
              onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(0)} onClick={() => rate(n)}>★</button>
          ))}
        </div>
      </div>
      <div className="d-rate-info">
        {myRate > 0 && <>Ваша оцінка: <b>{myRate}</b> · </>}
        {rating?.count > 0 ? <>Оцінка користувачів: <b>{rating.average}</b> ({rating.count})</> : "Оцінок користувачів поки немає"}
        {myRate > 0 && <> · <button type="button" className="d-rate-clear" onClick={clearRate}>Скинути</button></>}
        {rateMsg && <span className="error"> {rateMsg}</span>}
      </div>

      <section className="md-chapters">
        <div className="md-chapters-head">
          <h2 className="section-title">Розділи ({m.chapterList.length})</h2>
          {m.chapterList.length > 1 && (
            <button type="button" className="btn-ghost" onClick={() => setDesc((v) => !v)}>
              {desc ? "Спочатку старі ↑" : "Спочатку нові ↓"}
            </button>
          )}
        </div>
        {m.chapterList.length > 0 && (
          <div className="md-list">
            {list.map((c) => (
              <button key={c.id} type="button" className={`md-ch${c.id === cur ? " on" : ""}`}
                onClick={() => { openChapter(c.id); document.getElementById("reader")?.scrollIntoView({ behavior: "smooth" }); }}>
                <span className="md-ch-n">{chLabel(c)}</span>
                {c.title && c.number != null && <span className="md-ch-t">{c.title}</span>}
                <span className="md-ch-l">{c.language === "uk" ? "UA" : c.language ? c.language.toUpperCase() : ""}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <Comments mangaId={m.id} />
    </div>
  );
}
