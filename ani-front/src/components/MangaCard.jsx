import { Link } from "react-router-dom";
import Stars from "./Stars";
import { fmtViews } from "../calendar";
import "../styles/card.css";
import "../styles/manga.css";

const dots = "…"; // поле без даних

// Картка манги — така сама, як картка аніме: постер і перегляди ліворуч, дані й зірки праворуч.
// У бульбашці — кількість коментарів (як в аніме); кількість розділів показано в рядку «Розділи».
export default function MangaCard({ m }) {
  return (
    <Link className="ac" to={`/manga/${m.id}`}>
      <div className="ac-left">
        <div className="ac-poster">
          {m.cover && <img src={m.cover} alt="" loading="lazy" />}
          <span className="play" title="Читати на сайті" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2z" /><path d="M22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z" /></svg>
          </span>
          {m.ageRating === "18+" && <span className="ac-age">18+</span>}
        </div>
        <div className="ac-views"><img src="/eye.png" alt="" className="eye" /><span>{fmtViews(m.views ?? 0)}</span></div>
      </div>
      <div className="ac-right">
        <div className="ac-head">{m.title}</div>
        <div className="ac-fields">
          <div>Дата виходу: {m.year ?? dots}</div>
          <div>Країна: {m.country ?? dots}</div>
          <div>Жанр: {m.genres?.length ? m.genres.join(", ") : dots}</div>
          <div>Вік: {m.ageRating ?? dots}</div>
          <div>Розділи: {m.chapters ?? dots}{m.volumes ? ` · Томи: ${m.volumes}` : ""}</div>
        </div>
        <div className="ac-bottom">
          <Stars rating={m.rating ?? 0} />
          <span className="bubble" title="Коментарі">{m.commentsCount ?? 0}</span>
        </div>
      </div>
    </Link>
  );
}
