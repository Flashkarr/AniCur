import { Link } from "react-router-dom";
import Stars from "./Stars";
import { fmtViews } from "../calendar";
import "../styles/card.css";
import "../styles/media.css";

// Поля без даних показуються як …
const dots = "…";

export default function AnimeCard({ anime }) {
  return (
    <Link to={`/anime/${anime.id}`} className="ac">
      <div className="ac-left">
        <div className="ac-poster">
          {anime.coverImageUrl && <img src={anime.coverImageUrl} alt="" loading="lazy" />}
          <span className="play">▶</span>
        </div>
        <div className="ac-views"><img src="/eye.png" alt="" className="eye" /><span>{fmtViews(anime.views ?? 0)}</span></div>
      </div>

      <div className="ac-right">
        <div className="ac-head">{anime.title}</div>
        <div className="ac-fields">
          <div>Дата виходу: {anime.year ?? dots}</div>
          <div>Країна: {anime.country ?? dots}</div>
          <div>Жанр: {anime.genres?.length ? anime.genres.join(", ") : dots}</div>
          <div>Вік: {anime.ageRating ?? dots}</div>
        </div>

        <div className="ac-bottom">
          <Stars rating={anime.rating ?? 0} />
          <span className="bubble" title="Коментарі">{anime.commentsCount ?? 0}</span>
        </div>
      </div>
    </Link>
  );
}
