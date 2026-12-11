import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, assetUrl } from "../api";
import { useAuth } from "../AuthContext";
import { useAuthModal } from "../AuthModalContext";
import { useLang } from "../i18n/LangContext";
import { STATUS, TAG, fmtDate } from "../news";
import "../styles/news.css";

// Мої матеріали: що перевіряється, що опубліковано, що відхилено (з причиною)
export default function MyArticles() {
  const { user, loading } = useAuth();
  const { open: openAuth } = useAuthModal();
  const { lang, tr } = useLang();
  const { state } = useLocation();
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    let on = true;
    api.myNews().then((d) => on && setItems(d)).catch((e) => on && setError(e.message));
    return () => { on = false; };
  }, [user?.id]);

  const remove = async (p) => {
    if (!window.confirm(tr("Видалити цей матеріал?"))) return;
    try {
      await api.deleteNews(p.id);
      setItems((list) => list.filter((x) => x.id !== p.id));
    } catch (e) { setError(e.message); }
  };

  if (loading) return <div className="state">Завантаження…</div>;
  if (!user) {
    return <div className="state">Щоб побачити свої матеріали, <button type="button" className="link auth-link" onClick={() => openAuth("login")}>увійдіть</button>.</div>;
  }

  return (
    <div className="nm">
      <Link to="/articles" className="back">← Статті</Link>
      <div className="page-head">
        <h1 className="page-title">Мої матеріали</h1>
        <Link to="/articles/new" className="btn">+ Написати статтю</Link>
      </div>
      {state?.sent && <div className="na-status pending" role="status">Дякуємо! Матеріал надіслано. Адміністрація перевірить його найближчим часом.</div>}
      {error && <div className="state error">{error}</div>}
      {!items && !error && <div className="state">Завантаження…</div>}
      {items?.length === 0 && <div className="state">Ви ще нічого не писали. <Link to="/articles/new" className="link">Написати статтю</Link></div>}
      <div className="nm-list">
        {items?.map((p) => (
          <article key={p.id} className="nm-item">
            <Link to={`/articles/${p.id}`} className="nm-thumb">
              {p.coverUrl ? <img src={assetUrl(p.coverUrl)} alt="" loading="lazy" /> : <div className={`nw-cover-ph ${p.category}`}><img src="/logo.png" alt="" /></div>}
            </Link>
            <div className="nm-main">
              <div className="nw-meta">
                <span className={`nm-status ${p.status}`}>{STATUS[p.status]}</span>
                <span className={`nw-tag ${p.category}`}>{TAG[p.category]}</span>
                <time dateTime={p.date}>{fmtDate(p.date, lang)}</time>
              </div>
              <h2 className="nm-title"><Link to={`/articles/${p.id}`} data-notranslate>{p.title}</Link></h2>
              {p.status === "rejected" && (
                <div className="nm-reason">
                  <div><b>Причина відхилення:</b> <span data-notranslate>{p.rejectReason || "—"}</span></div>
                  <small>Виправте матеріал і надішліть його ще раз.</small>
                </div>
              )}
            </div>
            <div className="nm-actions">
              {p.status !== "published" && <Link to={`/articles/${p.id}/edit`} className="btn-ghost">Редагувати</Link>}
              {p.status !== "published" && <button type="button" className="btn-ghost danger" onClick={() => remove(p)}>Видалити</button>}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
