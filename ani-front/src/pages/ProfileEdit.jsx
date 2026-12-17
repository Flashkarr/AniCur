import { useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { api } from "../api";
import Avatar from "../components/Avatar";
import RegionPicker from "../components/RegionPicker";
import { usePageSwitch, plainClick } from "../usePageSwitch";
import "../styles/profile.css";
import "../styles/comments.css";

// Стискаємо вибране фото до квадрата 256×256 (JPEG), щоб зберігати його як невеликий data URL
function resizeToAvatar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 256;
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      canvas.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Не вдалося прочитати зображення.")); };
    img.src = url;
  });
}

const FIELDS = [
  ["username", "Ім’я:", "ім’я", "text", 0],
  ["email", "email:", "email", "email", 0],
  ["city", "Область:", "", "text", 0],
  ["currentPassword", "Старий пароль:", "пароль", "password", 1],
  ["newPassword", "Новий пароль:", "пароль", "password", 1],
  ["repeat", "Повторити пароль:", "пароль", "password", 1],
];

export default function ProfileEdit() {
  const { user, loading, setUser } = useAuth();
  const { leaving, go } = usePageSwitch();
  const fileRef = useRef(null);
  const [form, setForm] = useState(null);
  const [avatar, setAvatar] = useState(undefined);
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [busy, setBusy] = useState(false);
  if (loading) return <div className="state">Завантаження…</div>;
  if (!user) return <Navigate to="/login" replace />;

  const f = form ?? { username: user.username, email: user.email, city: user.city ?? "", currentPassword: "", newPassword: "", repeat: "", about: user.about ?? "" };
  const set = (k) => (e) => setForm({ ...f, [k]: e.target.value });
  const preview = avatar === undefined ? user.avatarUrl : avatar || null;

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { setMsg({ text: "Оберіть файл-зображення.", ok: false }); return; }
    try { setAvatar(await resizeToAvatar(file)); setMsg({ text: "", ok: false }); }
    catch (err) { setMsg({ text: err.message, ok: false }); }
  };

  const submit = async (e) => {
    e.preventDefault();
    setMsg({ text: "", ok: false });
    if (f.newPassword && f.newPassword !== f.repeat) { setMsg({ text: "Паролі не збігаються.", ok: false }); return; }
    if (f.newPassword && !f.currentPassword) { setMsg({ text: "Вкажіть старий пароль.", ok: false }); return; }
    setBusy(true);
    try {
      const updated = await api.updateProfile({
        username: f.username, email: f.email, city: f.city, about: f.about,
        avatarData: avatar,
        currentPassword: f.currentPassword || null,
        newPassword: f.newPassword || null,
      });
      setUser(updated);
      go("/profile", "save");
    } catch (err) {
      setMsg({ text: err.message === "Failed to fetch" ? "Бекенд недоступний." : err.message, ok: false });
    } finally {
      setBusy(false);
    }
  };

  const group = (g) => FIELDS.filter((x) => x[4] === g).map(([key, label, ph, type]) => (
    <label key={key} className="pe-row">
      <span>{label}</span>
      {key === "city" ? (
        <RegionPicker value={f.city} onChange={(v) => setForm({ ...f, city: v })} />
      ) : (
      <input className="pe-input" type={type} placeholder={ph} value={f[key]} onChange={set(key)} autoComplete={type === "password" ? "new-password" : "off"} />
      )}
    </label>
  ));

  return (
    <div className={`page-swap${leaving ? " out" : ""}`}>
      <h1 className="page-title">Редагування профілю</h1>
      <form className="pe-card" onSubmit={submit}>
        <div className="pe-section">{group(0)}</div>
        <div className="pe-section">{group(1)}</div>
        <div className="pe-section pe-avatar-row">
          <Avatar url={preview} name={f.username} size={160} />
          <div className="pe-avatar-box">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} />
            <button type="button" className="pf-btn small" onClick={() => fileRef.current?.click()}>Змінити аватар</button>
            {preview && <button type="button" className="pf-btn small" onClick={() => setAvatar("")}>Видалити аватар</button>}
          </div>
        </div>
        <div className="pe-section">
          <div className="pf-label">О собі:</div>
          <textarea className="pe-input" rows={4} maxLength={1000} value={f.about} onChange={set("about")} />
          {msg.text && <div className={`pe-msg ${msg.ok ? "ok" : "error"}`}>{msg.text}</div>}
          <div className="pe-actions">
            <Link to="/profile" className="pf-btn" onClick={(e) => { if (!plainClick(e)) return; e.preventDefault(); go("/profile"); }}>Скасувати</Link>
            <button type="submit" className={`pf-btn primary${leaving === "save" ? " pf-flash" : ""}`} disabled={busy || !!leaving}>{busy ? "Збереження…" : "Зберегти"}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
