import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { api } from "../api";
import Avatar from "../components/Avatar";
import { useLang } from "../i18n/LangContext";
import "../styles/profile.css";
import "../styles/comments.css";

const fmt = (d) => new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function MyComments() {
  const { user, loading } = useAuth();
  const { tr } = useLang();
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    api.myComments().then(setItems).catch((e) => setError(e.message));
  }, [user?.id]);

  if (loading) return <div className="state">Завантаження…</div>;
  if (!user) return <Navigate to="/login" replace />;

  // Коментар може бути до аніме, манги або новини (kind); id у них нумеруються окремо
  const kindOf = (c) => c.kind ?? "anime";
  const href = (c) => (kindOf(c) === "manga" ? `/manga/${c.mangaId}` : kindOf(c) === "news" ? `/articles/${c.newsId}` : `/anime/${c.animeId}`);
  const title = (c) => (kindOf(c) === "manga" ? c.mangaTitle ?? `Манга #${c.mangaId}`
    : kindOf(c) === "news" ? c.newsTitle ?? `Матеріал #${c.newsId}` : c.animeTitle ?? `Аніме #${c.animeId}`);
  const KIND_TAG = { manga: " · манга", news: " · стаття" };

  const remove = async (c) => {
    if (!window.confirm(tr("Видалити коментар?"))) return;
    try {
      const k = kindOf(c);
      await (k === "manga" ? api.deleteMangaComment(c.id) : k === "news" ? api.deleteNewsComment(c.id) : api.deleteComment(c.id));
      setItems((list) => list.filter((x) => !(kindOf(x) === k && (x.id === c.id || x.parentId === c.id))));
    } catch (e) { setError(e.message); }
  };

  return (
    <div>
      <h1 className="page-title">Мої коментарі</h1>
      <section className="mc-card">
        {error && <div className="error">{error}</div>}
        {!items && !error && <div className="muted">Завантаження…</div>}
        {items?.length === 0 && <div className="muted">Ви ще не залишали коментарів. <Link to="/anime" className="link">До каталогу</Link></div>}
        {items?.map((c) => (
          <div key={`${c.kind ?? "anime"}-${c.id}`} className="mc-item">
            <div className="mc-film">
              <Link to={href(c)} className="link">{title(c)}</Link>
              {KIND_TAG[kindOf(c)] && <span className="mc-reply-tag">{KIND_TAG[kindOf(c)]}</span>}
              {c.parentId && <span className="mc-reply-tag"> · відповідь</span>}
            </div>
            <div className="mc-body">
              <Avatar url={user.avatarUrl} name={user.username} size={64} status={user.status} />
              <div className="mc-main">
                <div className="mc-meta"><span>{c.username}</span><span>{fmt(c.createdAt)}</span></div>
                <div className="mc-text" data-notranslate>{c.text}</div>
                <div className="mc-reply">
                  <span className="cm-like on">♥ <span>{c.likes}</span></span>
                  <Link to={href(c)} className="cm-link">Перейти до обговорення</Link>
                  <button type="button" className="cm-link del" onClick={() => remove(c)}>Видалити</button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
