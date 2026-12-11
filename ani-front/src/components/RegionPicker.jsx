import { useEffect, useRef, useState } from "react";
import { REGIONS, regionName } from "../regions";
import { useLang } from "../i18n/LangContext";

// Вибір області: можна вписати частину назви — список підкаже варіанти
export default function RegionPicker({ value, onChange }) {
  const { lang } = useLang();
  const [text, setText] = useState(regionName(value, lang));
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  // Підпис у полі міняється разом із мовою інтерфейсу або обраною областю
  useEffect(() => { setText(regionName(value, lang)); }, [value, lang]);

  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) { setOpen(false); setText(regionName(value, lang)); }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [value, lang]);

  const q = text.trim().toLowerCase();
  const shown = open && q && text !== regionName(value, lang)
    ? REGIONS.filter(([uk, en]) => uk.toLowerCase().includes(q) || en.toLowerCase().includes(q))
    : REGIONS;

  const pick = (uk) => { onChange(uk); setText(regionName(uk, lang)); setOpen(false); };

  return (
    <div className="region" ref={ref}>
      <input className="pe-input" value={text} placeholder="Почніть вводити назву області" autoComplete="off"
        onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }} />
      {value && <button type="button" className="region-clear" title="Очистити" aria-label="Очистити" onClick={() => { onChange(""); setText(""); }}>✕</button>}
      {open && (
        <div className="region-list">
          {shown.length === 0 && <div className="region-empty">Нічого не знайдено</div>}
          {shown.map(([uk]) => (
            <button key={uk} type="button" className={uk === value ? "on" : ""} onClick={() => pick(uk)}>{uk}</button>
          ))}
        </div>
      )}
    </div>
  );
}
