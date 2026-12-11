import { useLang } from "../i18n/LangContext";

// Перемикач мови UA / EN
export default function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <div className="lang-switch" role="group" aria-label="Мова" data-lang={lang}>
      <span className="lang-thumb" />
      <button type="button" className={lang === "uk" ? "on" : ""} onClick={() => setLang("uk")} aria-pressed={lang === "uk"}>UA</button>
      <button type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")} aria-pressed={lang === "en"}>EN</button>
    </div>
  );
}
