import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, assetUrl } from "../api";
import { useAuth } from "../AuthContext";
import "../styles/manga.css";

// Рідер манги: режим «стрічка» (прокрутка вниз) або «по сторінках» (←/→)
export default function MangaReader() {
  const { id, chapterId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [ch, setCh] = useState(null);
  const [siblings, setSiblings] = useState([]);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(() => localStorage.getItem("readerMode") || "scroll");
  const [page, setPage] = useState(0);

  useEffect(() => {
    let active = true;
    setCh(null); setError(""); setPage(0);
    api.getMangaChapter(chapterId).then((d) => { if (active) { setCh(d); window.scrollTo({ top: 0 }); } })
      .catch((e) => active && setError(e.message));
    return () => { active = false; };
  }, [chapterId]);

  useEffect(() => {
    let active = true;
    api.getMangaItem(id).then((d) => active && setSiblings(d.chapterList)).catch(() => {});
    return () => { active = false; };
  }, [id]);

  // Історія читання: запам'ятовуємо мангу й розділ, який відкрито (лише для користувачів, що увійшли)
  useEffect(() => {
    if (!user || !ch) return undefined;
    const t = setTimeout(() => { api.addMangaHistory(id, ch.number ?? null).catch(() => {}); }, 500);
    return () => clearTimeout(t);
  }, [user?.id, id, ch?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback((cid) => cid && navigate(`/manga/${id}/chapter/${cid}`), [id, navigate]);
  const chooseMode = (m) => { setMode(m); localStorage.setItem("readerMode", m); setPage(0); };

  const total = ch?.pages.length ?? 0;
  const turn = useCallback((d) => {
    if (!ch) return;
    const next = page + d;
    if (next < 0) open(ch.prevId);
    else if (next >= total) open(ch.nextId);
    else { setPage(next); window.scrollTo({ top: 0 }); }
  }, [ch, page, total, open]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === "SELECT" || e.target.tagName === "INPUT") return;
      if (mode === "paged") {
        if (e.key === "ArrowRight") turn(1);
        if (e.key === "ArrowLeft") turn(-1);
      } else {
        if (e.key === "ArrowRight" && ch?.nextId) open(ch.nextId);
        if (e.key === "ArrowLeft" && ch?.prevId) open(ch.prevId);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mode, turn, ch, open]);

  if (error) return <div className="state error">{error} <Link to={`/manga/${id}`} className="link">До манги</Link></div>;
  if (!ch) return <div className="state">Завантаження розділу…</div>;

  const label = ch.demo ? `Демо-розділ ${ch.number}` : ch.number != null ? `Розділ ${ch.number}` : ch.title || "Розділ";
  const Bar = (
    <div className="rd-bar">
      <Link to={`/manga/${id}`} className="btn-ghost">← До манги</Link>
      <div className="rd-nav">
        <button type="button" className="btn-ghost" disabled={!ch.prevId} onClick={() => open(ch.prevId)}>‹ Попередній</button>
        <select value={ch.id} onChange={(e) => open(Number(e.target.value))} aria-label="Розділ">
          {(siblings.length ? siblings : [ch]).map((c) => (
            <option key={c.id} value={c.id}>{c.demo ? `Демо-розділ ${c.number}` : c.number != null ? `Розділ ${c.number}` : c.title || "Розділ"}</option>
          ))}
        </select>
        <button type="button" className="btn-ghost" disabled={!ch.nextId} onClick={() => open(ch.nextId)}>Наступний ›</button>
      </div>
      <div className="rd-modes">
        <button type="button" className={mode === "scroll" ? "on" : ""} onClick={() => chooseMode("scroll")}>Стрічка</button>
        <button type="button" className={mode === "paged" ? "on" : ""} onClick={() => chooseMode("paged")}>По сторінках</button>
      </div>
    </div>
  );

  return (
    <div className="rd">
      <h1 className="rd-title">{ch.mangaTitle} <span>— {label}{ch.title && ch.number != null ? `: ${ch.title}` : ""}</span></h1>
      {Bar}
      {total === 0 && <div className="state">У цьому розділі немає сторінок.</div>}

      {mode === "scroll" ? (
        <div className="rd-pages">
          {ch.pages.map((src, i) => <img key={src} src={assetUrl(src)} alt={`Сторінка ${i + 1}`} loading={i < 3 ? "eager" : "lazy"} referrerPolicy="no-referrer" />)}
        </div>
      ) : total > 0 && (
        <div className="rd-single">
          <img src={assetUrl(ch.pages[page])} alt={`Сторінка ${page + 1}`} onClick={() => turn(1)} referrerPolicy="no-referrer" />
          <div className="rd-pager">
            <button type="button" className="btn-ghost" onClick={() => turn(-1)}>‹</button>
            <span>{page + 1} / {total}</span>
            <button type="button" className="btn-ghost" onClick={() => turn(1)}>›</button>
          </div>
        </div>
      )}

      {ch.source && (
        <div className="rd-source">Джерело: <a href={ch.source.url} target="_blank" rel="noopener noreferrer">{ch.source.name} ↗</a>{ch.source.group ? ` · Переклад: ${ch.source.group}` : ""}</div>
      )}
      <div className="rd-end">
        {ch.nextId
          ? <button type="button" className="btn" onClick={() => open(ch.nextId)}>Наступний розділ →</button>
          : <div className="state">Це останній доступний розділ. <Link to={`/manga/${id}`} className="link">До списку розділів</Link></div>}
      </div>
      {Bar}
    </div>
  );
}
