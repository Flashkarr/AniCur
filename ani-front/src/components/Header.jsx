import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { api } from "../api";
import Avatar from "./Avatar";
import LangSwitch from "./LangSwitch";
import { useAuthModal } from "../AuthModalContext";
import { STATUSES, statusOf } from "../status";
import "../styles/profile.css";

const RECENT_KEY = "recentAnime"; // ключ лишається старий, щоб не губити історію; запис тепер має kind: anime | manga
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) ?? []; } catch { return []; } };
const kindOf = (a) => a.kind ?? "anime"; // старі записи історії були лише аніме
const same = (x, y) => x.id === y.id && kindOf(x) === kindOf(y);
const saveRecent = (a) => {
  try {
    const item = { kind: kindOf(a), id: a.id, title: a.title, coverImageUrl: a.coverImageUrl, country: a.country, year: a.year };
    localStorage.setItem(RECENT_KEY, JSON.stringify([item, ...readRecent().filter((x) => !same(x, item))].slice(0, 3)));
  } catch { /* без історії пошуку */ }
};
// Результати аніме і манги приводимо до одного вигляду
const norm = (kind) => (x) => ({
  kind, id: x.id, title: x.title, coverImageUrl: kind === "manga" ? x.cover : x.coverImageUrl, country: x.country, year: x.year,
});
const SEARCH_URL = (q) => `/search?q=${encodeURIComponent(q)}`;

function Suggestion({ a, onPick }) {
  const manga = kindOf(a) === "manga";
  return (
    <Link to={manga ? `/manga/${a.id}` : `/anime/${a.id}`} className="sg-item" onClick={() => onPick(a)}>
      <div className="sg-poster">{a.coverImageUrl && <img src={a.coverImageUrl} alt="" />}</div>
      <div className="sg-text">
        <b>{a.title}</b>
        <small>
          <span className={`sg-tag${manga ? " manga" : ""}`}>{manga ? "Манга" : "Аніме"}</span>{" "}
          <span>{a.country}</span>{a.country && a.year ? ", " : ""}<span>{a.year}</span>
        </small>
      </div>
    </Link>
  );
}

export default function Header() {
  const { user, logout, setUser } = useAuth();
  const navigate = useNavigate();
  const { open: openAuth } = useAuthModal();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sgOpen, setSgOpen] = useState(false);
  const [found, setFound] = useState({ anime: [], manga: [], pending: false });
  const [recent, setRecent] = useState(readRecent);
  const menuRef = useRef(null);
  const searchRef = useRef(null);

  // Закриває меню та підказки кліком повз них
  useEffect(() => {
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpen(false);
      if (searchRef.current && !searchRef.current.contains(e.target)) setSgOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setSgOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onClick); document.removeEventListener("keydown", onKey); };
  }, []);

  // Підказки під час введення (з невеликою затримкою): і аніме, і манга. Кожен список з'являється, щойно прийшов
  useEffect(() => {
    const value = q.trim();
    if (value.length < 2) { setFound({ anime: [], manga: [], pending: false }); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      let left = 2;
      const done = () => { left -= 1; if (left === 0 && !cancelled) setFound((f) => ({ ...f, pending: false })); };
      setFound((f) => ({ ...f, pending: true }));
      api.getAnimeList({ search: value, pageSize: 4 })
        .then((d) => !cancelled && setFound((f) => ({ ...f, anime: d.items.map(norm("anime")) })))
        .catch(() => !cancelled && setFound((f) => ({ ...f, anime: [] })))
        .finally(done);
      api.getManga({ search: value, pageSize: 3 })
        .then((d) => !cancelled && setFound((f) => ({ ...f, manga: d.items.map(norm("manga")) })))
        .catch(() => !cancelled && setFound((f) => ({ ...f, manga: [] })))
        .finally(done);
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q]);

  const pick = (a) => { saveRecent(a); setRecent(readRecent()); setSgOpen(false); setQ(""); };

  const changeStatus = async (key) => {
    try { setUser(await api.setStatus(key)); } catch { /* статус не збережено */ }
  };

  const search = (e) => {
    e.preventDefault();
    setSgOpen(false);
    navigate(SEARCH_URL(q.trim()));
  };

  const list = [...found.anime, ...found.manga];
  const showPanel = sgOpen && (list.length > 0 || (q.trim().length < 2 && recent.length > 0) || q.trim().length >= 2);

  return (
    <header className="header">
      <div className="header-inner">
        <Link to="/" className="logo" aria-label="AniComfort">
          <img src="/logo.png" alt="AniComfort" className="logo-img" />
        </Link>

        <nav className="nav">
          <NavLink to="/" end className="nav-link">Головна</NavLink>
          <NavLink to="/anime" className="nav-link">Аніме</NavLink>
          <NavLink to="/manga" className="nav-link">Манга</NavLink>
          <NavLink to="/articles" className="nav-link">Статті</NavLink>
          <NavLink to="/about" className="nav-link">Про сайт</NavLink>
        </nav>

        <div className="search-wrap" ref={searchRef}>
          <form className="search" onSubmit={search}>
            <input placeholder="пошук" value={q} onChange={(e) => { setQ(e.target.value); setSgOpen(true); }} onFocus={() => setSgOpen(true)} />
            <button aria-label="Шукати">⌕</button>
          </form>
          {showPanel && (
            <div className="suggest">
              {list.map((a) => <Suggestion key={`${a.kind}-${a.id}`} a={a} onPick={pick} />)}
              {q.trim().length >= 2 && list.length === 0 && <div className="sg-empty">{found.pending ? "Шукаємо…" : "Нічого не знайдено"}</div>}
              {q.trim().length >= 2 && list.length > 0 && (
                <Link to={SEARCH_URL(q.trim())} className="sg-all" onClick={() => setSgOpen(false)}>Усі результати →</Link>
              )}
              {recent.length > 0 && (
                <>
                  <div className="sg-title">Пошук історії</div>
                  {recent.map((a) => <Suggestion key={`${kindOf(a)}-${a.id}`} a={a} onPick={pick} />)}
                </>
              )}
            </div>
          )}
        </div>

        {user ? (
          <div className="user-menu" ref={menuRef}>
            <button type="button" className="user-box" onClick={() => setOpen((o) => !o)}>
              <div>
                <div className="user-name" data-notranslate>{user.username}</div>
                <div className="user-online status-line">
                  <i style={{ background: statusOf(user.status).color }} />{statusOf(user.status).label}
                </div>
              </div>
              <Avatar url={user.avatarUrl} name={user.username} size={44} />
            </button>
            {open && (
              <div className="dropdown">
                <div className="dd-status">
                  {STATUSES.map((s) => (
                    <button key={s.key} type="button" className={user.status === s.key ? "on" : ""} onClick={() => changeStatus(s.key)}>
                      <i style={{ background: s.color }} />{s.label}
                    </button>
                  ))}
                </div>
                <div className="dd-links" onClick={() => setOpen(false)}>
                  <Link to="/profile">Профіль</Link>
                  <Link to="/comments">Мої коментарі</Link>
                  <Link to="/history">Історія</Link>
                  <Link to="/bookmarks">Закладки</Link>
                  <Link to="/articles/mine">Мої матеріали</Link>
                  {user.role === "Admin" && (
                    <a href="http://localhost:5175" target="_blank" rel="noopener noreferrer">Адмінка</a>
                  )}
                  {user.role === "Moderator" && (
                    <a href="http://localhost:5175" target="_blank" rel="noopener noreferrer">Панель модератора</a>
                  )}
                  <button type="button" onClick={() => { logout(); navigate("/"); }}>Вихід</button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="user-box">
            <button type="button" className="link auth-link" onClick={() => openAuth("login")}>вхід</button> / <button type="button" className="link auth-link" onClick={() => openAuth("register")}>реєстрація</button>
          </div>
        )}
        <LangSwitch />
      </div>
    </header>
  );
}
