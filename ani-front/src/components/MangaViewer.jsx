import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, assetUrl } from "../api";
import "../styles/manga.css";

const label = (c) => (c.demo ? `Демо-розділ ${c.number}` : c.number != null ? `Розділ ${c.number}` : c.title || "Розділ");

// Читалка прямо на сторінці манги (як плеєр у аніме): вибір розділу, сторінки підвантажуються тут же
export default function MangaViewer({ mangaId, chapters, chapterId, onChapter }) {
  const [ch, setCh] = useState(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const [fails, setFails] = useState(0); // скільки сторінок не завантажилось
  const [mode, setMode] = useState(() => localStorage.getItem("readerMode") || "scroll");
  const [page, setPage] = useState(0);
  const box = useRef(null);

  useEffect(() => {
    let active = true;
    setCh(null); setError(""); setPage(0); setFails(0);
    api.getMangaChapter(chapterId)
      .then((d) => { if (active) { setCh(d); box.current?.scrollTo({ top: 0 }); } })
      .catch((e) => active && setError(e.message));
    return () => { active = false; };
  }, [chapterId, tries]);

  const idx = chapters.findIndex((c) => c.id === chapterId);
  const prevId = idx > 0 ? chapters[idx - 1].id : null;
  const nextId = idx >= 0 && idx < chapters.length - 1 ? chapters[idx + 1].id : null;
  const total = ch?.pages.length ?? 0;

  const pageSrc = (u) => assetUrl(u) + (tries && u.startsWith("/") ? `?r=${tries}` : "");
  const chooseMode = (m) => { setMode(m); localStorage.setItem("readerMode", m); setPage(0); };
  const turn = useCallback((d) => {
    const next = page + d;
    if (next < 0) { if (prevId) onChapter(prevId); }
    else if (next >= total) { if (nextId) onChapter(nextId); }
    else { setPage(next); box.current?.scrollTo({ top: 0 }); }
  }, [page, total, prevId, nextId, onChapter]);

  const onKey = (e) => {
    if (e.target.tagName === "SELECT") return;
    if (mode === "paged") {
      if (e.key === "ArrowRight") { e.preventDefault(); turn(1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); turn(-1); }
    }
  };

  return (
    <section className="mv" id="reader" tabIndex={0} onKeyDown={onKey}>
      <div className="mv-bar">
        <div className="rd-nav">
          <button type="button" className="btn-ghost" disabled={!prevId} onClick={() => onChapter(prevId)}>‹ Попередній</button>
          <select value={chapterId} onChange={(e) => onChapter(Number(e.target.value))} aria-label="Розділ">
            {chapters.map((c) => <option key={c.id} value={c.id}>{label(c)}{c.language && !c.demo ? ` · ${c.language === "uk" ? "UA" : c.language.toUpperCase()}` : ""}</option>)}
          </select>
          <button type="button" className="btn-ghost" disabled={!nextId} onClick={() => onChapter(nextId)}>Наступний ›</button>
        </div>
        <div className="rd-modes">
          <button type="button" className={mode === "scroll" ? "on" : ""} onClick={() => chooseMode("scroll")}>Стрічка</button>
          <button type="button" className={mode === "paged" ? "on" : ""} onClick={() => chooseMode("paged")}>По сторінках</button>
        </div>
        <Link className="btn-ghost" to={`/manga/${mangaId}/chapter/${chapterId}`}>На всю сторінку ⤢</Link>
      </div>

      <div className="mv-screen" ref={box}>
        {error && (
          <div className="mv-msg">
            <p>{error}</p>
            <button type="button" className="btn" onClick={() => setTries((t) => t + 1)}>Спробувати ще раз</button>
          </div>
        )}
        {!error && !ch && <div className="mv-msg">Завантаження сторінок…</div>}
        {fails >= 2 && (
          <div className="mv-fail" role="alert">
            Сторінки не завантажуються. Якщо розділ із MangaDex, перевірте, що бекенд запущений і mangadex.org відкривається з цього комп’ютера.{" "}
            <button type="button" className="btn-ghost" onClick={() => { setFails(0); setTries((t) => t + 1); }}>Спробувати ще раз</button>{" "}
            {ch?.pages?.[0]?.startsWith("/") && <a className="btn-ghost" href={assetUrl(ch.pages[0])} target="_blank" rel="noopener noreferrer">Показати причину ↗</a>}
          </div>
        )}
        {ch && total === 0 && <div className="mv-msg">У цьому розділі немає сторінок.</div>}

        {ch && total > 0 && mode === "scroll" && (
          <div className="mv-pages">
            {ch.pages.map((src, i) => (
              <img key={`${src}-${tries}`} src={pageSrc(src)} alt={`Сторінка ${i + 1}`} loading={i < 3 ? "eager" : "lazy"} referrerPolicy="no-referrer" onError={() => setFails((f) => f + 1)} />
            ))}
            <div className="mv-end">
              {nextId
                ? <button type="button" className="btn" onClick={() => onChapter(nextId)}>Наступний розділ →</button>
                : <span>Це останній доступний розділ.</span>}
            </div>
          </div>
        )}

        {ch && total > 0 && mode === "paged" && (
          <div className="mv-single">
            <img key={`${page}-${tries}`} src={pageSrc(ch.pages[page])} alt={`Сторінка ${page + 1}`} onClick={() => turn(1)} referrerPolicy="no-referrer" onError={() => setFails((f) => f + 1)} />
            <div className="rd-pager">
              <button type="button" className="btn-ghost" onClick={() => turn(-1)}>‹</button>
              <span>{page + 1} / {total}</span>
              <button type="button" className="btn-ghost" onClick={() => turn(1)}>›</button>
            </div>
          </div>
        )}
      </div>
      {ch && <div className="mv-foot">{ch.mangaTitle} — {label(ch)}{ch.title && ch.number != null ? `: ${ch.title}` : ""}{total ? ` · ${total} стор.` : ""}
        {ch.source && <> · Джерело: <a href={ch.source.url} target="_blank" rel="noopener noreferrer">{ch.source.name} ↗</a>{ch.source.group ? ` · Переклад: ${ch.source.group}` : ""}</>}</div>}
    </section>
  );
}
