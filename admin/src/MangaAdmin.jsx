import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Download, LoaderCircle, RefreshCw, Upload, X } from 'lucide-react';
import { request } from './api';
import { tr } from './i18n';

// Каталог манги в адмінці: список, створення/редагування, розділи (файли сторінок або імпорт з MangaDex), видалення.

const blank = () => ({ title: '', romaji: '', native: '', cover: '', genres: [], chapters: '', volumes: '', url: '', year: '', country: '', ageRating: 'Не 18+', rating: '' });

function Spinner({ small = false }) {
  return <LoaderCircle className={`spin ${small ? 'spin-small' : ''}`} size={small ? 16 : 26} aria-label="Завантаження" />;
}

function Modal({ title, subtitle, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal-panel ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div><span className="modal-kicker">ANICOMFORT / ADMIN</span><h2>{title}</h2><p>{subtitle}</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Закрити"><X size={19} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function MangaEditor({ item, genres, busy, onSave, onClose }) {
  const [form, setForm] = useState(() => item ? {
    ...blank(), ...item, native: item.native || '', cover: item.cover || '', url: item.url || '',
    chapters: item.chapters ?? '', volumes: item.volumes ?? '',
    year: item.year ?? '', country: item.country || '', ageRating: item.ageRating || 'Не 18+',
    rating: item.rating == null ? '' : String(item.rating),
  } : blank());
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const toggle = (name) => set('genres', form.genres.includes(name) ? form.genres.filter(g => g !== name) : [...form.genres, name]);
  function submit(e) {
    e.preventDefault();
    onSave({
      title: form.title.trim(), romaji: form.romaji?.trim() || null, native: form.native?.trim() || null,
      cover: form.cover?.trim() || null, genres: form.genres, url: form.url?.trim() || null,
      chapters: form.chapters === '' ? null : Number(form.chapters), volumes: form.volumes === '' ? null : Number(form.volumes),
      year: form.year === '' ? null : Number(form.year), country: form.country?.trim() || null, ageRating: form.ageRating || null,
      rating: form.rating === '' ? null : Number(form.rating),
    });
  }
  return (
    <Modal wide title={item ? 'Редагувати мангу' : 'Нова манга'} subtitle="Зміни зберігаються безпосередньо у PostgreSQL" onClose={onClose}>
      <form className="modal-body form-stack" onSubmit={submit}>
        <div className="form-grid">
          <label className="field field-wide">Назва <span className="required">*</span>
            <input autoFocus required maxLength={300} value={form.title} onChange={e => set('title', e.target.value)} placeholder="Наприклад, Berserk" />
          </label>
          <label className="field">Назва (ромаджі)<input maxLength={300} value={form.romaji || ''} onChange={e => set('romaji', e.target.value)} /></label>
          <label className="field">Оригінальна назва<input maxLength={300} value={form.native} onChange={e => set('native', e.target.value)} placeholder="ベルセルク" /></label>
          <label className="field">Кількість розділів<input type="number" min="0" value={form.chapters} onChange={e => set('chapters', e.target.value)} /></label>
          <label className="field">Кількість томів<input type="number" min="0" value={form.volumes} onChange={e => set('volumes', e.target.value)} /></label>
          <label className="field">Рік виходу<input type="number" min="1900" max="2100" value={form.year} onChange={e => set('year', e.target.value)} placeholder="2018" /></label>
          <label className="field">Країна<input maxLength={60} value={form.country} onChange={e => set('country', e.target.value)} placeholder="Японія" /></label>
          <label className="field">Рейтинг (0–10)<input type="number" min="0" max="10" step="0.1" value={form.rating} onChange={e => set('rating', e.target.value)} placeholder="8.0" /></label>
          <label className="field">Вік<select value={form.ageRating} onChange={e => set('ageRating', e.target.value)}><option value="Не 18+">Не 18+</option><option value="18+">18+</option></select></label>
        </div>
        <label className="field">Посилання на обкладинку (HTTPS)
          <input type="url" maxLength={2000} value={form.cover} onChange={e => set('cover', e.target.value)} placeholder="https://..." />
        </label>
        <label className="field">Посилання на сторінку тайтлу (наприклад, AniList)
          <input type="url" maxLength={2000} value={form.url} onChange={e => set('url', e.target.value)} placeholder="https://anilist.co/manga/..." />
        </label>
        <div className="field">
          <span>Жанри</span>
          <div className="genre-picker">
            {genres.length === 0 ? <span className="muted-small">Жанрів поки немає.</span> : genres.map(g => (
              <label key={g.id} className={`genre-choice ${form.genres.includes(g.name) ? 'selected' : ''}`}>
                <input type="checkbox" checked={form.genres.includes(g.name)} onChange={() => toggle(g.name)} />
                <span>{g.name}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="button button-ghost" onClick={onClose}>Скасувати</button>
          <button className="button button-primary" disabled={busy} type="submit">{busy ? <Spinner small /> : <Check size={17} />} {item ? 'Зберегти зміни' : 'Створити мангу'}</button>
        </div>
      </form>
    </Modal>
  );
}


// Розділи: список, додавання файлами, імпорт з MangaDex
function ChaptersManager({ manga, token }) {
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState({ number: '', title: '', files: [] });

  const load = useCallback(async () => {
    const d = await request(`/api/manga/${manga.id}`);
    setRows(d.chapterList);
  }, [manga.id]);

  useEffect(() => { load().catch(e => setError(e.message)).finally(() => setBusy(false)); }, [load]);

  async function run(action) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await action()); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      const body = new FormData();
      if (form.number !== '') body.append('number', form.number);
      body.append('title', form.title);
      form.files.forEach(f => body.append('files', f));
      const r = await request(`/api/admin/manga/${manga.id}/chapters`, { token, method: 'POST', form: body });
      setForm({ number: '', title: '', files: [] });
      e.target.reset();
      return `Розділ додано, сторінок: ${r.pageCount}.`;
    });
  };

  const importMd = () => run(async () => {
    const r = await request(`/api/admin/manga/${manga.id}/chapters/import-mangadex`, { token, method: 'POST' });
    return `Знайдено розділів на MangaDex: ${r.found}. Додано нових: ${r.added}.`;
  });

  const remove = (c) => {
    if (!window.confirm(tr(`Видалити розділ «${c.number != null ? c.number : c.title}»?`))) return;
    run(async () => { await request(`/api/admin/manga/chapters/${c.id}`, { token, method: 'DELETE' }); return 'Розділ видалено.'; });
  };

  return (
    <div className="modal-body episode-manager">
      {error && <p role="alert" className="auth-error">{error}</p>}
      {message && <p role="status">{message}</p>}

      <form onSubmit={add}><fieldset disabled={busy} className="form-stack">
        <strong>Додати розділ файлами</strong>
        <div className="form-grid">
          <label className="field">Номер розділу<input type="number" min="0" step="any" value={form.number} onChange={e => setForm({ ...form, number: e.target.value })} /></label>
          <label className="field">Назва (необов’язково)<input maxLength="300" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
        </div>
        <label className="field">Сторінки (JPG, PNG, WebP, GIF; порядок за іменем файлу: 01, 02, 03…)
          <input type="file" multiple required accept="image/jpeg,image/png,image/webp,image/gif" onChange={e => setForm({ ...form, files: [...e.target.files] })} />
        </label>
        <div className="modal-actions">
          <button type="button" className="button button-outline" onClick={importMd}><Download size={16} /> Імпорт розділів з MangaDex</button>
          <button className="button button-primary"><Upload size={16} /> Завантажити розділ</button>
        </div>
        <p className="muted-small">Завантажуйте лише ті матеріали, на які у вас є права. Імпорт з MangaDex додає список розділів, а сторінки сайт підтягує під час читання.</p>
      </fieldset></form>

      {busy && <p role="status">Завантаження…</p>}
      {!busy && !rows.length && !error && <p>Розділів поки немає.</p>}
      {rows.map(c => (
        <article key={c.id} className="episode-row">
          <strong>{c.number != null ? `Розділ ${c.number}` : 'Розділ'}{c.title ? ` · ${c.title}` : ''} <span className="code-pill">{c.language === 'uk' ? 'UA' : (c.language || '—').toUpperCase()}</span></strong>
          <div className="episode-tools">
            <span className="muted-small">{c.pageCount ? `${c.pageCount} стор.` : 'сторінки з MangaDex'}</span>
            <button disabled={busy} className="button button-ghost" onClick={() => remove(c)}>Видалити розділ</button>
          </div>
        </article>
      ))}
    </div>
  );
}

// Вікно розділів манги (відкривається з таблиці каталогу в App.jsx)
export function ChaptersModal({ manga, token, onClose }) {
  return (
    <Modal wide title="Розділи манги" subtitle={manga.title} onClose={onClose}>
      <ChaptersManager manga={manga} token={token} />
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Пошук розділів на MangaDex для всього каталогу.
// На сайті показується лише манга, у якої є що читати, тому сервер сам підтягує розділи порціями у фоні;
// ця картка показує, як іде процес, і дає змогу перевірити весь каталог одразу.
// ---------------------------------------------------------------------------------------------

const SYNC_ACTIVE = ['Running', 'Cancelling'];
const SYNC_LABEL = {
  Idle: 'Ручний пошук ще не запускався',
  Running: 'Шукаємо розділи на MangaDex…',
  Cancelling: 'Зупиняємо пошук…',
  Cancelled: 'Пошук зупинено',
  Completed: 'Пошук завершено',
  Failed: 'Пошук не вдався',
};

export function ChapterSyncCard({ token, onDone }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const wasActive = useRef(false);
  const active = !!st && SYNC_ACTIVE.includes(st.status);

  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const data = await request('/api/admin/manga/chapters/sync/status', { token });
        if (alive) setSt(data);
      } catch { /* помилку покаже наступна дія */ }
    }
    poll();
    const timer = setInterval(poll, active ? 3000 : 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [token, active]);

  // коли пошук закінчився, оновлюємо таблицю: у манги з'явились розділи
  useEffect(() => {
    if (wasActive.current && !active) onDone?.();
    wasActive.current = active;
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(path, method = 'POST') {
    setBusy(true);
    setError('');
    try {
      setSt(await request(path, { token, method }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const processed = st?.processed || 0;
  const total = st?.total || 0;
  const percent = total ? Math.min(100, Math.round(processed / total * 100)) : 0;
  const status = st?.status || 'Idle';

  return (
    <section className="sync-card" aria-label="Розділи для читання">
      <div className="sync-icon"><BookOpen size={21} /></div>
      <div className="sync-body">
        <strong>Розділи для читання</strong>
        <p>На сайті показується лише манга, у якої є розділи. Сервер сам підтягує їх з MangaDex невеликими порціями у фоні; кнопка нижче перевіряє весь каталог одразу.</p>
        {st && (active || status !== 'Idle') && (
          <div className="sync-status" role="status">
            <div className="sync-line"><b>{SYNC_LABEL[status] || status}</b>{active && <Spinner small />}</div>
            {total > 0 && <>
              <div className="bulk-progress"><div className="bulk-progress-fill" style={{ width: `${percent}%` }} /></div>
              <span className="muted-small">{`Оброблено: ${processed} / ${total} · розділи знайдено: ${st.found || 0} · без розділів: ${st.empty || 0}`}</span>
            </>}
            {active && st.currentTitle && <span className="muted-small" data-notranslate>{st.currentTitle}</span>}
            {status === 'Completed' && total === 0 && <span className="muted-small">Манги без розділів не знайдено: шукати нічого.</span>}
          </div>
        )}
        {error && <div className="bulk-error">{error}</div>}
      </div>
      <div className="sync-actions">
        {active
          ? <button className="button button-danger" disabled={busy || status === 'Cancelling'} onClick={() => act('/api/admin/manga/chapters/sync/cancel')}><X size={16} /> Зупинити</button>
          : <button className="button button-outline" disabled={busy} onClick={() => act('/api/admin/manga/chapters/sync')}>{busy ? <Spinner small /> : <RefreshCw size={16} />} Знайти розділи для всієї манги</button>}
      </div>
    </section>
  );
}
