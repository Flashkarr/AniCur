import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { api } from "../api";
import Avatar from "../components/Avatar";
import { STATUSES } from "../status";
import { usePageSwitch, plainClick } from "../usePageSwitch";
import "../styles/profile.css";
import "../styles/comments.css";
import "../styles/news.css";

const fmtDate = (d, time) => (d ? new Date(d)[time ? "toLocaleString" : "toLocaleDateString"]("uk-UA") : "—");

export default function Profile() {
  const { user, loading, setUser } = useAuth();
  const { leaving, go } = usePageSwitch();
  if (loading) return <div className="state">Завантаження…</div>;
  if (!user) return <Navigate to="/login" replace />;

  const changeStatus = async (key) => {
    try { setUser(await api.setStatus(key)); } catch { /* не збережено */ }
  };

  return (
    <div className={`page-swap${leaving ? " out" : ""}`}>
      <h1 className="page-title">Профіль</h1>
      <section className="pf-card">
        <div className="pf-top">
          <div>
            <Avatar url={user.avatarUrl} name={user.username} size={160} status={user.status} />
            <div className="status-hint muted small">Статус:</div>
            <div className="status-pick">
              {STATUSES.map((s) => (
                <button key={s.key} type="button" className={user.status === s.key ? "on" : ""} onClick={() => changeStatus(s.key)}>
                  <i style={{ background: s.color }} />{s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="pf-info">
            <h2>Ім’я користувача: {user.username}</h2>
            <div>Дата реєстрації: {fmtDate(user.createdAt)}</div>
            <div>Заходил(а): {fmtDate(user.lastSeenAt, true)}</div>
            <div>Область: {user.city || "—"}</div>
            <div>Коментарів: <Link to="/comments" className="link">{user.commentsCount ?? 0}</Link></div>
            {(user.role === "Admin" || user.role === "Moderator") && (
              <div>Роль: <span className={`role-chip ${user.role}`}>{user.role === "Admin" ? "Адміністратор" : "Модератор"}</span></div>
            )}
          </div>
        </div>
        <div className="pf-label">О собі:</div>
        <div className="pf-about" data-notranslate>{user.about}</div>
        <div className="pf-actions"><Link to="/profile/edit" className={`pf-btn${leaving ? " pf-flash" : ""}`} onClick={(e) => { if (!plainClick(e)) return; e.preventDefault(); go("/profile/edit"); }}>Редагувати профіль</Link></div>
      </section>
    </div>
  );
}
