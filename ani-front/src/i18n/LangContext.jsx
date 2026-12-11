import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createTranslator } from "./translator";
import { EN, RULES } from "./en";

const LangContext = createContext({ lang: "uk", setLang: () => {}, tr: (s) => s });

const read = () => {
  try { return localStorage.getItem("lang") === "en" ? "en" : "uk"; } catch { return "uk"; }
};

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(read);
  const translator = useRef(null);

  useEffect(() => {
    translator.current ??= createTranslator(document.getElementById("root"), EN, RULES);
    translator.current.setLang(lang);
    document.documentElement.lang = lang === "en" ? "en" : "uk";
  }, [lang]);

  const value = useMemo(() => ({
    lang,
    setLang: (l) => { try { localStorage.setItem("lang", l); } catch { /* без збереження */ } setLangState(l); },
    // для текстів, які не потрапляють у DOM (confirm, alert)
    tr: (s) => (lang === "en" ? translator.current?.translate(s) ?? s : s),
  }), [lang]);

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useLang = () => useContext(LangContext);
