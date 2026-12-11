import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { getBookmarks } from "../bookmarks";
import "../styles/details.css";

export default function Bookmarks() {
  const [items, setItems] = useState(null);

  useEffect(() => {
    Promise.all(getBookmarks().map((id) => api.getAnime(id).catch(() => null)))
      .then((list) => setItems(list.filter(Boolean).map((a, i) => ({ ...a, _id: getBookmarks()[i] }))));
  }, []);

  if (!items) return <div className="state">Завантаження…</div>;
  return (
    <div>
      <h1 className="page-title">Закладки</h1>
      {items.length === 0 ? (
        <div className="state">Закладок поки немає. Додайте аніме зі сторінки тайтлу.</div>
      ) : (
        <div className="d-tiles">
          {items.map((a) => (
            <Link key={a._id} to={`/anime/${a._id}`} className="d-tile">
              <div className="d-tile-poster">{a.coverImageUrl && <img src={a.coverImageUrl} alt="" loading="lazy" />}</div><b>{a.title}</b>
              <span>{a.rating != null ? `★ ${a.rating.toFixed(1)}` : "—"}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
