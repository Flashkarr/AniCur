import React, { useEffect, useRef, useState } from 'react';
import {
  Check, ChevronLeft, ChevronRight, Edit3, ExternalLink, Eye, ImagePlus, LoaderCircle,
  MessageSquare, Newspaper, Plus, RefreshCw, Search, Trash2, X,
} from 'lucide-react';
import { formatDate, request } from './api';

// Екрани персоналу: матеріали (новини сайту, новини аніме, статті) та стрічка коментарів.
// Доступні ролям Admin і Moderator; сервер перевіряє роль у кожному запиті (/api/staff, /api/news).

const apiBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
const siteBase = (import.meta.env.VITE_SITE_URL || 'http://localhost:5173').replace(/\/$/, '');
const assetUrl = (u) => (!u ? null : /^https?:\/\//i.test(u) ? u : `${apiBase}${u}`);

export const CATEGORIES = [
  { id: 'site', label: 'Новини сайту' },
  { id: 'anime', label: 'Новини аніме' },
  { id: 'article', label: 'Статті' },
];
const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]));
const STATUS_LABEL = { pending: 'На перевірці', published: 'Опубліковано', rejected: 'Відхилено' };
const STATUS_TABS = [
  { id: 'pending', label: 'На перевірці' },
  { id: 'published', label: 'Опубліковані' },
  { id: 'rejected', label: 'Відхилені' },
  { id: '', label: 'Усі' },
];
const KIND_TABS = [
  { id: '', label: 'Усі' },
  { id: 'anime', label: 'Аніме' },
  { id: 'manga', label: 'Манга' },
  { id: 'news', label: 'Новини та статті' },
];
const KIND_LABEL = { anime: 'Аніме', manga: 'Манга', news: 'Новина / стаття' };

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

function Pager({ current, total, onChange }) {
  if (total <= 1) return null;
  return (
    <div className="pagination">
      <span>{`Сторінка ${current} з ${total}`}</span>
      <div className="pagination-buttons">
        <button className="icon-button" disabled={current <= 1} onClick={() => onChange(current - 1)} aria-label="Попередня сторінка"><ChevronLeft size={18} /></button>
        <button className="icon-button" disabled={current >= total} onClick={() => onChange(current + 1)} aria-label="Наступна сторінка"><ChevronRight size={18} /></button>
      </div>
    </div>
  );
}

function Empty({ Icon, title, text, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon size={27} strokeWidth={1.5} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

function useDebounced(value, ms = 320) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function StatusChip({ status }) {
  return <span className={`status-chip status-${status}`}>{STATUS_LABEL[status] || status}</span>;
}

function CategoryChip({ category }) {
  return <span className={`cat-chip cat-${category}`}>{CATEGORY_LABEL[category] || category}</span>;
}

function Thumb({ url }) {
  const src = assetUrl(url);
  return (
    <span className="news-thumb" aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none'; }} /> : <Newspaper size={18} />}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Матеріали
// ---------------------------------------------------------------------------------------------

export function NewsScreen({ token, refreshKey, onChanged, notify, onUnauthorized }) {
  const [status, setStatus] = useState('pending');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], totalCount: 0, totalPages: 0, pendingCount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [modal, setModal] = useState(null); // { kind: 'view' | 'edit' | 'reject' | 'delete', item }
  const [saving, setSaving] = useState(false);

  useEffect(() => { setPage(1); }, [status, category, q]);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ page: String(page), pageSize: '10' });
    if (status) qs.set('status', status);
    if (category) qs.set('category', category);
    if (q.trim()) qs.set('search', q.trim());
    request(`/api/staff/news?${qs}`, { token, signal: ctrl.signal })
      .then(setData)
      .catch(e => {
        if (e.name === 'AbortError') return;
        if (e.status === 401) onUnauthorized(); else setError(e.message);
      })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [token, status, category, q, page, reload, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function changed(message) {
    setModal(null);
    setSaving(false);
    setReload(v => v + 1);
    onChanged?.();
    if (message) notify(message);
  }

  async function run(fn, okMessage) {
    setSaving(true);
    try {
      await fn();
      changed(okMessage);
    } catch (e) {
      if (e.status === 401) { onUnauthorized(); return; }
      notify(e.message, 'error');
      setSaving(false);
    }
  }

  const approve = (item) => run(() => request(`/api/staff/news/${item.id}/approve`, { token, method: 'POST' }), 'Матеріал опубліковано на сайті');
  const reject = (item, reason) => run(() => request(`/api/staff/news/${item.id}/reject`, { token, method: 'POST', data: { reason } }), 'Матеріал відхилено, автор побачить причину');
  const remove = (item) => run(() => request(`/api/news/${item.id}`, { token, method: 'DELETE' }), 'Матеріал видалено');

  const items = data.items || [];
  const empty = status === 'pending' && !q.trim() && !category
    ? { Icon: Check, title: 'Черга перевірки порожня', text: 'Нових новин і статей від користувачів поки немає.' }
    : { Icon: Newspaper, title: 'Нічого не знайдено', text: 'Змініть фільтри або напишіть першу новину.' };

  return (
    <section className="content-card table-card">
      <div className="card-heading card-heading-tight">
        <div>
          <div className="section-eyebrow">МАТЕРІАЛИ</div>
          <h2>Новини та статті</h2>
          <p>{`${data.totalCount} матеріалів у вибірці`}</p>
        </div>
        <div className="heading-tools">
          <div className="search-field"><Search size={18} /><input aria-label="Пошук матеріалів" placeholder="Пошук за заголовком..." value={search} onChange={e => setSearch(e.target.value)} /></div>
          <button className="button button-primary" onClick={() => setModal({ kind: 'edit', item: null })}><Plus size={17} /> Написати новину</button>
        </div>
      </div>

      <div className="filter-bar">
        <div className="seg-tabs" role="tablist" aria-label="Статус матеріалів">
          {STATUS_TABS.map(t => (
            <button key={t.id || 'all'} role="tab" aria-selected={status === t.id} className={status === t.id ? 'on' : ''} onClick={() => setStatus(t.id)}>
              <span>{t.label}</span>
              {t.id === 'pending' && data.pendingCount > 0 && <b className="seg-count">{data.pendingCount}</b>}
            </button>
          ))}
        </div>
        <select className="filter-select" aria-label="Категорія" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">Усі категорії</option>
          {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>

      {error && <div className="page-error inner-error" role="alert"><span>{error}</span><button className="icon-button" onClick={() => setReload(v => v + 1)} aria-label="Спробувати знову"><RefreshCw size={16} /></button></div>}

      {loading && !items.length ? <div className="loading-area"><Spinner /></div> : items.length ? (
        <div className="table-scroll">
          <table className="data-table news-table">
            <thead><tr><th>МАТЕРІАЛ</th><th>КАТЕГОРІЯ</th><th>СТАТУС</th><th>АВТОР</th><th>ДАТА</th><th>ДІЇ</th></tr></thead>
            <tbody>
              {items.map(item => (
                <tr key={item.id} className={loading ? 'row-dim' : ''}>
                  <td>
                    <div className="table-anime">
                      <Thumb url={item.coverUrl} />
                      <div>
                        <strong className="news-title-cell" data-notranslate>{item.title}</strong>
                        <span>{`${item.commentsCount} коментарів · ${item.views} переглядів`}</span>
                      </div>
                    </div>
                  </td>
                  <td><CategoryChip category={item.category} /></td>
                  <td>
                    <StatusChip status={item.status} />
                    {item.status === 'rejected' && item.rejectReason && <div className="reason-line" title={item.rejectReason} data-notranslate>{item.rejectReason}</div>}
                  </td>
                  <td data-notranslate>{item.authorName}</td>
                  <td>{formatDate(item.date)}</td>
                  <td>
                    <div className="row-actions">
                      <button className="icon-button" onClick={() => setModal({ kind: 'view', item })} aria-label={`Переглянути: ${item.title}`} title="Переглянути"><Eye size={16} /></button>
                      {item.status !== 'published' && <button className="icon-button ok-icon" disabled={saving} onClick={() => approve(item)} aria-label={`Опублікувати: ${item.title}`} title="Опублікувати"><Check size={16} /></button>}
                      {item.status !== 'rejected' && <button className="icon-button warn-icon" onClick={() => setModal({ kind: 'reject', item })} aria-label={`Відхилити: ${item.title}`} title="Відхилити"><X size={16} /></button>}
                      <button className="icon-button" onClick={() => setModal({ kind: 'edit', item })} aria-label={`Редагувати: ${item.title}`} title="Редагувати"><Edit3 size={16} /></button>
                      <button className="icon-button danger-icon" onClick={() => setModal({ kind: 'delete', item })} aria-label={`Видалити: ${item.title}`} title="Видалити"><Trash2 size={16} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty {...empty} action={status === 'pending' ? <button className="button button-outline" onClick={() => setStatus('')}>Показати всі матеріали</button> : null} />}

      <Pager current={page} total={data.totalPages} onChange={setPage} />

      {modal?.kind === 'view' && (
        <NewsPreview id={modal.item.id} token={token} busy={saving} onClose={() => setModal(null)}
          onApprove={approve} onReject={item => setModal({ kind: 'reject', item })} onEdit={item => setModal({ kind: 'edit', item })} onUnauthorized={onUnauthorized} />
      )}
      {modal?.kind === 'edit' && (
        <NewsEditor key={`edit-${modal.item?.id || 'new'}`} id={modal.item?.id} token={token} onClose={() => setModal(null)} onUnauthorized={onUnauthorized}
          onSaved={(r, editing) => changed(editing ? 'Зміни збережено' : r?.status === 'published' ? 'Новину опубліковано на сайті' : 'Новину збережено')} />
      )}
      {modal?.kind === 'reject' && <RejectDialog item={modal.item} busy={saving} onClose={() => setModal(null)} onConfirm={reason => reject(modal.item, reason)} />}
      {modal?.kind === 'delete' && (
        <Modal title="Підтвердити видалення" subtitle="Матеріал зникне разом із коментарями" onClose={() => setModal(null)}>
          <div className="modal-body">
            <div className="danger-message"><Trash2 size={22} /><p>Видалити матеріал <strong data-notranslate>{`«${modal.item.title}»`}</strong>? Усі коментарі до нього також буде видалено.</p></div>
            <div className="modal-actions">
              <button className="button button-ghost" onClick={() => setModal(null)}>Скасувати</button>
              <button className="button button-danger" disabled={saving} onClick={() => remove(modal.item)}>{saving ? <Spinner small /> : <Trash2 size={17} />} Видалити</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

function RejectDialog({ item, busy, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 3;
  return (
    <Modal title="Відхилити матеріал" subtitle="Автор побачить причину у розділі «Мої матеріали»" onClose={onClose}>
      <form className="modal-body form-stack" onSubmit={e => { e.preventDefault(); if (ok) onConfirm(reason.trim()); }}>
        <p className="reject-target" data-notranslate>{item.title}</p>
        <label className="field">Причина відхилення <span className="required">*</span>
          <textarea autoFocus rows="4" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Наприклад: занадто короткий текст або немає джерела" />
        </label>
        <span className="muted-small">{`${reason.trim().length} / 500`}</span>
        <div className="modal-actions">
          <button type="button" className="button button-ghost" onClick={onClose}>Скасувати</button>
          <button className="button button-danger" disabled={busy || !ok} type="submit">{busy ? <Spinner small /> : <X size={17} />} Відхилити</button>
        </div>
      </form>
    </Modal>
  );
}

function NewsPreview({ id, token, busy, onClose, onApprove, onReject, onEdit, onUnauthorized }) {
  const [post, setPost] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const ctrl = new AbortController();
    request(`/api/staff/news/${id}`, { token, signal: ctrl.signal })
      .then(setPost)
      .catch(e => { if (e.name === 'AbortError') return; if (e.status === 401) onUnauthorized(); else setError(e.message); });
    return () => ctrl.abort();
  }, [id, token]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = assetUrl(post?.coverUrl);
  return (
    <Modal wide title="Перегляд матеріалу" subtitle={post ? `${CATEGORY_LABEL[post.category] || post.category} · ${formatDate(post.date)}` : 'Завантаження…'} onClose={onClose}>
      <div className="modal-body form-stack">
        {error && <div className="auth-error" role="alert">{error}</div>}
        {!post && !error && <div className="loading-area"><Spinner /></div>}
        {post && <>
          <div className="preview-meta">
            <StatusChip status={post.status} />
            <CategoryChip category={post.category} />
            <span className="muted-small">Автор: <b data-notranslate>{post.authorName}</b></span>
            <span className="muted-small">{`${post.commentsCount} коментарів · ${post.views} переглядів`}</span>
          </div>
          {post.status === 'rejected' && post.rejectReason && <div className="reject-box"><b>Причина відхилення:</b> <span data-notranslate>{post.rejectReason}</span></div>}
          <h3 className="preview-title" data-notranslate>{post.title}</h3>
          {post.subtitle && <p className="preview-sub" data-notranslate>{post.subtitle}</p>}
          {cover && <img className="preview-cover" src={cover} alt="" onError={e => { e.currentTarget.style.display = 'none'; }} />}
          <div className="preview-text" data-notranslate>{post.content}</div>
        </>}
        <div className="modal-actions">
          {post?.status === 'published' && <a className="button button-outline" href={`${siteBase}/articles/${post.id}`} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Відкрити на сайті</a>}
          <button className="button button-ghost" onClick={onClose}>Закрити</button>
          {post && <button className="button button-outline" onClick={() => onEdit(post)}><Edit3 size={16} /> Редагувати</button>}
          {post && post.status !== 'rejected' && <button className="button button-danger" onClick={() => onReject(post)}><X size={16} /> Відхилити</button>}
          {post && post.status !== 'published' && <button className="button button-primary" disabled={busy} onClick={() => onApprove(post)}>{busy ? <Spinner small /> : <Check size={16} />} Опублікувати</button>}
        </div>
      </div>
    </Modal>
  );
}

// ISO-дата → значення поля datetime-local (у місцевому часі)
function toLocalInput(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function NewsEditor({ id, token, onClose, onSaved, onUnauthorized }) {
  const editing = Boolean(id);
  const [loading, setLoading] = useState(editing);
  const [form, setForm] = useState({ category: 'site', title: '', subtitle: '', content: '', coverUrl: '', publishedAt: '' });
  const [status, setStatus] = useState('');          // статус матеріалу, який редагуємо
  const [initialDate, setInitialDate] = useState(''); // дата на момент відкриття (щоб не зсувати її без потреби)
  // Дату публікації можна задати новому матеріалу (він виходить одразу) і вже опублікованому
  const canDate = !editing || status === 'published';
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!editing) return undefined;
    const ctrl = new AbortController();
    request(`/api/staff/news/${id}`, { token, signal: ctrl.signal })
      .then(p => {
        const date = p.status === 'published' ? toLocalInput(p.date) : '';
        setStatus(p.status);
        setInitialDate(date);
        setForm({ category: p.category, title: p.title, subtitle: p.subtitle || '', content: p.content || '', coverUrl: p.coverUrl || '', publishedAt: date });
      })
      .catch(e => { if (e.name === 'AbortError') return; if (e.status === 401) onUnauthorized(); else setError(e.message); })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [id, token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function upload(file) {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      const r = await request('/api/news/cover', { token, method: 'POST', form: body });
      set('coverUrl', r.url);
    } catch (e) {
      if (e.status === 401) { onUnauthorized(); return; }
      setError(e.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const payload = {
      category: form.category, title: form.title.trim(), subtitle: form.subtitle.trim() || null,
      content: form.content.trim(), coverUrl: form.coverUrl.trim() || null,
    };
    if (canDate && form.publishedAt && form.publishedAt !== initialDate) {
      const picked = new Date(form.publishedAt);
      if (!Number.isNaN(picked.getTime())) payload.publishedAt = picked.toISOString();
    }
    try {
      const r = await request(editing ? `/api/news/${id}` : '/api/news', { token, method: editing ? 'PUT' : 'POST', data: payload });
      onSaved(r, editing);
    } catch (err) {
      if (err.status === 401) { onUnauthorized(); return; }
      setError(err.message);
      setBusy(false);
    }
  }

  const cover = assetUrl(form.coverUrl);
  return (
    <Modal wide title={editing ? 'Редагувати матеріал' : 'Нова новина'} subtitle={editing ? 'Статус матеріалу не зміниться' : 'Новина з’явиться на сайті одразу після збереження'} onClose={onClose}>
      {loading ? <div className="modal-body"><div className="loading-area"><Spinner /></div></div> : (
        <form className="modal-body form-stack" onSubmit={submit}>
          <div className="form-grid">
            <label className="field">Категорія
              <select value={form.category} onChange={e => set('category', e.target.value)}>
                {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            {canDate && (
              <label className="field">Дата публікації
                <input type="datetime-local" value={form.publishedAt} onChange={e => set('publishedAt', e.target.value)} />
                <span className="muted-small">{editing ? 'Від дати залежить порядок «Нещодавні / Старі» на сайті.' : 'Порожньо — буде поточна дата й час.'}</span>
              </label>
            )}
            <label className="field field-wide">Заголовок <span className="required">*</span>
              <input autoFocus required minLength={5} maxLength={200} value={form.title} onChange={e => set('title', e.target.value)} placeholder="Коротко і зрозуміло" />
            </label>
            <label className="field field-wide">Підзаголовок
              <input maxLength={300} value={form.subtitle} onChange={e => set('subtitle', e.target.value)} placeholder="Одне речення під заголовком (необов’язково)" />
            </label>
          </div>
          <label className="field">Текст <span className="required">*</span>
            <textarea required rows="11" minLength={30} maxLength={20000} value={form.content} onChange={e => set('content', e.target.value)} placeholder="Текст матеріалу…" />
          </label>
          <span className="muted-small">Звичайний текст: порожній рядок — новий абзац, «## » на початку рядка — підзаголовок, «- » — пункт списку.</span>

          <div className="field">
            <span>Обкладинка</span>
            <div className="cover-upload">
              <div className="cover-preview">{cover ? <img src={cover} alt="" onError={e => { e.currentTarget.style.display = 'none'; }} /> : <ImagePlus size={26} />}</div>
              <div className="cover-controls">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => upload(e.target.files?.[0])} />
                <div className="cover-buttons">
                  <button type="button" className="button button-outline" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? <Spinner small /> : <ImagePlus size={16} />} Завантажити зображення</button>
                  {form.coverUrl && <button type="button" className="button button-ghost" onClick={() => set('coverUrl', '')}><Trash2 size={16} /> Прибрати</button>}
                </div>
                <input className="cover-url" type="text" maxLength={2000} value={form.coverUrl} onChange={e => set('coverUrl', e.target.value)} placeholder="або вставте посилання https://..." aria-label="Посилання на обкладинку" />
                <span className="muted-small">JPG, PNG або WebP до 3 МБ.</span>
              </div>
            </div>
          </div>

          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="modal-actions">
            <button type="button" className="button button-ghost" onClick={onClose}>Скасувати</button>
            <button className="button button-primary" disabled={busy || uploading} type="submit">{busy ? <Spinner small /> : <Check size={17} />} {editing ? 'Зберегти зміни' : 'Опублікувати'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Коментарі
// ---------------------------------------------------------------------------------------------

const commentDeleteUrl = (c) => (c.kind === 'manga' ? `/api/manga/comments/${c.id}` : c.kind === 'news' ? `/api/news/comments/${c.id}` : `/api/comments/${c.id}`);

export function CommentsScreen({ token, refreshKey, notify, onUnauthorized }) {
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], totalCount: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [target, setTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setPage(1); }, [kind, q]);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ page: String(page), pageSize: '15' });
    if (kind) qs.set('kind', kind);
    if (q.trim()) qs.set('search', q.trim());
    request(`/api/staff/comments?${qs}`, { token, signal: ctrl.signal })
      .then(setData)
      .catch(e => {
        if (e.name === 'AbortError') return;
        if (e.status === 401) onUnauthorized(); else setError(e.message);
      })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [token, kind, q, page, reload, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function remove() {
    setSaving(true);
    try {
      await request(commentDeleteUrl(target), { token, method: 'DELETE' });
      setTarget(null);
      setReload(v => v + 1);
      notify('Коментар видалено');
    } catch (e) {
      if (e.status === 401) { onUnauthorized(); return; }
      notify(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const items = data.items || [];
  return (
    <section className="content-card table-card">
      <div className="card-heading card-heading-tight">
        <div>
          <div className="section-eyebrow">МОДЕРАЦІЯ</div>
          <h2>Коментарі спільноти</h2>
          <p>{`${data.totalCount} коментарів`}</p>
        </div>
        <div className="search-field"><Search size={18} /><input aria-label="Пошук коментарів" placeholder="Пошук за текстом..." value={search} onChange={e => setSearch(e.target.value)} /></div>
      </div>
      <div className="filter-bar">
        <div className="seg-tabs" role="tablist" aria-label="Де залишено коментар">
          {KIND_TABS.map(t => (
            <button key={t.id || 'all'} role="tab" aria-selected={kind === t.id} className={kind === t.id ? 'on' : ''} onClick={() => setKind(t.id)}><span>{t.label}</span></button>
          ))}
        </div>
      </div>

      {error && <div className="page-error inner-error" role="alert"><span>{error}</span></div>}

      {loading && !items.length ? <div className="loading-area"><Spinner /></div> : items.length ? (
        <div className="comment-list">
          {items.map(c => (
            <article className={`comment-row ${loading ? 'row-dim' : ''}`} key={`${c.kind}-${c.id}`}>
              <span className="user-avatar user-avatar-row" aria-hidden="true">{(c.username || '?').slice(0, 1).toUpperCase()}</span>
              <div className="comment-main">
                <div className="comment-head">
                  <b data-notranslate>{c.username}</b>
                  <span className={`kind-chip kind-${c.kind}`}>{KIND_LABEL[c.kind] || c.kind}</span>
                  {c.targetTitle && <span className="comment-target" data-notranslate>{c.targetTitle}</span>}
                  <time>{formatDate(c.createdAt)}</time>
                </div>
                <p className="comment-text" data-notranslate>{c.text}</p>
              </div>
              <button className="icon-button danger-icon" onClick={() => setTarget(c)} aria-label={`Видалити коментар користувача ${c.username}`} title="Видалити"><Trash2 size={16} /></button>
            </article>
          ))}
        </div>
      ) : <Empty Icon={MessageSquare} title="Коментарів не знайдено" text={q.trim() || kind ? 'Спробуйте інший запит або розділ.' : 'Коли користувачі залишать коментарі, вони з’являться тут.'} />}

      <Pager current={page} total={data.totalPages} onChange={setPage} />

      {target && (
        <Modal title="Видалити коментар" subtitle="Автор більше не побачить свій коментар" onClose={() => setTarget(null)}>
          <div className="modal-body">
            <div className="danger-message"><Trash2 size={22} /><p>Видалити коментар користувача <strong data-notranslate>{target.username}</strong>? Дію неможливо скасувати.</p></div>
            <blockquote className="comment-quote" data-notranslate>{target.text}</blockquote>
            <div className="modal-actions">
              <button className="button button-ghost" onClick={() => setTarget(null)}>Скасувати</button>
              <button className="button button-danger" disabled={saving} onClick={remove}>{saving ? <Spinner small /> : <Trash2 size={17} />} Видалити</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
