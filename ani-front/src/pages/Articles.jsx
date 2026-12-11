import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, assetUrl } from "../api";
import { useAuth } from "../AuthContext";
import { useAuthModal } from "../AuthModalContext";
import { useLang } from "../i18n/LangContext";
import Pager from "../components/Pager";
import { ChatIcon, EyeIcon } from "../components/NewsIcons";
import { CATEGORIES, TAG, fmtDate, isStaff } from "../news";
import "../styles/news.css";

const PAGE_SIZE = 8;
// Сортування збігається з посиланнями у футері: /articles?sort=new | old | popular
const SORTS = [["new", "Нещодавні"], ["old", "Старі"], ["popular", "Найпопулярніші"]];

export function NewsCover({ post }) {
  return post.coverUrl
    ? <img src={assetUrl(post.coverUrl)} alt="" loading="lazy" />
    : <div className={`nw-cover-ph ${post.category}`}><img src="/logo.png" alt="" /></div>;
}

function Card({ post, lang }) {
  const href = `/articles/${post.id}`;
  return (
    <article className="nw-card">
      <div className="nw-meta">
        <time dateTime={post.date}>{fmtDate(post.date, lang)}</time>
        <span className={`nw-tag ${post.category}`}>{TAG[post.category]}</span>
        <span className="nw-count" title="Коментарі"><ChatIcon /> {post.commentsCount}</span>
      </div>
      <h2 className="nw-title"><Link to={href} data-notranslate>{post.title}</Link></h2>
      <Link to={href} className="nw-cover" aria-label={post.title}><NewsCover post={post} /></Link>
      {post.subtitle && <p className="nw-sub" data-notranslate>{post.subtitle}</p>}
      <p className="nw-excerpt" data-notranslate>{post.excerpt}</p>
      <div className="nw-foot">
        <span className="nw-author">Автор: <Link to={`/user/${post.authorId}`} data-notranslate>{post.authorName}</Link></span>
        <span className="nw-views" title="Перегляди"><EyeIcon /> {post.views}</span>
        <Link to={href} className="nw-more">Читати далі →</Link>
      </div>
    </article>
  );
}

// Сторінка «Статті»: новини сайту, новини аніме та статті, з фільтром і пагінацією
export default function Articles() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { lang } = useLang();
  const { open: openAuth } = useAuthModal();
  const navigate = useNavigate();
  const raw = params.get("category") || "";
  const category = CATEGORIES.some(([v]) => v === raw) ? raw : "";
  const rawSort = params.get("sort") || "new";
  const sort = SORTS.some(([v]) => v === rawSort) ? rawSort : "new";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [contact, setContact] = useState(null);

  useEffect(() => {
    let on = true;
    api.getNewsContact().then((c) => on && setContact(c)).catch(() => {});
    return () => { on = false; };
  }, []);

  useEffect(() => {
    let on = true;
    setData(null);
    setError("");
    api.getNews({ category, page, pageSize: PAGE_SIZE, sort })
      .then((d) => on && setData(d))
      .catch((e) => on && setError(e.message === "Failed to fetch" ? "Бекенд недоступний. Запущено dotnet run?" : e.message));
    return () => { on = false; };
  }, [category, page, sort]);

  const go = (next) => {
    const p = new URLSearchParams();
    if (next.category) p.set("category", next.category);
    if (next.sort && next.sort !== "new") p.set("sort", next.sort);
    if (next.page > 1) p.set("page", String(next.page));
    setParams(p);
  };
  const add = () => (user ? navigate("/articles/new") : openAuth("login"));

  return (
    <div className="nw">
      <div className="nw-head">
        <h1 className="page-title">Статті та новини</h1>
        {contact && (
          <p className="nw-contact">
            З питань, що стосуються новин, звертайтесь до адміністратора:{" "}
            <Link to={`/user/${contact.id}`} data-notranslate>{contact.username}</Link>
            {contact.moderators?.length > 0 && (
              <>
                {contact.moderators.length > 1 ? ", або модераторів " : ", або модератора "}
                {contact.moderators.map((m, i) => (
                  <span key={m.id}>{i > 0 && ", "}<Link to={`/user/${m.id}`} data-notranslate>{m.username}</Link></span>
                ))}
              </>
            )}
          </p>
        )}
      </div>

      <div className="nw-bar">
        <div className="nw-tabs" role="tablist" aria-label="Тип матеріалу">
          {CATEGORIES.map(([value, label]) => (
            <button key={value || "all"} type="button" role="tab" aria-selected={category === value}
              className={`nw-tab${category === value ? " on" : ""}`} onClick={() => go({ category: value, page: 1, sort })}>{label}</button>
          ))}
        </div>
        <div className="nw-actions">
          <select className="select nw-sort" value={sort} aria-label="Сортування" onChange={(e) => go({ category, page: 1, sort: e.target.value })}>
            {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {user && <Link to="/articles/mine" className="btn-ghost">Мої матеріали</Link>}
          <button type="button" className="btn" onClick={add}>{isStaff(user) ? "+ Додати новину" : "+ Написати статтю"}</button>
        </div>
      </div>

      {!data && !error && <div className="state">Завантаження…</div>}
      {error && <div className="state error">{error}</div>}
      {data && data.items.length === 0 && (
        <div className="state">Поки що тут немає матеріалів. {user ? "Напишіть першу статтю!" : ""}</div>
      )}
      {data && data.items.length > 0 && (
        <>
          <div className="nw-grid">{data.items.map((p) => <Card key={p.id} post={p} lang={lang} />)}</div>
          <Pager page={data.currentPage} total={data.totalPages} onPage={(n) => { go({ category, page: n, sort }); window.scrollTo({ top: 0 }); }} />
        </>
      )}
    </div>
  );
}
