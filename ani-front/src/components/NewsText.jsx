import { useMemo } from "react";

// Текст статті: порожній рядок — новий абзац, «## Заголовок» — підзаголовок, рядки з «- » — список.
// Це звичайний текст без HTML, тому в ньому не може бути шкідливого коду.
function parse(text) {
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) { blocks.push({ type: "p", text: para.join("\n") }); para = []; } };
  const flushList = () => { if (list) { blocks.push({ type: "ul", items: list }); list = null; } };
  for (const raw of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    const h = line.match(/^#{1,3}\s+(.+)$/);
    if (h) { flushPara(); flushList(); blocks.push({ type: "h", text: h[1] }); continue; }
    const li = line.match(/^[-*•]\s+(.+)$/);
    if (li) { flushPara(); (list ??= []).push(li[1]); continue; }
    flushList();
    para.push(line);
  }
  flushPara(); flushList();
  return blocks;
}

export default function NewsText({ text }) {
  const blocks = useMemo(() => parse(text), [text]);
  return (
    <div className="nt" data-notranslate>
      {blocks.map((b, i) => b.type === "h" ? <h3 key={i}>{b.text}</h3>
        : b.type === "ul" ? <ul key={i}>{b.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
        : <p key={i}>{b.text}</p>)}
    </div>
  );
}
