import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { api } from "../api";
import { useLang } from "../i18n/LangContext";
import "../styles/comments.css";

const fmt = (d) => new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

// Тип запису в історії: підпис і сторінка, на яку веде назва
const KIND = {
  anime: { label: "Аніме", href: (id) => `/anime/${id}` },
  manga: { label: "Манга", href: (id) => `/manga/${id}` },
};
// «Серія 5 · дата» для аніме, «Розділ 12 · дата» для манги
const lastPart = (h) => {
  if (h.kind === "manga") return h.chapter != null ? `Розділ ${h.chapter} · ` : "";
  return h.episode != null ? `Серія ${h.episode} · ` : "";
};

export default function History() {
  const { user, loading } = useAuth();
  const { tr } = useLang();
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    api.getHistory().then(setItems).catch((e) => setError(e.message));
  }, [user?.id]);

  if (loading) return <div className="state">Завантаження…</div>;
  if (!user) return <Navigate to="/login" replace />;

  const clear = async () => {
    if (!window.confirm(tr("Очистити всю історію?"))) return;
    try { await api.clearHistory(); setItems([]); } catch (e) { setError(e.message); }
  };
  const remove = async (h) => {
    try {
      if (h.kind === "manga") await api.removeMangaHistory(h.id); else await api.removeHistory(h.id);
      setItems((l) => l.filter((x) => !(x.kind === h.kind && x.id === h.id)));
    } catch (e) { setError(e.message); }
  };

  return (
    <div>
      <h1 className="page-title">Історія</h1>
      {error && <div className="error">{error}</div>}
      {!items && !error && <div className="state">Завантаження…</div>}
      {items?.length === 0 && (
        <div className="state">Історія порожня. <Link to="/anime" className="link">До аніме</Link> · <Link to="/manga" className="link">До манги</Link></div>
      )}
      {items?.length > 0 && (
        <>
          <div className="hs-actions"><button type="button" className="btn" onClick={clear}>Очистити історію</button></div>
          <div className="hs-list">
            {items.map((h) => {
              const kind = KIND[h.kind] ?? KIND.anime;
              const href = kind.href(h.id);
              return (
                <div key={`${h.kind}-${h.id}`} className="hs-item">
                  <Link to={href} className="hs-poster">{h.coverImageUrl && <img src={h.coverImageUrl} alt="" loading="lazy" />}</Link>
                  <div className="hs-info">
                    <span className={`hs-kind ${h.kind === "manga" ? "manga" : "anime"}`}>{kind.label}</span>
                    <Link to={href}><b data-notranslate>{h.title}</b></Link>
                    <span className="muted small">{lastPart(h) + fmt(h.viewedAt)}</span>
                  </div>
                  <button type="button" className="cm-link del" onClick={() => remove(h)}>Видалити</button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
