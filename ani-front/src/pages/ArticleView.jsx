import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, assetUrl } from "../api";
import { useAuth } from "../AuthContext";
import { useLang } from "../i18n/LangContext";
import Avatar from "../components/Avatar";
import Comments from "../components/Comments";
import NewsText from "../components/NewsText";
import { ChatIcon, EyeIcon } from "../components/NewsIcons";
import { STATUS, TAG, fmtDate } from "../news";
import "../styles/news.css";

const ROLE = { Admin: "Адміністратор", Moderator: "Модератор" };

// Одна новина або стаття
export default function ArticleView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { lang, tr } = useLang();
  const [post, setPost] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let on = true;
    setPost(null);
    setError("");
    api.getNewsItem(id).then((p) => on && setPost(p)).catch((e) => on && setError(e.message));
    return () => { on = false; };
  }, [id, user?.id]);

  // Перегляд рахується один раз за сеанс браузера (лише для опублікованих)
  useEffect(() => {
    if (post?.status !== "published") return;
    const key = `nviewed:${id}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* без захисту */ }
    api.registerNewsView(id).catch(() => {});
  }, [id, post?.status]);

  const remove = async () => {
    if (!window.confirm(tr("Видалити цей матеріал разом із коментарями?"))) return;
    setBusy(true);
    try {
      await api.deleteNews(id);
      navigate(post.status === "published" ? "/articles" : "/articles/mine", { replace: true });
    } catch (e) { setError(e.message); setBusy(false); }
  };

  if (error) return <div className="state error">{error} <Link to="/articles" className="link">До статей</Link></div>;
  if (!post) return <div className="state">Завантаження…</div>;

  return (
    <div className="na">
      <Link to="/articles" className="back">← Статті</Link>

      {post.status === "pending" && <div className="na-status pending" role="status">Цей матеріал на перевірці. Його бачите лише ви та модератори.</div>}
      {post.status === "rejected" && (
        <div className="na-status rejected" role="status">
          Матеріал відхилено.{post.rejectReason && <> Причина: <span data-notranslate>{post.rejectReason}</span></>}
        </div>
      )}

      <article className="na-card">
        <div className="nw-meta">
          <time dateTime={post.date}>{fmtDate(post.date, lang)}</time>
          <span className={`nw-tag ${post.category}`}>{TAG[post.category]}</span>
          {post.status !== "published" && <span className={`nm-status ${post.status}`}>{STATUS[post.status]}</span>}
          <span className="nw-count" title="Перегляди"><EyeIcon /> {post.views}</span>
          <span className="nw-count nw-count-inline" title="Коментарі"><ChatIcon /> {post.commentsCount}</span>
        </div>
        <h1 className="na-title" data-notranslate>{post.title}</h1>
        {post.subtitle && <p className="na-sub" data-notranslate>{post.subtitle}</p>}
        {post.coverUrl && <img className="na-cover" src={assetUrl(post.coverUrl)} alt="" />}
        <NewsText text={post.content} />

        <footer className="na-foot">
          <Link to={`/user/${post.authorId}`} className="na-author">
            <Avatar url={post.authorAvatarUrl} name={post.authorName} size={46} />
            <span>
              <small>Автор:</small>
              <b data-notranslate>{post.authorName}</b>
              {ROLE[post.authorRole] && <em className={`role-chip ${post.authorRole}`}>{ROLE[post.authorRole]}</em>}
            </span>
          </Link>
          {post.canEdit && (
            <div className="na-actions">
              <Link to={`/articles/${post.id}/edit`} className="btn-ghost">Редагувати</Link>
              <button type="button" className="btn-ghost danger" disabled={busy} onClick={remove}>Видалити</button>
            </div>
          )}
        </footer>
      </article>

      {post.status === "published" && <Comments newsId={post.id} />}
    </div>
  );
}
