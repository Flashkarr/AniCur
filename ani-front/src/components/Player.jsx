import { useCallback, useEffect, useRef, useState } from "react";
import { assetUrl } from "../api";
import { useAuth } from "../AuthContext";
import "../styles/player.css";

// Назва серії без службового префікса: "Episode 3 - Назва" -> "Назва"; заготовка "Серія 3" назви не має
const epTitle = (e) => {
  const t = (e.title || "").trim();
  const m = t.match(/^(?:Episode|Ep\.?|Серія)\s*[\d.]+\s*(?:[-–—:.]\s*)?(.*)$/i);
  return (m ? m[1] : t).trim();
};
const epLabel = (e) => {
  if (e.number == null) return epTitle(e) || "Серія";
  const name = epTitle(e);
  return name ? `Серія ${e.number} · ${name}` : `Серія ${e.number}`;
};
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const playable = (s) => s.type === "video" || s.type === "embed";
// Назва вкладки джерела: порожня (і стара «Демо-відео») — просто «Переглядати»
const srcLabel = (s) => (!s.label || s.label === "Демо-відео" ? "Переглядати" : s.label);
const HLS_URL = "https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.mjs"; // потоки .m3u8 (HLS) підключаються тільки за потреби
const isHls = (u) => /\.m3u8(\?|#|$)/i.test(u || "");

function fmt(t) {
  if (!Number.isFinite(t)) return "0:00";
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
}

// Власний відеоплеєр сайту: відтворює файл прямо на сторінці, без переходу на сторонні сайти
// З якої секунди пропонувати «наступну серію»: коли починаються титри.
// Якщо адмін вказав початок титрів — беремо його, інакше це останні ~15% серії (від 30 с до 3 хв), для коротких відео — 20 с.
function creditsAt(duration, outroStart) {
  if (!duration) return Infinity;
  if (outroStart > 0 && outroStart < duration - 1) return outroStart;
  const tail = duration < 120 ? 20 : Math.min(180, Math.max(30, duration * 0.15));
  return Math.max(0, duration - tail);
}

function VideoPlayer({ src, resetKey, onNext, hasNext, nextLabel, autoPlay, outroStart }) {
  const wrap = useRef(null);
  const video = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [full, setFull] = useState(false);
  const [error, setError] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [showUi, setShowUi] = useState(true);
  const [ended, setEnded] = useState(false);
  const [hideNext, setHideNext] = useState(false); // користувач закрив підказку «наступна серія»
  const [count, setCount] = useState(5);
  const hideTimer = useRef(null);
  const fired = useRef(false); // «наступну серію» вже запущено (щоб не перескочити через одну)
  const [flash, setFlash] = useState(null); // короткий напис на екрані: «−10 с» / «+10 с»
  const flashTimer = useRef(null);

  // Плеєр не створюється заново при зміні серії (так не втрачається повний екран, гучність і швидкість),
  // тому стан скидається тут: при новому resetKey (id джерела) починаємо серію з нуля
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setEnded(false); setHideNext(false); setCount(5); setTime(0); setError(false); setPlaying(false); // тривалість і буфер не скидаємо: те саме відео (демо) не завантажується вдруге
  }
  const first = useRef(true);
  useEffect(() => {
    fired.current = false;
    if (first.current) { first.current = false; return; }
    const v = video.current;
    if (!v) return; // після помилки елемент створиться заново і стартує сам (autoPlay)
    if (v.currentTime > 0) v.currentTime = 0; // те саме демо-відео для різних серій
    if (autoPlay) v.play().catch(() => {}); else v.pause();
  }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Перехід на наступну серію: один раз на серію (кнопка, відлік після кінця або клавіша N)
  const goNext = useCallback(() => {
    if (fired.current || !hasNext) return;
    fired.current = true;
    onNext?.();
  }, [hasNext, onNext]);

  // HLS (.m3u8): Safari грає сам, в інших браузерах підключається hls.js
  useEffect(() => {
    const v = video.current;
    if (!v || !isHls(src)) return;
    if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = src; return; }
    let dead = false, hls;
    import(/* @vite-ignore */ HLS_URL).then((m) => {
      const Hls = m.default;
      if (dead) return;
      if (!Hls.isSupported()) { setError(true); return; }
      hls = new Hls();
      hls.loadSource(src);
      hls.attachMedia(v);
      hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) setError(true); });
    }).catch(() => setError(true));
    return () => { dead = true; hls?.destroy(); };
  }, [src]);

  // Після завершення серії: відлік 5 с і автоперехід на наступну (можна скасувати)
  useEffect(() => {
    if (!ended || !hasNext || hideNext) return;
    if (count <= 0) { goNext(); return; }
    const t = setTimeout(() => setCount((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [ended, hasNext, hideNext, count, goNext]);

  const wake = useCallback(() => {
    setShowUi(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShowUi(false), 2500);
  }, []);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {}); else v.pause();
  }, []);
  const seekBy = (d) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + d));
    setFlash({ n: Date.now(), text: d < 0 ? `⟲ ${-d} с` : `${d} с ⟳` });
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 700);
  };
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrap.current?.requestFullscreen?.();
  }, []);
  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === wrap.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Клавіші: ← / → перемотують на 10 с на всій сторінці, поки на ній є плеєр (не потрібно спершу клікати на відео).
  // Пробіл, K, F, M, N і ↑/↓ (гучність) працюють, коли фокус усередині плеєра. У полях вводу клавіші не чіпаємо.
  const onKey = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, tag = t?.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable || (tag === "INPUT" && t.type !== "range")) return;
    const inside = !!wrap.current && wrap.current.contains(t);
    const k = e.key;
    if (k === "ArrowRight") { e.preventDefault(); seekBy(10); }
    else if (k === "ArrowLeft") { e.preventDefault(); seekBy(-10); }
    else if (!inside) return;
    else if (k === " " || k === "k") { e.preventDefault(); toggle(); }
    else if (k === "ArrowUp") { e.preventDefault(); changeVolume(Math.min(1, volume + 0.1)); }
    else if (k === "ArrowDown") { e.preventDefault(); changeVolume(Math.max(0, volume - 0.1)); }
    else if (k === "f") toggleFull();
    else if (k === "m") toggleMute();
    else if (k === "n" || k === "N") goNext();
    wake();
  };
  const keyRef = useRef(onKey);
  useEffect(() => { keyRef.current = onKey; });
  useEffect(() => {
    const h = (e) => keyRef.current(e);
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  const changeVolume = (val) => {
    const v = video.current;
    setVolume(val); setMuted(val === 0);
    if (v) { v.volume = val; v.muted = val === 0; }
  };
  const toggleMute = () => {
    const v = video.current;
    const next = !muted;
    setMuted(next);
    if (v) v.muted = next;
  };
  const changeSpeed = (val) => { setSpeed(val); if (video.current) video.current.playbackRate = val; };
  const onSeek = (e) => { const v = video.current; if (v) v.currentTime = Number(e.target.value); setTime(Number(e.target.value)); };

  const onProgress = () => {
    const v = video.current;
    if (v?.buffered.length) setBuffered(v.buffered.end(v.buffered.length - 1));
  };

  if (error) {
    return <div className="pl-empty">Не вдалося завантажити відео. Перевірте, що бекенд запущений і файл існує, і спробуйте ще раз.</div>;
  }
  const pct = duration ? (time / duration) * 100 : 0;
  const bufPct = duration ? (buffered / duration) * 100 : 0;

  return (
    <div
      ref={wrap}
      className={`vp${full ? " full" : ""}${showUi || !playing ? " ui" : ""}`}
      tabIndex={0}
      onMouseMove={wake}
      onMouseLeave={() => playing && setShowUi(false)}
    >
      <video
        ref={video}
        src={isHls(src) ? undefined : src}
        preload="metadata"
        autoPlay={autoPlay}
        playsInline
        onClick={toggle}
        onDoubleClick={toggleFull}
        onPlay={() => { setPlaying(true); setEnded(false); wake(); }}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setEnded(true); setCount(5); }}
        onTimeUpdate={(e) => { setTime(e.currentTarget.currentTime); onProgress(); }}
        onLoadedMetadata={(e) => { e.currentTarget.playbackRate = speed; setDuration(e.currentTarget.duration); }}
        onProgress={onProgress}
        onWaiting={() => setWaiting(true)}
        onCanPlay={() => setWaiting(false)}
        onPlaying={() => setWaiting(false)}
        onError={() => setError(true)}
      />
      {waiting && <div className="vp-spin" />}
      {flash && <div className="vp-flash" key={flash.n} aria-hidden="true">{flash.text}</div>}
      {hasNext && !hideNext && duration > 0 && (ended || time >= creditsAt(duration, outroStart)) && (
        <div className="vp-next" role="status">
          <button type="button" className="vp-next-btn" onClick={goNext}>
            {nextLabel} →{ended ? <small> {count} с</small> : null}
          </button>
          <button type="button" className="vp-next-x" aria-label="Приховати" onClick={() => setHideNext(true)}>✕</button>
        </div>
      )}
      {!playing && !waiting && !ended && <button type="button" className="vp-big" aria-label="Відтворити" onClick={toggle}>▶</button>}

      <div className="vp-bar">
        <div className="vp-seek">
          <div className="vp-buf" style={{ width: `${bufPct}%` }} />
          <div className="vp-done" style={{ width: `${pct}%` }} />
          <input type="range" min="0" max={duration || 0} step="0.1" value={time} onChange={onSeek} aria-label="Перемотування" />
        </div>
        <div className="vp-row">
          <button type="button" onClick={toggle} aria-label={playing ? "Пауза" : "Відтворити"}>{playing ? "❚❚" : "▶"}</button>
          {hasNext && <button type="button" onClick={goNext} aria-label={nextLabel} title={`${nextLabel} (N)`}>⏭</button>}
          <button type="button" onClick={() => seekBy(-10)} title="−10 с (←)">⟲ 10</button>
          <button type="button" onClick={() => seekBy(10)} title="+10 с (→)">10 ⟳</button>
          <span className="vp-time">{fmt(time)} / {fmt(duration)}</span>
          <span className="vp-grow" />
          <button type="button" onClick={toggleMute} aria-label="Звук">{muted || volume === 0 ? "🔇" : volume < 0.5 ? "🔉" : "🔊"}</button>
          <input className="vp-vol" type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={(e) => changeVolume(Number(e.target.value))} aria-label="Гучність" />
          <select value={speed} onChange={(e) => changeSpeed(Number(e.target.value))} aria-label="Швидкість">
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
          <button type="button" onClick={toggleFull} aria-label="На весь екран">{full ? "⤡" : "⛶"}</button>
        </div>
      </div>
    </div>
  );
}

// Серія без відео на сайті: просте пояснення, без посилань на сторонні сервіси
function NoVideo({ ep, isAdmin }) {
  return (
    <div className="pl-nov">
      {ep?.thumbnail && <img className="pl-nov-bg" src={ep.thumbnail} alt="" />}
      <div className="pl-nov-body">
        <b>Відео цієї серії ще не додано на сайт</b>
        <span>{isAdmin ? "Додайте відео в адмінці: Серії та джерела." : "Зазирніть пізніше: відео з'явиться, щойно його додадуть."}</span>
      </div>
    </div>
  );
}

// Показує джерело серії: video — власний плеєр, embed — iframe, інакше — заглушка
function Viewer({ source, ep, isAdmin, onNext, hasNext, nextLabel, autoPlay, outroStart }) {
  if (source?.type === "video")
    return <VideoPlayer resetKey={source.id} src={assetUrl(source.url)} onNext={onNext} hasNext={hasNext} nextLabel={nextLabel} autoPlay={autoPlay} outroStart={outroStart} />;
  if (source?.type === "embed")
    return <iframe key={source.id} className="pl-video" src={source.url} title={srcLabel(source)}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />;
  return <NoVideo ep={ep} isAdmin={isAdmin} />;
}

// episodes: null — ще вантажиться, [] — серій немає
export default function Player({ title, episodes, index, onIndex }) {
  const { user } = useAuth();
  const [pick, setPick] = useState({ index: -1, si: 0 });
  const ep = episodes?.[index];
  const all = ep?.sources ?? [];
  const sources = all.filter(playable); // вкладки джерел: власне відео та вбудовані плеєри
  const si = pick.index === index ? Math.min(pick.si, Math.max(0, sources.length - 1)) : 0;
  const hasEpisodes = !!episodes && episodes.length > 0;
  const hasNext = !!episodes && index < episodes.length - 1;
  const [auto, setAuto] = useState(false); // після переходу на наступну серію вона стартує сама
  const goNext = () => { if (hasNext) { setAuto(true); onIndex(index + 1); } };
  const pickEpisode = (i) => { setAuto(false); onIndex(i); };
  const nextLabel = hasNext ? `Наступна серія${episodes[index + 1].number != null ? ` (${episodes[index + 1].number})` : ""}` : "";

  return (
    <section className="pl" id="player">
      <div className="pl-title">{title}{ep ? ` — ${epLabel(ep)}` : ""}</div>

      {sources.length > 1 && (
        <div className="pl-tabs">
          {sources.map((s, i) => (
            <button key={s.id} type="button" className={i === si ? "on" : ""} onClick={() => setPick({ index, si: i })}>
              {srcLabel(s)}
            </button>
          ))}
        </div>
      )}

      <div className="pl-screen">
        {episodes === null && <div className="pl-empty">Завантаження…</div>}
        {episodes && !hasEpisodes && <div className="pl-empty">Серій поки немає.</div>}
        {hasEpisodes && (
          <>
            <div className="pl-eps" role="tablist" aria-label="Серії">
              {episodes.map((e, i) => {
                const real = e.sources?.some((x) => playable(x) && !x.demo);
                const demo = !real && e.sources?.some((x) => playable(x) && x.demo);
                return (
                  <button key={e.id} type="button" role="tab" aria-selected={i === index}
                    className={`${i === index ? "on" : ""} ${real ? "ok" : demo ? "demo" : "no"}`}
                    title={real ? "Можна дивитися на сайті" : demo ? "Демо-відео" : "Відео ще не додано"} onClick={() => pickEpisode(i)}>
                    {e.number != null ? e.number : i + 1}
                  </button>
                );
              })}
            </div>
            <Viewer source={sources[si]} ep={ep} isAdmin={user?.role === "Admin"}
              onNext={goNext} hasNext={hasNext} nextLabel={nextLabel} autoPlay={auto} outroStart={ep?.outroStart} />
            <div className="pl-nav">
              <button type="button" disabled={index <= 0} onClick={() => pickEpisode(index - 1)}>← Попередня</button>
              <button type="button" disabled={!hasNext} onClick={goNext}>Наступна →</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
