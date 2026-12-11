import React, { useEffect, useState } from 'react';
import { tr } from './i18n';
import { request } from './api';

// Номер серії з імені файлу: беремо останнє число, не рахуючи 1080p, x264 тощо ("Naruto - 07 [1080p].mp4" -> 7)
const numberFromName = (name) => {
  const base = name.replace(/\.[^.]+$/, '').replace(/\b(\d{3,4}p|x26[45]|h26[45]|10bit|v\d)\b/gi, ' ');
  const m = [...base.matchAll(/(\d+(?:\.\d+)?)/g)];
  return m.length ? Number(m[m.length - 1][1]) : null;
};

// Демо-відео (Media/videos/demo.mp4) нікуди не додається саме: його обирає адмін, коли хоче перевірити плеєр
const DEMO_URL = '/media/videos/demo.mp4';
const DEFAULT_LABEL = 'Переглядати';

const blank = () => ({ title: '', number: '', thumbnail: '', outro: '', sources: [] });

// Час титрів: "1260" або "21:00" або "1:02:30" -> секунди; порожнє поле -> null (плеєр визначить сам)
const parseTime = (text) => {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const parts = t.split(':').map(Number);
  if (parts.length > 3 || parts.some(n => !Number.isFinite(n) || n < 0)) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
};
const fmtTime = (sec) => sec == null ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

// Одне посилання -> джерело серії. YouTube/Vimeo перетворюються на адресу вбудованого плеєра,
// прямі файли (mp4/webm/m3u8, /media/…) стають власним відео; будь-яке інше посилання не приймається.
function sourceFromLink(raw, label) {
  const url = raw.trim();
  let u;
  try { u = new URL(url, 'https://x.invalid'); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else { const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/); if (m) id = m[1]; }
  }
  if (id && /^[\w-]{6,}$/.test(id)) return { type: 'embed', label, url: `https://www.youtube-nocookie.com/embed/${id}` };
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = u.pathname.match(/(\d{4,})/);
    if (m) return { type: 'embed', label, url: `https://player.vimeo.com/video/${m[1]}` };
  }
  if (url.startsWith('/media/') || /\.(mp4|webm|m4v|m3u8)(\?|$)/i.test(u.pathname + u.search)) return { type: 'video', label, url };
  return null; // зовнішні сторінки не підтримуються: лише пряме відео або дозволений вбудований плеєр
}

// Рядки «посилання» або «номер посилання» -> серії. Без номера рядки йдуть підряд від початкового номера.
function parseLinks(text, first, label) {
  const items = []; const bad = [];
  let next = Number(first);
  text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach((line) => {
    const m = line.match(/^(\d+(?:\.\d+)?)\s*[:.)\-–]?\s+(\S+)$/);
    const number = m ? Number(m[1]) : next;
    const src = sourceFromLink(m ? m[2] : line, label);
    if (!src) { bad.push(line); return; }
    items.push({ number, ...src });
    next = Math.floor(number) + 1;
  });
  return { items, bad };
}

export default function EpisodeManager({ anime, token }) {
  const base = `/api/admin/anime/${anime.id}/episodes`;
  const listUrl = `/api/anime/${anime.id}/episodes?raw=true`;
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [bulk, setBulk] = useState(null); // 'files' | 'template'
  const [count, setCount] = useState(String(anime.episodes || 12));
  const [files, setFiles] = useState([]);
  const [tpl, setTpl] = useState({ type: 'video', label: DEFAULT_LABEL, url: '', from: '1', to: String(anime.episodes || 12) });
  const [progress, setProgress] = useState('');
  const [links, setLinks] = useState({ text: '', from: '1', label: DEFAULT_LABEL });
  useEffect(() => {
    const controller = new AbortController();
    request(listUrl, { signal: controller.signal }).then(setRows)
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [listUrl]);

  async function perform(action) {
    setBusy(true); setMessage(''); setError('');
    try {
      const result = await action();
      setRows(await request(listUrl));
      setForm(null); setPreview(null); setMessage(result);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) setRows(await request(listUrl).catch(() => rows));
    } finally { setBusy(false); }
  }


  // Створити порожні серії 1…N (для аніме, де AniList не дав списку серій)
  function generate() {
    const n = Math.min(2000, Math.max(1, Number(count) || 0));
    perform(async () => {
      const r = await request(`${base}/bulk`, { token, method: 'POST', data: { items: Array.from({ length: n }, (_, i) => ({ number: i + 1 })) } });
      return `Створено нових серій: ${r.created}. Усього: ${r.total}.`;
    });
  }

  // Пачка відеофайлів: номер серії береться з імені файлу, кожен файл завантажується й прив'язується до своєї серії
  const parsed = files.map(f => ({ file: f, number: numberFromName(f.name) }));
  function uploadMany() {
    const ok = parsed.filter(x => x.number != null);
    if (!ok.length) { setError('Не вдалося визначити номери серій з імен файлів.'); return; }
    perform(async () => {
      const items = [];
      for (let i = 0; i < ok.length; i++) {
        setProgress(`Завантаження ${i + 1} / ${ok.length}: ${ok[i].file.name}`);
        const body = new FormData();
        body.append('file', ok[i].file);
        const r = await request('/api/admin/media/video', { token, method: 'POST', form: body });
        items.push({ number: ok[i].number, type: 'video', label: DEFAULT_LABEL, url: r.url });
      }
      setProgress('Прив’язуємо до серій…');
      const r = await request(`${base}/bulk`, { token, method: 'POST', data: { items } });
      setProgress(''); setFiles([]); setBulk(null);
      return `Готово: файлів прив’язано ${r.attached}, нових серій створено ${r.created}.`;
    });
  }

  // Шаблон посилань: https://cdn.example.com/naruto/{n}.mp4 -> для кожної серії підставляється номер
  function applyTemplate(e) {
    e.preventDefault();
    const from = Number(tpl.from), to = Number(tpl.to);
    if (!tpl.url.includes('{n}')) { setError('У шаблоні має бути {n} — місце для номера серії.'); return; }
    if (!(from >= 0) || !(to >= from) || to - from > 1999) { setError('Перевірте діапазон серій.'); return; }
    perform(async () => {
      const items = [];
      for (let n = from; n <= to; n++) items.push({ number: n, type: tpl.type, label: tpl.label.trim() || DEFAULT_LABEL, url: tpl.url.replaceAll('{n}', String(n)) });
      const r = await request(`${base}/bulk`, { token, method: 'POST', data: { items } });
      setBulk(null);
      return `Готово: джерел додано або оновлено ${r.attached}, нових серій створено ${r.created}.`;
    });
  }

  function applyLinks(e) {
    e.preventDefault();
    const { items, bad } = parseLinks(links.text, links.from, links.label.trim() || DEFAULT_LABEL);
    if (bad.length) { setError(`Не схоже на відео: ${bad[0]}. Підійдуть прямі файли MP4 / WebM / .m3u8, YouTube або Vimeo.`); return; }
    if (!items.length) { setError('Вставте хоча б одне посилання.'); return; }
    if (items.length > 2000) { setError('Забагато рядків (максимум 2000).'); return; }
    perform(async () => {
      const r = await request(`${base}/bulk`, { token, method: 'POST', data: { items } });
      setBulk(null); setLinks({ ...links, text: '' });
      return `Готово: посилань додано ${r.attached}, нових серій створено ${r.created}.`;
    });
  }

  function edit(row) {
    setForm({ ...row, number: row.number ?? '', thumbnail: row.thumbnail ?? '', outro: fmtTime(row.outroStart),
      sources: row.sources.filter(s => !s.imported).map(s => ({ ...s })) });
    setPreview(null); setError(''); setMessage('');
  }
  function field(key, value) { setForm({ ...form, [key]: value }); }
  function changeSource(i, key, value) {
    field('sources', form.sources.map((s, index) => index === i ? { ...s, [key]: value } : s));
  }
  // Завантаження відеофайлу на наш сервер: підставляє адресу й тип «video»
  async function upload(i, file) {
    if (!file) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const body = new FormData();
      body.append('file', file);
      const r = await request('/api/admin/media/video', { token, method: 'POST', form: body });
      setForm(f => ({ ...f, sources: f.sources.map((s, n) => n === i
        ? { ...s, type: 'video', url: r.url, label: s.label || DEFAULT_LABEL } : s) }));
      setMessage('Файл завантажено. Збережіть серію.');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function save(event) {
    event.preventDefault();
    const outroStart = parseTime(form.outro);
    if (Number.isNaN(outroStart) || (outroStart != null && outroStart > 86400)) { setError('Початок титрів: вкажіть секунди (1260) або хвилини:секунди (21:00).'); return; }
    perform(async () => {
      const path = form.id ? `${base}/${form.id}` : base;
      await request(path, { token, method: form.id ? 'PUT' : 'POST', data: {
        title: form.title.trim(), number: form.number === '' ? null : Number(form.number),
        thumbnail: form.thumbnail.trim() || null, outroStart, revision: form.revision,
        sources: form.sources.map(s => ({ label: s.label.trim(), type: s.type, url: s.url.trim() })),
      } });
      return 'Серію збережено.';
    });
  }

  return <div className="modal-body episode-manager">
    {error && <p role="alert" className="auth-error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {form ? <form onSubmit={save}><fieldset disabled={busy} className="form-stack">
      <label className="field">Назва серії<input required maxLength="500" value={form.title} onChange={e => field('title', e.target.value)} /></label>
      <label className="field">Номер серії<input type="number" min="0" max="1000000" step="any" value={form.number} onChange={e => field('number', e.target.value)} /></label>
      <label className="field">Прев’ю (HTTPS)<input type="url" value={form.thumbnail} onChange={e => field('thumbnail', e.target.value)} /></label>
      <label className="field">Початок титрів (хв:сек або секунди)<input value={form.outro} placeholder="наприклад 21:00 — порожньо = автоматично" onChange={e => field('outro', e.target.value)} />
        <small className="muted-small">З цього моменту плеєр показує кнопку «Наступна серія». Якщо не вказано, береться кінець серії (останні ~15%, до 3 хв).</small></label>
      {form.sources.map((s, i) => <fieldset key={i} className="episode-source form-stack"><legend>Джерело {i + 1}</legend>
        <label className="field">Назва кнопки<input required maxLength="160" value={s.label} onChange={e => changeSource(i, 'label', e.target.value)} /></label>
        <label className="field">Тип джерела<select value={s.type} onChange={e => changeSource(i, 'type', e.target.value)}>
          <option value="video">Пряме відео (MP4 / WebM / HLS)</option><option value="embed">Вбудований плеєр</option>
        </select></label>
        <label className="field">URL джерела<input required value={s.url} placeholder="https://… або /media/videos/…" onChange={e => changeSource(i, 'url', e.target.value)} /></label>
        <label className="field">Або завантажити відеофайл (MP4 / WebM)<input type="file" accept="video/mp4,video/webm,.mp4,.webm,.m4v" onChange={e => upload(i, e.target.files[0])} /></label>
        <button type="button" className="button button-ghost" onClick={() => field('sources', form.sources.filter((_, n) => n !== i))}>Прибрати джерело</button>
      </fieldset>)}
      <div className="episode-tools">
        <button type="button" className="button button-outline" onClick={() => field('sources', [...form.sources, { label: '', type: 'video', url: '' }])}>Додати джерело</button>
        <button type="button" className="button button-outline" disabled={form.sources.some(s => s.url === DEMO_URL)}
          title="Тестове відео на 45 секунд, щоб перевірити плеєр" onClick={() => field('sources', [...form.sources, { label: DEFAULT_LABEL, type: 'video', url: DEMO_URL }])}>Додати демо-відео</button>
      </div>
      <div className="modal-actions"><button type="button" className="button button-ghost" onClick={() => setForm(null)}>Назад</button>
        <button className="button button-primary">Зберегти серію</button></div>
    </fieldset></form> : <>
      <div className="episode-tools"><button disabled={busy} className="button button-primary" onClick={() => edit(blank())}>Додати серію</button>
        <button disabled={busy} className="button button-outline" onClick={() => perform(async () => {
          const r = await request(base + '/sync', { token, method: 'POST' });
          return `Посилань AniList: ${r.received}, назв серій з Jikan: ${r.titles ?? 0}. Серій у каталозі: ${r.total}.`;
        })}>Синхронізувати з AniList</button>
        <button disabled={busy} className={`button ${bulk === 'files' ? 'button-primary' : 'button-outline'}`} onClick={() => setBulk(bulk === 'files' ? null : 'files')}>Масово: файли</button>
        <button disabled={busy} className={`button ${bulk === 'template' ? 'button-primary' : 'button-outline'}`} onClick={() => setBulk(bulk === 'template' ? null : 'template')}>Масово: шаблон посилань</button>
        <button disabled={busy} className={`button ${bulk === 'links' ? 'button-primary' : 'button-outline'}`} onClick={() => setBulk(bulk === 'links' ? null : 'links')}>Масово: список посилань</button></div>
      <div className="episode-tools">
        <button disabled={busy} className="button button-primary" onClick={() => perform(async () => {
          const r = await request(`${base}/prepare`, { token, method: 'POST' });
          return `Створено нових серій: ${r.created}.`;
        })}>Створити всі серії</button>
        <button disabled={busy} className="button button-outline" title="Додає тестове відео лише серіям, у яких ще немає відео" onClick={() => {
          if (!window.confirm(tr('Додати демо-відео всім серіям цього аніме, у яких ще немає відео?'))) return;
          perform(async () => {
            const r = await request(`${base}/prepare?demo=true`, { token, method: 'POST' });
            return `Створено нових серій: ${r.created}, демо-відео додано: ${r.demo}.`;
          });
        }}>Демо для серій без відео</button>
        <span className="muted-small">Серій у каталозі: {rows.length}{anime.episodes ? ` з ${anime.episodes}` : ''}</span>
      </div>
      <div className="episode-tools">
        <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>Створити серії 1 …
          <input type="number" min="1" max="2000" style={{ width: 90 }} value={count} onChange={e => setCount(e.target.value)} /></label>
        <button disabled={busy} className="button button-outline" onClick={generate}>Створити серії</button>
      </div>
      {bulk === 'files' && <fieldset disabled={busy} className="form-stack episode-source">
        <legend>Пачка відеофайлів</legend>
        <p>Оберіть одразу всі файли (MP4 / WebM). Номер серії береться з імені файлу, наприклад «Naruto - 07.mp4» → серія 7. Серії, яких ще немає, створяться самі.</p>
        <input type="file" multiple accept="video/mp4,video/webm,.mp4,.webm,.m4v" onChange={e => setFiles([...e.target.files])} />
        {parsed.length > 0 && <ul>{parsed.map((x, i) => <li key={i}>{x.file.name} → {x.number != null ? `серія ${x.number}` : <b>номер не визначено (файл буде пропущено)</b>}</li>)}</ul>}
        {progress && <p role="status">{progress}</p>}
        <button type="button" className="button button-primary" disabled={!parsed.length} onClick={uploadMany}>Завантажити і прив’язати</button>
      </fieldset>}
      {bulk === 'template' && <form onSubmit={applyTemplate}><fieldset disabled={busy} className="form-stack episode-source">
        <legend>Шаблон посилань для діапазону серій</legend>
        <p>Підставляє номер серії замість {'{n}'}. Наприклад: https://cdn.example.com/naruto/{'{n}'}.mp4 — підійде пряме відео (MP4, WebM, потік .m3u8) або вбудований плеєр.</p>
        <label className="field">Тип<select value={tpl.type} onChange={e => setTpl({ ...tpl, type: e.target.value })}>
          <option value="video">Пряме відео (MP4 / WebM / HLS)</option><option value="embed">Вбудований плеєр</option></select></label>
        <label className="field">Назва кнопки<input value={tpl.label} onChange={e => setTpl({ ...tpl, label: e.target.value })} /></label>
        <label className="field">Шаблон URL (HTTPS, із {'{n}'})<input required value={tpl.url} placeholder="https://…/{n}.mp4" onChange={e => setTpl({ ...tpl, url: e.target.value })} /></label>
        <div className="form-grid">
          <label className="field">Від серії<input type="number" min="0" value={tpl.from} onChange={e => setTpl({ ...tpl, from: e.target.value })} /></label>
          <label className="field">До серії<input type="number" min="0" value={tpl.to} onChange={e => setTpl({ ...tpl, to: e.target.value })} /></label>
        </div>
        <button className="button button-primary">Застосувати до серій</button>
      </fieldset></form>}
      {bulk === 'links' && <form onSubmit={applyLinks}><fieldset disabled={busy} className="form-stack episode-source">
        <legend>Список посилань на серії</legend>
        <p>По одному посиланню в рядку: перше піде на серію з початкового номера, друге на наступну і так далі. Можна вказати номер явно: «12 https://…». Посилання YouTube і Vimeo самі перетворюються на вбудований плеєр (використовуйте лише ролики, які правовласник дозволив вбудовувати), прямі файли MP4 / WebM / .m3u8 відтворюються нашим плеєром.</p>
        <label className="field">Список посилань<textarea rows="8" required value={links.text} placeholder={'https://www.youtube.com/watch?v=…\nhttps://youtu.be/…\n5 https://cdn.example.com/ep5.mp4'} onChange={e => setLinks({ ...links, text: e.target.value })} /></label>
        <div className="form-grid">
          <label className="field">Початковий номер серії<input type="number" min="0" value={links.from} onChange={e => setLinks({ ...links, from: e.target.value })} /></label>
          <label className="field">Назва кнопки<input value={links.label} onChange={e => setLinks({ ...links, label: e.target.value })} /></label>
        </div>
        <button className="button button-primary">Додати до серій</button>
      </fieldset></form>}
      {busy && <p role="status">Завантаження…</p>}
      {!busy && !rows.length && !error && <p>Серій поки немає. Натисніть «Синхронізувати з AniList» або «Створити всі серії». Відео додаються кнопками «Масово» або в редагуванні серії; демо-відео ви обираєте самі.</p>}
      {rows.map(row => <article key={row.id} className="episode-row">
        <strong>{row.number != null ? `№ ${row.number} · ` : ''}{row.title}</strong>
        <div className="episode-tools">
          <button disabled={busy} className="button button-outline" onClick={() => edit(row)}>Редагувати серію</button>
          <button disabled={busy} className="button button-ghost" onClick={() => {
            if (window.confirm(tr(`Видалити серію «${row.title}» разом із джерелами?`))) perform(async () => {
              await request(`${base}/${row.id}?revision=${row.revision}`, { token, method: 'DELETE' }); return 'Серію видалено.';
            });
          }}>Видалити серію</button>
        </div>
        {row.sources.filter(s => s.type !== 'external').map(s =>
          <button key={s.id} className="button button-outline" onClick={() => setPreview(preview?.id === s.id ? null : s)}>{s.label}{s.demo ? ' (демо)' : ''}</button>)}
        {preview && row.sources.some(s => s.id === preview.id) && (preview.type === 'video'
          ? <video key={preview.url} controls src={preview.url.startsWith('/') ? preview.url.replace(/^/, window.location.origin) : preview.url} />
          : <iframe title={preview.label} src={preview.url} allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />)}
      </article>)}
    </>}
  </div>;
}
