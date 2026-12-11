import { useEffect, useState } from "react";
import { useAuth } from "../AuthContext";
import { useAuthModal } from "../AuthModalContext";
import { PRIVACY } from "../privacyText";
import "../styles/auth.css";

const errText = (err) => (err.message === "Failed to fetch" ? "Бекенд недоступний." : err.message);

export function PrivacyText() {
  return (
    <div className="privacy">
      <h2>{PRIVACY[0][0]}</h2>
      {PRIVACY.slice(1).map(([uk]) => <p key={uk}>{uk}</p>)}
    </div>
  );
}

export default function AuthModal() {
  const { mode, setMode, close } = useAuthModal();
  const { login, register } = useAuth();
  const [f, setF] = useState({ login: "", password: "", username: "", email: "", reg: "", repeat: "", agree: false, code: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [codeSent, setCodeSent] = useState(false);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const go = (m) => { setError(""); setMode(m); };

  // Esc закриває вікно, а сторінка під ним не прокручується
  useEffect(() => {
    if (!mode) return;
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [mode, close]);

  if (!mode) return null;

  const submitLogin = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { await login(f.login, f.password); setF({ ...f, password: "" }); close(); }
    catch (err) { setError(errText(err)); }
    finally { setBusy(false); }
  };

  const submitRegister = async (e) => {
    e.preventDefault();
    setError("");
    if (f.reg !== f.repeat) { setError("Паролі не збігаються."); return; }
    if (!f.agree) { setError("Потрібна згода з політикою конфіденційності."); return; }
    setBusy(true);
    try { await register(f.username, f.email, f.reg); setF({ ...f, reg: "", repeat: "", agree: false }); close(); }
    catch (err) { setError(errText(err)); }
    finally { setBusy(false); }
  };

  const tall = mode === "register";

  return (
    <div className="am-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`am-dialog ${tall ? "am-tall" : "am-wide"}`} role="dialog" aria-modal="true">
        <button type="button" className="am-close" onClick={close} aria-label="Закрити">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 5l14 14M19 5L5 19" /></svg>
        </button>

        {mode === "login" && (
          <form className="am-form" onSubmit={submitLogin}>
            <h1>Вхід</h1>
            <input className="am-field" placeholder="Логін (email або ім'я)" value={f.login} onChange={set("login")} required autoFocus />
            <input className="am-field" type="password" placeholder="Пароль" value={f.password} onChange={set("password")} required />
            {error && <div className="am-error">{error}</div>}
            <button className="am-btn" disabled={busy}>{busy ? "Вхід…" : "Увійти"}</button>
            <div className="am-links">
              <button type="button" onClick={() => go("register")}>Реєстрація</button>
              <button type="button" onClick={() => go("confirm")}>Код підтвердження</button>
            </div>
          </form>
        )}

        {mode === "register" && (
          <form className="am-form" onSubmit={submitRegister}>
            <h1>Реєстрація</h1>
            <input className="am-field" placeholder="Логін" value={f.username} onChange={set("username")} required minLength={3} maxLength={50} autoFocus />
            <input className="am-field" type="email" placeholder="email" value={f.email} onChange={set("email")} required />
            <input className="am-field" type="password" placeholder="Пароль (від 8 символів)" value={f.reg} onChange={set("reg")} required minLength={8} />
            <input className="am-field" type="password" placeholder="Повторити пароль" value={f.repeat} onChange={set("repeat")} required minLength={8} />
            <label className="am-check">
              <input type="checkbox" checked={f.agree} onChange={set("agree")} />
              <span className="am-box" />
              <span>Я погоджуюсь на <a className="am-inline" href="/privacy" target="_blank" rel="noopener noreferrer">політику конфіденційності</a> сайту</span>
            </label>
            {error && <div className="am-error">{error}</div>}
            <button className="am-btn" disabled={busy}>{busy ? "Створення…" : "Реєстрація"}</button>
            <div className="am-links"><button type="button" onClick={() => go("login")}>Вже є акаунт? Увійти</button></div>
          </form>
        )}

        {mode === "confirm" && (
          <form className="am-form" onSubmit={(e) => { e.preventDefault(); setCodeSent(true); }}>
            <h1>Введіть код підтвердження</h1>
            <input className="am-field" inputMode="numeric" maxLength={6} placeholder="Код з листа" value={f.code} onChange={set("code")} required />
            {codeSent && <div className="am-note">Підтвердження пошти на сервері ще не реалізоване.</div>}
            <button className="am-btn">Підтвердити</button>
            <div className="am-links"><button type="button" onClick={() => go("login")}>← Назад</button></div>
          </form>
        )}

      </div>
    </div>
  );
}
