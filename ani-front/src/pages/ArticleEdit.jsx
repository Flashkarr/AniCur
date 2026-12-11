import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, assetUrl } from "../api";
import { useAuth } from "../AuthContext";
import { useAuthModal } from "../AuthModalContext";
import { isStaff } from "../news";
import "../styles/news.css";

const EMPTY = { category: "article", title: "", subtitle: "", content: "", coverUrl: "" };

// Створення та редагування новини чи статті. Матеріал користувача перевіряє адміністрація, модератор і адмін публікують одразу.
export default function ArticleEdit() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { open: openAuth } = useAuthModal();
  const staff = isStaff(user);
  const [form, setForm] = useState(EMPTY);
  const [ready, setReady] = useState(!editing);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!editing || !user) return;
    let on = true;
    api.getNewsItem(id).then((p) => {
      if (!on) return;
      if (!p.canEdit) { setError("Цей матеріал вам редагувати не можна."); return; }
      setForm({ category: p.category, title: p.title, subtitle: p.subtitle ?? "", content: p.content, coverUrl: p.coverUrl ?? "" });
      setReady(true);
    }).catch((e) => on && setError(e.message));
    return () => { on = false; };
  }, [editing, id, user?.id]);

  if (loading) return <div className="state">Завантаження…</div>;
  if (!user) {
    return (
      <div className="state">
        Щоб написати статтю, <button type="button" className="link auth-link" onClick={() => openAuth("login")}>увійдіть</button> або{" "}
        <button type="button" className="link auth-link" onClick={() => openAuth("register")}>зареєструйтесь</button>.
      </div>
    );
  }
  if (error && !ready) return <div className="state error">{error} <Link to="/articles" className="link">До статей</Link></div>;
  if (!ready) return <div className="state">Завантаження…</div>;

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const categories = staff ? [["site", "Новини сайту"], ["anime", "Новини аніме"], ["article", "Стаття"]] : [["anime", "Новини аніме"], ["article", "Стаття"]];

  const upload = async (file) => {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const r = await api.uploadNewsCover(file);
      setForm((f) => ({ ...f, coverUrl: r.url }));
    } catch (e) { setError(e.message); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const data = { category: form.category, title: form.title, subtitle: form.subtitle, content: form.content, coverUrl: form.coverUrl };
    try {
      const r = editing ? await api.updateNews(id, data) : await api.createNews(data);
      if (r.status === "published") navigate(`/articles/${r.id}`, { replace: true });
      else navigate("/articles/mine", { replace: true, state: { sent: true } });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="nf">
      <Link to={editing ? `/articles/${id}` : "/articles"} className="back">← Назад</Link>
      <h1 className="page-title">{editing ? "Редагування матеріалу" : staff ? "Нова новина або стаття" : "Написати статтю"}</h1>

      <form className="nf-card" onSubmit={submit}>
        <label>Тип матеріалу
          <select className="select" value={form.category} onChange={set("category")}>
            {categories.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>Заголовок
          <input className="input" required minLength={5} maxLength={200} value={form.title} onChange={set("title")} placeholder="Коротко і зрозуміло" />
        </label>
        <label>Підзаголовок (необов’язково)
          <input className="input" maxLength={300} value={form.subtitle} onChange={set("subtitle")} placeholder="Одне речення про головне" />
        </label>

        <div className="nf-field">
          <span>Обкладинка (необов’язково)</span>
          <div className="nf-cover">
            <div className="nf-preview">{form.coverUrl ? <img src={assetUrl(form.coverUrl)} alt="" /> : <span>Без обкладинки</span>}</div>
            <div className="nf-cover-side">
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => upload(e.target.files?.[0])} disabled={uploading} />
              <small>JPEG, PNG або WebP до 3 МБ. Краще горизонтальне зображення.</small>
              <input className="input" value={form.coverUrl} onChange={set("coverUrl")} placeholder="або вставте HTTPS-посилання на зображення" maxLength={500} />
              {form.coverUrl && <button type="button" className="btn-ghost" onClick={() => setForm((f) => ({ ...f, coverUrl: "" }))}>Прибрати обкладинку</button>}
              {uploading && <small role="status">Завантаження…</small>}
            </div>
          </div>
        </div>

        <label>Текст
          <textarea className="input nf-text" required minLength={30} maxLength={20000} rows={14} value={form.content} onChange={set("content")}
            placeholder="Напишіть текст тут…" />
          <small>{`${form.content.length} / 20000`}</small>
          <small className="nf-review">
            {staff
              ? "Матеріал буде опубліковано одразу, без перевірки."
              : "Ця стаття буде перевірена адміністрацією сайту перед публікацією. Результат ви побачите в розділі «Мої матеріали»."}
          </small>
        </label>

        {error && <div className="error" role="alert">{error}</div>}
        <div className="nf-row">
          <button className="btn" disabled={busy || uploading}>{editing ? "Зберегти" : staff ? "Опублікувати" : "Надіслати"}</button>
          <Link to={editing ? `/articles/${id}` : "/articles"} className="btn-ghost">Скасувати</Link>
        </div>
      </form>
    </div>
  );
}
