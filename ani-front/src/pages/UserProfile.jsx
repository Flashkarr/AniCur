import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import Avatar from "../components/Avatar";
import { statusOf } from "../status";
import "../styles/profile.css";
import "../styles/comments.css";
import "../styles/news.css";

const fmt = (d, time) => (d ? new Date(d)[time ? "toLocaleString" : "toLocaleDateString"]("uk-UA") : "—");

// Профіль іншого користувача (тільки перегляд)
export default function UserProfile() {
  const { id } = useParams();
  const { user: me } = useAuth();
  const [u, setU] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setU(null);
    setError("");
    api.getUser(id).then(setU).catch((e) => setError(e.message));
  }, [id]);

  if (me && String(me.id) === String(id)) return <Navigate to="/profile" replace />;
  if (error) return <div className="state error">{error} <Link to="/" className="link">На головну</Link></div>;
  if (!u) return <div className="state">Завантаження…</div>;
  const st = statusOf(u.status);

  return (
    <div>
      <h1 className="page-title">Профіль</h1>
      <section className="pf-card">
        <div className="pf-top">
          <div>
            <Avatar url={u.avatarUrl} name={u.username} size={160} status={u.status} />
            <div className="pf-online" style={{ justifyContent: "center" }}><i style={{ background: st.color }} /> {st.label}</div>
          </div>
          <div className="pf-info">
            <h2>Ім’я користувача: {u.username}</h2>
            <div>Дата реєстрації: {fmt(u.createdAt)}</div>
            <div>Заходил(а): {fmt(u.lastSeenAt, true)}</div>
            <div>Область: {u.city || "—"}</div>
            <div>Коментарів: {u.commentsCount}</div>
            {(u.role === "Admin" || u.role === "Moderator") && (
              <div>Роль: <span className={`role-chip ${u.role}`}>{u.role === "Admin" ? "Адміністратор" : "Модератор"}</span></div>
            )}
          </div>
        </div>
        <div className="pf-label">О собі:</div>
        <div className="pf-about" data-notranslate>{u.about}</div>
      </section>
    </div>
  );
}
