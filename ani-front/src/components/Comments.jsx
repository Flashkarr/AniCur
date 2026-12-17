import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import Avatar from "./Avatar";
import LikeHeart from "./LikeHeart";
import { useLang } from "../i18n/LangContext";
import { useAuthModal } from "../AuthModalContext";
import "../styles/comments.css";

// Одна й та сама секція коментарів працює для аніме, манги та новин — різниця лише в запитах до API
const ANIME_API = {
  list: (id, o) => api.getComments(id, o), add: (id, t, p) => api.addComment(id, t, p),
  del: (cid) => api.deleteComment(cid), like: (cid) => api.toggleLike(cid),
};
const MANGA_API = {
  list: (id, o) => api.getMangaComments(id, o), add: (id, t, p) => api.addMangaComment(id, t, p),
  del: (cid) => api.deleteMangaComment(cid), like: (cid) => api.toggleMangaLike(cid),
};

const NEWS_API = {
  list: (id, o) => api.getNewsComments(id, o), add: (id, t, p) => api.addNewsComment(id, t, p),
  del: (cid) => api.deleteNewsComment(cid), like: (cid) => api.toggleNewsLike(cid),
};
const API_BY_KIND = { anime: ANIME_API, manga: MANGA_API, news: NEWS_API };

const SORTS = [["recent", "Нещодавні"], ["popular", "Найпопулярніші"], ["all", "Усі"]];
const fmt = (d) => new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

// Номери сторінок з "…"
function pageList(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set([1, 2, total - 1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total));
  const out = [];
  [...set].sort((a, b) => a - b).forEach((n, i, arr) => {
    if (i > 0 && n - arr[i - 1] > 1) out.push("…");
    out.push(n);
  });
  return out;
}

function Item({ c, isReply, canWrite, me, onLike, onDelete, onReply, replyOpen, replyTo, children }) {
  // Видаляти можуть автор, а також модератор і адмін
  const mine = me && (me.id === c.userId || me.role === "Admin" || me.role === "Moderator");
  return (
    <div className={`cm-item${isReply ? " reply" : ""}`}>
      <Link to={`/user/${c.userId}`}><Avatar url={c.avatarUrl} name={c.username} size={isReply ? 44 : 56} status={c.userId === me?.id ? me.status : c.status} /></Link>
      <div className="cm-main">
        <div className="cm-meta"><Link to={`/user/${c.userId}`}><b>{c.username}</b></Link><span>{fmt(c.createdAt)}</span></div>
        <div className="cm-text" data-notranslate>{c.text}</div>
        <div className="cm-actions">
          <button type="button" className="cm-link" onClick={() => onReply(replyOpen ? null : replyTo)}>Відповісти</button>
          <button type="button" className={`cm-like${c.likedByMe ? " on" : ""}`} onClick={() => onLike(c.id)} title="Подобається">
            <LikeHeart on={!!c.likedByMe} /> <span>{c.likes}</span>
          </button>
          {mine && <button type="button" className="cm-link del" onClick={() => onDelete(c.id)}>Видалити</button>}
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Comments({ animeId, mangaId, newsId }) {
  const kind = newsId != null ? "news" : mangaId != null ? "manga" : "anime";
  const id = newsId ?? mangaId ?? animeId;
  const A = API_BY_KIND[kind];
  const { user } = useAuth();
  const { tr } = useLang();
  const { open: openAuth } = useAuthModal();
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [replyId, setReplyId] = useState(null); // id коментаря, під яким відкрита форма відповіді
  const [replyText, setReplyText] = useState("");
  const topRef = useRef(null);

  const load = useCallback(() => {
    return A.list(id, { sort, page })
      .then((d) => { setData(d); setError(""); })
      .catch((e) => setError(e.message === "Failed to fetch" ? "Бекенд недоступний." : e.message));
  }, [A, id, sort, page]);

  useEffect(() => { setPage(1); setSort("recent"); setData(null); }, [id, kind]);
  useEffect(() => { load(); }, [load]);

  const send = async (e, parentId = null) => {
    e.preventDefault();
    const value = (parentId ? replyText : text).trim();
    if (!value) return;
    setBusy(true);
    setError("");
    try {
      await A.add(id, value, parentId);
      if (parentId) { setReplyText(""); setReplyId(null); } else { setText(""); setSort("recent"); setPage(1); }
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const patch = (items, id, fn) => items.map((c) => (c.id === id ? fn(c) : { ...c, replies: patch(c.replies ?? [], id, fn) }));

  const like = async (cid) => {
    if (!user) { setError("Увійдіть, щоб ставити вподобайки."); return; }
    try {
      const r = await A.like(cid);
      setData((d) => ({ ...d, items: patch(d.items, cid, (c) => ({ ...c, likes: r.likes, likedByMe: r.liked })) }));
    } catch (err) { setError(err.message); }
  };

  const remove = async (cid) => {
    if (!window.confirm(tr("Видалити коментар?"))) return;
    try { await A.del(cid); await load(); } catch (err) { setError(err.message); }
  };

  const goto = (n) => { setPage(n); topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const total = data?.totalPages ?? 0;

  const replyForm = (parentId) => (
    <form className="cm-reply-form" onSubmit={(e) => send(e, parentId)}>
      <textarea className="input" rows={2} maxLength={1000} placeholder="Ваша відповідь" value={replyText} onChange={(e) => setReplyText(e.target.value)} autoFocus />
      <div className="cm-row">
        <button className="btn" disabled={busy || !replyText.trim()}>Відповісти</button>
        <button type="button" className="cm-link" onClick={() => setReplyId(null)}>Скасувати</button>
      </div>
    </form>
  );

  const openReply = (cid) => { setReplyId(cid); setReplyText(""); };

  return (
    <>
      <div className="d-comments-bar" ref={topRef}>Коментарі{data ? ` (${data.totalCount})` : ""}</div>
      <div className="cm">
        {user ? (
          <form className="cm-new" onSubmit={(e) => send(e)}>
            <Avatar url={user.avatarUrl} name={user.username} size={56} status={user.status} />
            <div className="cm-new-main">
              <textarea className="input" rows={2} maxLength={1000} placeholder="Залиште свій коментар" value={text} onChange={(e) => setText(e.target.value)} />
              <div className="cm-row"><span className="muted small">{text.length}/1000</span><button className="btn" disabled={busy || !text.trim()}>Надіслати</button></div>
            </div>
          </form>
        ) : (
          <div className="cm-login">Щоб залишити коментар, <button type="button" className="link auth-link" onClick={() => openAuth("login")}>увійдіть</button> або <button type="button" className="link auth-link" onClick={() => openAuth("register")}>зареєструйтесь</button>.</div>
        )}

        <div className="d-sort">
          {SORTS.map(([key, label]) => (
            <button key={key} type="button" className={sort === key ? "on" : ""} onClick={() => { setSort(key); setPage(1); }}>{label}</button>
          ))}
        </div>

        {error && <div className="error">{error}</div>}
        {!data && !error && <div className="muted">Завантаження…</div>}
        {data && data.items.length === 0 && <div className="muted">Коментарів поки немає. Будьте першим!</div>}

        {data?.items.map((c) => (
          <Item key={c.id} c={c} me={user} onLike={like} onDelete={remove} onReply={setReplyId} replyOpen={replyId === c.id} replyTo={c.id}>
            {replyId === c.id && user && replyForm(c.id)}
            {replyId === c.id && !user && <div className="cm-login">Увійдіть, щоб відповісти.</div>}
            {c.replies?.map((r) => (
              <Item key={r.id} c={r} isReply me={user} onLike={like} onDelete={remove} onReply={() => openReply(c.id)} replyOpen={false} replyTo={c.id} />
            ))}
          </Item>
        ))}

        {total > 1 && (
          <nav className="cm-pages" aria-label="Сторінки коментарів">
            <button type="button" disabled={page <= 1} onClick={() => goto(page - 1)}>‹</button>
            {pageList(page, total).map((n, i) => n === "…"
              ? <span key={`d${i}`}>…</span>
              : <button key={n} type="button" className={n === page ? "on" : ""} onClick={() => goto(n)}>{n}</button>)}
            <button type="button" disabled={page >= total} onClick={() => goto(page + 1)}>›</button>
          </nav>
        )}
      </div>
    </>
  );
}
