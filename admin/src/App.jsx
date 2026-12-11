import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDownToLine, ArrowRight, ArrowUpRight, BookOpen, Check,
  ChevronLeft, ChevronRight, Clapperboard, Database, Edit3, Eye, EyeOff,
  Film, FolderOpen, LayoutDashboard, ListFilter, LoaderCircle, LockKeyhole,
  LogOut, Menu, MessageSquare, Newspaper, Plus, RefreshCw, Search, Shield, ShieldCheck, Sparkles,
  Tags, Trash2, UserCog, UserRound, Users, X, Clock,
} from 'lucide-react';
import { ApiError, formatDate, request, safeValue } from './api';

import EpisodeManager from './EpisodeManager';
import { MangaEditor, ChaptersModal, ChapterSyncCard } from './MangaAdmin';
import { NewsScreen, CommentsScreen } from './NewsAdmin';
import { LangSwitch } from './i18n';

// Аватар користувача (адреса приходить від API відносною, /api іде через proxy Vite)
const avatarBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
function UserAvatar({ user }) {
  return user.avatarUrl
    ? <img className="avatar-img" src={`${avatarBase}${user.avatarUrl}`} alt="" />
    : user.username.slice(0, 1).toUpperCase();
}


const NAV = [
  { id: 'overview', label: 'Огляд', Icon: LayoutDashboard },
  { id: 'anime', label: 'Каталог аніме', Icon: Clapperboard },
  { id: 'manga', label: 'Каталог манги', Icon: BookOpen },
  { id: 'genres', label: 'Жанри', Icon: Tags },
  { id: 'news', label: 'Новини та статті', Icon: Newspaper },
  { id: 'comments', label: 'Коментарі', Icon: MessageSquare },
  { id: 'users', label: 'Користувачі', Icon: Users },
];

// Модератор бачить лише ці розділи; решта (каталоги, серії, жанри, користувачі) — тільки для адміністратора.
const STAFF_SCREENS = ['news', 'comments'];

const ROLE_LABEL = { Admin: 'Адміністратор', Moderator: 'Модератор', User: 'Користувач' };
const ROLE_INFO = {
  User: 'Читає й дивиться на сайті, коментує, пропонує новини аніме та статті (вони йдуть на перевірку).',
  Moderator: 'Пише новини сайту, перевіряє новини й статті користувачів, видаляє коментарі. Не має доступу до каталогів, серій, жанрів і ролей.',
  Admin: 'Повний доступ: каталоги аніме та манги, серії, жанри, користувачі та ролі.',
};

const TITLES = {
  overview: ['Панель керування', 'Огляд бази даних та останніх змін'],
  anime: ['Каталог аніме', 'Керування записами та імпорт з AniList'],
  manga: ['Каталог манги', 'Манга, розділи для читання та імпорт розділів'],
  genres: ['Жанри', 'Структура категорій у каталозі'],
  users: ['Користувачі', 'Зареєстровані облікові записи та їхні ролі'],
  news: ['Новини та статті', 'Новини сайту, новини аніме та статті: перевірка й публікація'],
  comments: ['Коментарі', 'Стрічка коментарів з усього сайту та видалення неприйнятних'],
};

const newAnime = () => ({
  aniListId: '', title: '', originalTitle: '', description: '',
  coverImageUrl: '', episodes: '', rating: '', genreIds: [],
});

function Brand({ compact = false }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <div className="brand-mark"><span>A</span><span className="brand-star">✦</span></div>
      <div className="brand-name"><span>Ani</span><span>comfort</span></div>
    </div>
  );
}

function Spinner({ small = false }) {
  return <LoaderCircle className={`spin ${small ? 'spin-small' : ''}`} size={small ? 16 : 26} aria-label="Завантаження" />;
}

function Cover({ anime, size = 'regular' }) {
  const number = Number(anime?.id || 0);
  const palette = ['lilac', 'night', 'rose', 'indigo', 'bronze'];
  const initials = (anime?.title || 'A').trim().slice(0, 2).toUpperCase();
  const poster = typeof anime?.coverImageUrl === 'string' && /^https:\/\//i.test(anime.coverImageUrl)
    ? anime.coverImageUrl : null;
  return (
    <div className={`cover cover-${size} cover-${palette[number % palette.length]}`} aria-hidden="true">
      <div className="cover-orbit orbit-one" />
      <div className="cover-orbit orbit-two" />
      <span className="cover-initials">{initials}</span>
      {poster && <img className="cover-poster" src={poster} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} />}
      <span className="cover-corner">✦</span>
    </div>
  );
}

function EmptyState({ Icon = FolderOpen, title, text, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon size={27} strokeWidth={1.5} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

function Pagination({ current, total, onChange }) {
  if (total <= 1) return null;
  return (
    <div className="pagination">
      <span>Сторінка {current} з {total}</span>
      <div className="pagination-buttons">
        <button className="icon-button" disabled={current <= 1} onClick={() => onChange(current - 1)} aria-label="Попередня сторінка"><ChevronLeft size={18} /></button>
        <button className="icon-button" disabled={current >= total} onClick={() => onChange(current + 1)} aria-label="Наступна сторінка"><ChevronRight size={18} /></button>
      </div>
    </div>
  );
}

function Modal({ title, subtitle, onClose, children, wide = false }) {
  useEffect(() => {
    function onKeyDown(event) { if (event.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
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

function AnimeEditor({ anime, genres, busy, onSave, onClose }) {
  const editing = Boolean(anime);
  const [form, setForm] = useState(() => anime
    ? {
      ...newAnime(), ...anime,
      aniListId: String(anime.aniListId),
      episodes: anime.episodes == null ? '' : String(anime.episodes),
      rating: anime.rating == null ? '' : String(anime.rating),
    } : newAnime());

  const update = (field, value) => setForm(old => ({ ...old, [field]: value }));
  const toggleGenre = (id) => update('genreIds', form.genreIds.includes(id)
    ? form.genreIds.filter(g => g !== id)
    : [...form.genreIds, id]);

  function submit(event) {
    event.preventDefault();
    onSave({
      aniListId: Number(form.aniListId),
      title: form.title.trim(),
      originalTitle: form.originalTitle?.trim() || null,
      description: form.description?.trim() || null,
      coverImageUrl: form.coverImageUrl?.trim() || null,
      episodes: form.episodes === '' ? null : Number(form.episodes),
      rating: form.rating === '' ? null : Number(form.rating),
      genreIds: form.genreIds,
    });
  }

  return (
    <Modal title={editing ? 'Редагувати аніме' : 'Нове аніме'} subtitle="Зміни зберігаються безпосередньо у PostgreSQL" onClose={onClose} wide>
      <form className="modal-body form-stack" onSubmit={submit}>
        <div className="form-grid">
          <label className="field field-wide">Назва аніме <span className="required">*</span>
            <input autoFocus required minLength={1} maxLength={250} value={form.title} onChange={e => update('title', e.target.value)} placeholder="Наприклад, Naruto" />
          </label>
          <label className="field">AniList ID <span className="required">*</span>
            <input required type="number" min="1" step="1" value={form.aniListId} onChange={e => update('aniListId', e.target.value)} placeholder="20" />
          </label>
          <label className="field">Оригінальна назва
            <input maxLength={250} value={form.originalTitle || ''} onChange={e => update('originalTitle', e.target.value)} placeholder="ナルト" />
          </label>
          <label className="field">Кількість епізодів
            <input type="number" min="1" max="100000" step="1" value={form.episodes} onChange={e => update('episodes', e.target.value)} placeholder="220" />
          </label>
          <label className="field">Рейтинг (0–10)
            <input type="number" min="0" max="10" step="0.1" value={form.rating} onChange={e => update('rating', e.target.value)} placeholder="8.0" />
          </label>
        </div>
        <label className="field">Опис
          <textarea rows="4" maxLength={10000} value={form.description || ''} onChange={e => update('description', e.target.value)} placeholder="Короткий опис аніме..." />
        </label>
        <label className="field">Посилання на постер (HTTPS)
          <input type="url" maxLength={2000} value={form.coverImageUrl || ''} onChange={e => update('coverImageUrl', e.target.value)} placeholder="https://..." />
        </label>
        <div className="field">
          <span>Жанри</span>
          <div className="genre-picker">
            {genres.length === 0 ? <span className="muted-small">Жанрів поки немає. Їх можна створити у розділі «Жанри».</span> :
              genres.map(genre => (
                <label key={genre.id} className={`genre-choice ${form.genreIds.includes(genre.id) ? 'selected' : ''}`}>
                  <input type="checkbox" checked={form.genreIds.includes(genre.id)} onChange={() => toggleGenre(genre.id)} />
                  <span>{genre.name}</span>
                </label>
              ))}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="button button-ghost" onClick={onClose}>Скасувати</button>
          <button className="button button-primary" disabled={busy} type="submit">{busy ? <Spinner small /> : <Check size={17} />} {editing ? 'Зберегти зміни' : 'Створити аніме'}</button>
        </div>
      </form>
    </Modal>
  );
}

function GenreEditor({ genre, busy, onSave, onClose }) {
  const [name, setName] = useState(genre?.name || '');
  return (
    <Modal title={genre ? 'Редагувати жанр' : 'Новий жанр'} subtitle="Жанр буде доступний для аніме з каталогу" onClose={onClose}>
      <form className="modal-body form-stack" onSubmit={e => { e.preventDefault(); onSave(name.trim()); }}>
        <label className="field">Назва жанру <span className="required">*</span>
          <input autoFocus required maxLength={100} minLength={1} value={name} onChange={e => setName(e.target.value)} placeholder="Наприклад, Fantasy" />
        </label>
        <div className="modal-actions"><button type="button" className="button button-ghost" onClick={onClose}>Скасувати</button><button className="button button-primary" disabled={busy || !name.trim()} type="submit">{busy ? <Spinner small /> : <Check size={17} />} Зберегти</button></div>
      </form>
    </Modal>
  );
}

function ImportEditor({ busy, onImport, onClose, manga = false }) {
  const [id, setId] = useState('');
  return (
    <Modal title={manga ? 'Імпорт манги з AniList' : 'Імпорт з AniList'} subtitle="Сервер завантажить або оновить інформацію з AniList" onClose={onClose}>
      <form className="modal-body form-stack" onSubmit={e => { e.preventDefault(); onImport(Number(id)); }}>
        <div className="import-info"><ArrowDownToLine size={23} /><div><strong>Автоматичне наповнення</strong><p>{manga ? 'Назва, обкладинка, жанри та кількість розділів буде отримано з AniList.' : 'Назва, опис, рейтинг, жанри та персонажі буде отримано з AniList.'}</p></div></div>
        <label className="field">AniList ID <span className="required">*</span>
          <input autoFocus required type="number" step="1" min="1" value={id} onChange={e => setId(e.target.value)} placeholder={manga ? 'Наприклад, 105778 для Chainsaw Man' : 'Наприклад, 20 для Naruto'} />
        </label>
        <div className="modal-actions"><button type="button" className="button button-ghost" onClick={onClose}>Скасувати</button><button className="button button-primary" disabled={busy || !id} type="submit">{busy ? <Spinner small /> : <ArrowDownToLine size={17} />} Імпортувати</button></div>
      </form>
    </Modal>
  );
}

const BULK_ACTIVE = ['Queued', 'Running', 'Cancelling'];

function BulkImportDialog({ progress, busy, onStart, onCancel, onClose, manga = false }) {
  const [count, setCount] = useState('100');
  const [clear, setClear] = useState(false);
  const [adult, setAdult] = useState(false);
  const active = BULK_ACTIVE.includes(progress?.status);
  const processed = progress?.processed || 0;
  const total = progress?.requested || 0;
  const percent = total ? Math.round(processed / total * 100) : 0;
  const labels = {
    Idle: 'Імпорт ще не запускався',
    Queued: 'Імпорт поставлено в чергу',
    Running: 'Імпорт виконується на сервері',
    Cancelling: 'Зупиняємо імпорт…',
    Completed: 'Імпорт завершено',
    CompletedWithErrors: 'Завершено, але частина записів не імпортована',
    Cancelled: 'Імпорт зупинено',
    Failed: 'Імпорт не вдався',
  };

  return (
    <Modal title={manga ? 'Масовий імпорт манги' : 'Масовий імпорт аніме'} subtitle="AniList → ASP.NET Core → PostgreSQL" onClose={onClose}>
      <div className="modal-body form-stack">
        <div className="import-info"><Database size={23} /><div><strong>{manga ? 'Популярна манга без дублікатів' : 'Популярні аніме без дублікатів'}</strong><p>{manga
          ? 'Сервер завантажить назви, обкладинки, жанри та кількість розділів. Наявні тайтли будуть пропущені. Розділи для читання підтягуються з MangaDex, коли відкрити мангу на сайті.'
          : 'Сервер завантажить назви, описи, рейтинги, жанри та персонажів і створить серії з відео. Наявні AniList ID будуть пропущені.'}</p></div></div>
        {!active && <label className="field">{manga ? 'Скільки найпопулярнішої манги завантажити?' : 'Скільки найпопулярніших аніме завантажити?'}
          <select value={count} onChange={e => setCount(e.target.value)}>
            <option value={manga ? '10' : '20'}>{manga ? '10' : '20'} — швидка перевірка</option>
            <option value="100">100 — початковий каталог</option>
            <option value="500">500 — великий каталог</option>
          </select>
        </label>}
        {!active && <div className="import-options">
          <label className="check-row"><input type="checkbox" checked={clear} onChange={e => setClear(e.target.checked)} /> <span>{`Спочатку видалити все з каталогу ${manga ? 'манги' : 'аніме'} (завантажити заново)`}</span></label>
          {manga && <label className="check-row"><input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} /> <span>Додавати також мангу 18+ (на сайті її можна відфільтрувати)</span></label>}
        </div>}
        <div className="bulk-status" role="status">
          <div className="bulk-status-heading"><strong>{labels[progress?.status] || labels.Idle}</strong>{active && <Spinner small />}</div>
          {total > 0 && <>
            <div className="bulk-progress"><div className="bulk-progress-fill" style={{ width: `${percent}%` }} /></div>
            <div className="bulk-progress-numbers"><span>Оброблено: {processed} / {total}</span><strong>{percent}%</strong></div>
            <div className="bulk-counters"><span>Додано: {progress.imported}</span><span>Пропущено: {progress.skipped}</span><span>Помилки: {progress.failed}</span></div>
          </>}
          {progress?.currentTitle && <p className="muted-small">Зараз: {progress.currentTitle}</p>}
          {progress?.lastError && <p className="bulk-error">{progress.lastError}</p>}
        </div>
        <p className="muted-small">Можна закрити це вікно — імпорт продовжиться на сервері. Уже додані записи залишаться в базі навіть після зупинки.</p>
        <div className="modal-actions">
          <button type="button" className="button button-ghost" onClick={onClose}>Закрити</button>
          {active
            ? <button type="button" className="button button-danger" disabled={busy || progress.status === 'Cancelling'} onClick={onCancel}><X size={17} /> Зупинити імпорт</button>
            : <button type="button" className="button button-primary" disabled={busy} onClick={() => onStart(Number(count), { clear, adult })}>{busy ? <Spinner small /> : <ArrowDownToLine size={17} />} Запустити імпорт</button>}
        </div>
      </div>
    </Modal>
  );
}

function BulkDeleteDialog({ kind, all, count, total, busy, onConfirm, onClose }) {
  const [word, setWord] = useState('');
  const what = kind === 'manga' ? 'манги' : 'аніме';
  const ok = !all || word.trim().toLowerCase() === 'видалити';
  return (
    <Modal title={all ? 'Очистити весь каталог' : 'Видалити вибране'} subtitle="Цю дію неможливо скасувати через адмінпанель" onClose={onClose}>
      <div className="modal-body form-stack">
        <div className="danger-message"><Trash2 size={22} /><p>{all
          ? <>Буде видалено <strong>весь каталог {what}: {total} записів</strong>{kind === 'manga' ? ' разом із розділами та завантаженими сторінками' : ' разом із серіями, коментарями, оцінками та історією переглядів'}. Після цього можна завантажити каталог заново кнопкою «Топ-100/500».</>
          : <>Буде видалено вибраних {what}: <strong>{count}</strong>{kind === 'manga' ? ' разом із розділами та завантаженими сторінками' : ' разом із серіями, коментарями, оцінками та історією переглядів'}. Потім їх можна завантажити знову через імпорт.</>}</p></div>
        {all && <label className="field">Щоб підтвердити, введіть слово <strong>видалити</strong>
          <input autoFocus value={word} onChange={e => setWord(e.target.value)} placeholder="видалити" />
        </label>}
        <div className="modal-actions">
          <button className="button button-ghost" onClick={onClose}>Скасувати</button>
          <button className="button button-danger" onClick={onConfirm} disabled={busy || !ok}>{busy ? <Spinner small /> : <Trash2 size={17} />} {all ? 'Очистити каталог' : `Видалити (${count})`}</button>
        </div>
      </div>
    </Modal>
  );
}

function DeleteDialog({ kind, title, busy, onConfirm, onClose }) {
  return (
    <Modal title="Підтвердити видалення" subtitle="Цю дію неможливо скасувати через адмінпанель" onClose={onClose}>
      <div className="modal-body"><div className="danger-message"><Trash2 size={22} /><p>Видалити {kind === 'genre' ? 'жанр' : kind === 'manga' ? 'мангу' : 'аніме'} <strong>«{title}»</strong>? {kind === 'genre' ? 'Зв’язки жанру з аніме також буде видалено.' : kind === 'manga' ? 'Манга разом з усіма розділами зникне з каталогу.' : 'Цей запис зникне з каталогу.'}</p></div>
        <div className="modal-actions"><button className="button button-ghost" onClick={onClose}>Скасувати</button><button className="button button-danger" onClick={onConfirm} disabled={busy}>{busy ? <Spinner small /> : <Trash2 size={17} />} Видалити</button></div>
      </div>
    </Modal>
  );
}

function RoleDialog({ user, role, busy, onConfirm, onClose }) {
  return (
    <Modal title="Змінити роль" subtitle="Нові права діють одразу, без повторного входу" onClose={onClose}>
      <div className="modal-body form-stack">
        <p className="role-question">Змінити роль користувача <strong data-notranslate>{user.username}</strong> на <strong>{ROLE_LABEL[role]}</strong>?</p>
        <div className="role-explain"><span className={`role-badge role-${role.toLowerCase()}`}>{ROLE_LABEL[role]}</span><p>{ROLE_INFO[role]}</p></div>
        {role === 'Admin' && <div className="danger-message"><Shield size={22} /><p>Адміністратор отримує повний доступ до панелі та може змінювати ролі інших. Надавайте її лише тим, кому довіряєте.</p></div>}
        <div className="modal-actions">
          <button type="button" className="button button-ghost" onClick={onClose}>Скасувати</button>
          <button type="button" className="button button-primary" disabled={busy} onClick={onConfirm}>{busy ? <Spinner small /> : <Check size={17} />} Підтвердити</button>
        </div>
      </div>
    </Modal>
  );
}

function LoginView({ onLogin }) {
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await request('/api/auth/login', {
        method: 'POST', data: { emailOrUsername: identity.trim(), password },
      });
      if (response.user?.role !== 'Admin' && response.user?.role !== 'Moderator') {
        throw new ApiError('Цей обліковий запис не має доступу до адмінпанелі. Потрібна роль Адміністратор або Модератор.', 403);
      }
      onLogin({ token: response.token, user: response.user });
    } catch (e) {
      setError(e.message || 'Помилка входу.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-screen">
      <div className="login-ambient ambient-one" /><div className="login-ambient ambient-two" />
      <header className="login-header"><Brand /><span className="login-header-badge"><Shield size={14} /> ADMIN CONSOLE</span><LangSwitch /></header>
      <main className="login-center">
        <div className="login-decoration"><span className="decoration-star">✦</span><span>YOUR WORLD OF ANIME</span></div>
        <div className="login-panel">
          <div className="login-emblem"><LockKeyhole size={28} strokeWidth={1.6} /></div>
          <div className="login-title"><span className="eyebrow">ЛАСКАВО ПРОСИМО</span><h1>Панель адміністратора</h1><p>Увійди, щоб керувати всесвітом AniComfort</p></div>
          <form onSubmit={submit} className="login-form">
            <label className="field">Логін або електронна пошта
              <input autoComplete="username" autoFocus required value={identity} onChange={e => setIdentity(e.target.value)} placeholder="admin@example.com" />
            </label>
            <label className="field">Пароль
              <span className="password-input"><input required autoComplete="current-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Введіть пароль" /><button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Приховати пароль' : 'Показати пароль'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span>
            </label>
            {error && <div className="auth-error" role="alert">{error}</div>}
            <button type="submit" className="button button-primary login-submit" disabled={busy}>{busy ? <Spinner small /> : <ShieldCheck size={18} />} Увійти в панель <ArrowRight size={17} /></button>
          </form>
          <p className="login-footnote"><LockKeyhole size={13} /> Доступ лише для облікових записів із роллю Admin або Moderator</p>
        </div>
      </main>
      <footer className="login-footer"><span>© AniComfort · Administration</span><span>SECURE ACCESS</span></footer>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [screen, setScreen] = useState('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [overview, setOverview] = useState(null);
  const [anime, setAnime] = useState({ items: [], totalCount: 0, totalPages: 0 });
  const [users, setUsers] = useState({ items: [], totalCount: 0, totalPages: 0 });
  const [genres, setGenres] = useState([]);
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState('');
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [bulkStatus, setBulkStatus] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [manga, setManga] = useState({ items: [], totalCount: 0, totalPages: 0 });
  const [mangaStatus, setMangaStatus] = useState(null);
  const [mangaBusy, setMangaBusy] = useState(false);
  const [selected, setSelected] = useState([]); // вибрані рядки таблиці (id)
  const [summary, setSummary] = useState(null); // скільки матеріалів чекає перевірки (для лічильника в меню)
  const [summaryKey, setSummaryKey] = useState(0);

  const token = session?.token;
  const role = session?.user?.role;
  const isAdmin = role === 'Admin';
  const visibleNav = isAdmin ? NAV : NAV.filter(item => STAFF_SCREENS.includes(item.id));

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 320);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => { setSelected([]); }, [screen, page, debouncedSearch, refreshKey]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4800);
    return () => clearTimeout(timer);
  }, [toast]);

  // Лічильник «На перевірці» в меню: і для адміністратора, і для модератора
  useEffect(() => {
    if (!token) return;
    let active = true;
    async function load() {
      try {
        const data = await request('/api/staff/news/summary', { token });
        if (active) setSummary(data);
      } catch (error) {
        if (active && error.status === 401) setSession(null);
      }
    }
    load();
    const timer = setInterval(load, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [token, summaryKey]);

  useEffect(() => {
    if (!token || !isAdmin) return;
    const controller = new AbortController();
    request('/api/admin/genres', { token, signal: controller.signal })
      .then(data => setGenres(data))
      .catch(error => { if (error.name !== 'AbortError') setPageError(error.message); });
    return () => controller.abort();
  }, [token, isAdmin, refreshKey]);

  useEffect(() => {
    if (!token || !isAdmin) return;
    let active = true;
    async function poll() {
      try {
        const data = await request('/api/admin/anime/import/popular/status', { token });
        if (active) setBulkStatus(data);
      } catch (error) {
        if (active && error.status === 401) setSession(null);
      }
    }
    poll();
    const timer = setInterval(poll, 4000);
    return () => { active = false; clearInterval(timer); };
  }, [token, isAdmin]);

  useEffect(() => {
    if (!token || !isAdmin) return;
    let active = true;
    async function poll() {
      try {
        const data = await request('/api/admin/manga/import/status', { token });
        if (active) setMangaStatus(data);
      } catch (error) {
        if (active && error.status === 401) setSession(null);
      }
    }
    poll();
    const timer = setInterval(poll, 4000);
    return () => { active = false; clearInterval(timer); };
  }, [token, isAdmin]);

  useEffect(() => {
    if (!token || !mangaStatus || mangaStatus.processed === 0) return;
    if (mangaStatus.processed % 10 === 0 || !BULK_ACTIVE.includes(mangaStatus.status)) {
      setRefreshKey(value => value + 1);
    }
  }, [token, mangaStatus?.processed, mangaStatus?.status]);

  useEffect(() => {
    if (!token || !bulkStatus || bulkStatus.processed === 0) return;
    if (bulkStatus.processed % 10 === 0 || !BULK_ACTIVE.includes(bulkStatus.status)) {
      setRefreshKey(value => value + 1);
    }
  }, [token, bulkStatus?.processed, bulkStatus?.status]);

  useEffect(() => {
    if (!token) return;
    // Новини й коментарі завантажують дані самі (вони доступні й модератору), решта екранів — лише адміністратору
    if (!isAdmin || screen === 'news' || screen === 'comments') { setBusy(false); setPageError(''); return; }
    const controller = new AbortController();
    setBusy(true);
    setPageError('');
    let route = '/api/admin/overview';
    if (screen === 'anime') route = `/api/admin/anime?page=${page}&pageSize=12&search=${encodeURIComponent(debouncedSearch)}`;
    if (screen === 'manga') route = `/api/admin/manga?page=${page}&pageSize=12&search=${encodeURIComponent(debouncedSearch)}`;
    if (screen === 'users') route = `/api/admin/users?page=${page}&pageSize=12&search=${encodeURIComponent(debouncedSearch)}`;
    if (screen === 'genres') route = '/api/admin/genres';

    request(route, { token, signal: controller.signal })
      .then(data => {
        if (screen === 'overview') setOverview(data);
        if (screen === 'anime') setAnime(data);
        if (screen === 'manga') setManga(data);
        if (screen === 'users') setUsers(data);
        if (screen === 'genres') setGenres(data);
      })
      .catch(error => {
        if (error.name === 'AbortError') return;
        if (error.status === 401) {
          setSession(null);
          setToast({ type: 'error', message: 'Сеанс завершився. Увійди ще раз.' });
        } else {
          setPageError(error.message);
        }
      })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });

    return () => controller.abort();
  }, [token, isAdmin, screen, debouncedSearch, page, refreshKey]);

  const filteredGenres = useMemo(() => genres.filter(g =>
    g.name.toLocaleLowerCase('uk-UA').includes(search.toLocaleLowerCase('uk-UA'))), [genres, search]);

  function changeScreen(next) {
    setScreen(next);
    setPage(1);
    setSearch('');
    setDebouncedSearch('');
    setMenuOpen(false);
  }

  function showMessage(message, type = 'success') { setToast({ message, type }); }
  function afterChange(message) {
    setModal(null);
    setSaving(false);
    setRefreshKey(v => v + 1);
    showMessage(message);
  }

  async function saveAnime(data) {
    setSaving(true);
    try {
      await request(modal?.item ? `/api/admin/anime/${modal.item.id}` : '/api/admin/anime', {
        token, method: modal?.item ? 'PUT' : 'POST', data,
      });
      afterChange(modal?.item ? 'Аніме успішно оновлено' : 'Аніме додано до каталогу');
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  async function saveGenre(name) {
    setSaving(true);
    try {
      await request(modal?.item ? `/api/admin/genres/${modal.item.id}` : '/api/admin/genres', {
        token, method: modal?.item ? 'PUT' : 'POST', data: { name },
      });
      afterChange(modal?.item ? 'Жанр оновлено' : 'Жанр додано');
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  async function importAnime(id) {
    setSaving(true);
    try {
      const data = await request(`/api/admin/anime/import/${id}`, { token, method: 'POST' });
      afterChange(`«${data.title}» імпортовано з AniList`);
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  async function startBulkImport(count, opts = {}) {
    setBulkBusy(true);
    try {
      if (opts.clear) { await request('/api/admin/anime/delete-all', { token, method: 'POST', data: { confirm: 'delete' } }); setPage(1); setRefreshKey(v => v + 1); }
      const data = await request('/api/admin/anime/import/popular', {
        token, method: 'POST', data: { count },
      });
      setBulkStatus(data);
      showMessage(`Розпочато імпорт топ-${count} аніме`);
    } catch (error) {
      showMessage(error.message, 'error');
    } finally {
      setBulkBusy(false);
    }
  }

  async function cancelBulkImport() {
    setBulkBusy(true);
    try {
      setBulkStatus(await request('/api/admin/anime/import/popular/cancel', { token, method: 'POST' }));
    } catch (error) {
      showMessage(error.message, 'error');
    } finally {
      setBulkBusy(false);
    }
  }

  async function saveManga(data) {
    setSaving(true);
    try {
      await request(modal?.item ? `/api/admin/manga/${modal.item.id}` : '/api/admin/manga', {
        token, method: modal?.item ? 'PUT' : 'POST', data,
      });
      afterChange(modal?.item ? 'Мангу оновлено' : 'Мангу додано до каталогу');
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  async function importManga(id) {
    setSaving(true);
    try {
      const data = await request(`/api/admin/manga/import/${id}`, { token, method: 'POST' });
      afterChange(`«${data.title}» імпортовано з AniList`);
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  async function startMangaImport(count, opts = {}) {
    setMangaBusy(true);
    try {
      if (opts.clear) { await request('/api/admin/manga/delete-all', { token, method: 'POST', data: { confirm: 'delete' } }); setPage(1); setRefreshKey(v => v + 1); }
      const data = await request('/api/admin/manga/import/popular', { token, method: 'POST', data: { count, includeAdult: !!opts.adult } });
      setMangaStatus(data);
      showMessage(`Розпочато імпорт топ-${count} манги`);
    } catch (error) {
      showMessage(error.message, 'error');
    } finally {
      setMangaBusy(false);
    }
  }

  async function cancelMangaImport() {
    setMangaBusy(true);
    try {
      setMangaStatus(await request('/api/admin/manga/import/popular/cancel', { token, method: 'POST' }));
    } catch (error) {
      showMessage(error.message, 'error');
    } finally {
      setMangaBusy(false);
    }
  }

  // Для кожного аніме створює серії 1…N (без демо-відео: його адмін обирає сам у серії)
  async function prepareEpisodes() {
    setBulkBusy(true);
    try {
      const r = await request('/api/admin/episodes/prepare-all', { token, method: 'POST' });
      showMessage(`Готово: створено серій ${r.created}`);
      setRefreshKey(v => v + 1);
    } catch (error) {
      showMessage(error.message, 'error');
    } finally {
      setBulkBusy(false);
    }
  }

  const toggleSelected = id => setSelected(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  const toggleAllSelected = items => setSelected(list => items.length > 0 && items.every(i => list.includes(i.id)) ? [] : items.map(i => i.id));

  // Видалити вибрані записи або весь каталог (аніме чи манги)
  async function bulkDelete() {
    setSaving(true);
    try {
      const base = modal.itemKind === 'manga' ? '/api/admin/manga' : '/api/admin/anime';
      const r = modal.all
        ? await request(`${base}/delete-all`, { token, method: 'POST', data: { confirm: 'delete' } })
        : await request(`${base}/bulk-delete`, { token, method: 'POST', data: { ids: selected } });
      setPage(1);
      afterChange(`Видалено записів: ${r.deleted}`);
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  function expireSession() {
    setSession(null);
    setToast({ type: 'error', message: 'Сеанс завершився. Увійди ще раз.' });
  }

  async function changeRole() {
    setSaving(true);
    try {
      await request(`/api/admin/users/${modal.item.id}/role`, { token, method: 'PUT', data: { role: modal.role } });
      afterChange(`Роль користувача ${modal.item.username} змінено: ${ROLE_LABEL[modal.role]}`);
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  async function deleteItem() {
    setSaving(true);
    try {
      await request(`/api/admin/${modal.itemKind === 'genre' ? 'genres' : modal.itemKind === 'manga' ? 'manga' : 'anime'}/${modal.item.id}`, {
        token, method: 'DELETE',
      });
      afterChange('Запис видалено');
    } catch (error) {
      showMessage(error.message, 'error');
      setSaving(false);
    }
  }

  if (!session) {
    return <LoginView onLogin={next => {
      setSession(next);
      setSummary(null);
      setPage(1);
      setSearch('');
      setDebouncedSearch('');
      setScreen(next.user.role === 'Admin' ? 'overview' : 'news');
    }} />;
  }

  return (
    <div className="app-shell">
      {menuOpen && <button className="mobile-overlay" aria-label="Закрити меню" onClick={() => setMenuOpen(false)} />}
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-head"><Brand /><button className="mobile-menu-close icon-button" onClick={() => setMenuOpen(false)} aria-label="Закрити"><X size={19} /></button></div>
        <div className="sidebar-subtitle"><span className="sidebar-status" /> {isAdmin ? 'АДМІНІСТРУВАННЯ' : 'МОДЕРАЦІЯ'}</div>
        <nav className="sidebar-nav" aria-label="Основне меню">
          <span className="sidebar-section-label">РОБОЧИЙ ПРОСТІР</span>
          {visibleNav.map(({ id, label, Icon }) => (
            <button key={id} className={`nav-link ${screen === id ? 'active' : ''}`} onClick={() => changeScreen(id)}>
              <Icon size={19} strokeWidth={1.9} /><span>{label}</span>
              {id === 'news' && summary?.pending > 0 && <b className="nav-badge" title="Чекають перевірки">{summary.pending}</b>}
              {screen === id && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="access-card"><div className="access-card-icon"><ShieldCheck size={18} /></div><strong>Захищений доступ</strong><p>{isAdmin ? 'Роль адміністратора перевіряється сервером для кожного API-запиту.' : 'Роль модератора перевіряється сервером для кожного API-запиту.'}</p></div>
          <div className="sidebar-user"><div className="user-avatar"><UserAvatar user={session.user} /></div><div className="sidebar-user-info"><strong>{session.user.username}</strong><span>{ROLE_LABEL[role] || role}</span></div><button onClick={() => setSession(null)} className="icon-button logout-button" aria-label="Вийти"><LogOut size={18} /></button></div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button mobile-hamburger" onClick={() => setMenuOpen(true)} aria-label="Відкрити меню"><Menu size={21} /></button><span className="breadcrumb-name">AniComfort</span><ChevronRight size={14} /><strong>{TITLES[screen][0]}</strong></div>
          <div className="topbar-right"><LangSwitch /><div className="topbar-status"><span className="status-led" /> {isAdmin ? 'Адміністративний режим' : 'Режим модератора'}</div><div className="topbar-avatar"><UserAvatar user={session.user} /></div></div>
        </header>

        <div className="main-content">
          <div className="page-intro"><div><div className="eyebrow"><Sparkles size={13} /> ANICOMFORT / CONTROL CENTER</div><h1>{TITLES[screen][0]}</h1><p>{TITLES[screen][1]}</p></div>
            <div className="page-actions"><button className="button button-outline" onClick={() => setRefreshKey(v => v + 1)} disabled={busy}><RefreshCw size={17} className={busy ? 'spin' : ''} /> Оновити</button>{screen === 'anime' && <><button className="button button-outline" onClick={prepareEpisodes} disabled={bulkBusy} title="Створити серії 1…N для всіх аніме"><Film size={17} /> Серії для всіх</button><button className="button button-outline" onClick={() => setModal({ kind: 'bulk' })}><Database size={17} /> Топ-100/500</button><button className="button button-outline" onClick={() => setModal({ kind: 'import' })}><ArrowDownToLine size={17} /> За AniList ID</button><button className="button button-primary" onClick={() => setModal({ kind: 'anime' })}><Plus size={17} /> Додати аніме</button></>}{screen === 'manga' && <><button className="button button-outline" onClick={() => setModal({ kind: 'mangaBulk' })}><Database size={17} /> Топ-100/500</button><button className="button button-outline" onClick={() => setModal({ kind: 'mangaImport' })}><ArrowDownToLine size={17} /> За AniList ID</button><button className="button button-primary" onClick={() => setModal({ kind: 'manga' })}><Plus size={17} /> Додати мангу</button></>}{screen === 'genres' && <button className="button button-primary" onClick={() => setModal({ kind: 'genre' })}><Plus size={17} /> Новий жанр</button>}</div>
          </div>

          {bulkStatus && BULK_ACTIVE.includes(bulkStatus.status) && <div className="bulk-banner" role="status"><Spinner small /><div><strong>Завантаження аніме з AniList</strong><span>{bulkStatus.processed} / {bulkStatus.requested} оброблено · {bulkStatus.imported} додано</span></div><button className="button button-outline" onClick={() => setModal({ kind: 'bulk' })}>Прогрес</button></div>}

          {mangaStatus && BULK_ACTIVE.includes(mangaStatus.status) && <div className="bulk-banner" role="status"><Spinner small /><div><strong>Завантаження манги з AniList</strong><span>{mangaStatus.processed} / {mangaStatus.requested} оброблено · {mangaStatus.imported} додано</span></div><button className="button button-outline" onClick={() => setModal({ kind: 'mangaBulk' })}>Прогрес</button></div>}

          {pageError && <div className="page-error" role="alert"><Shield size={17} /><span>{pageError}</span><button className="icon-button" onClick={() => setRefreshKey(v => v + 1)} aria-label="Спробувати знову"><RefreshCw size={16} /></button></div>}

          {screen === 'overview' && <>
            <section className="welcome-banner"><div className="banner-stars" aria-hidden="true">✦<span>✧</span></div><div className="welcome-content"><span className="banner-kicker">ТВІЙ ПРОСТІР КЕРУВАННЯ</span><h2>Привіт, {session.user.username}! <span>✦</span></h2><p>Усе необхідне для керування каталогом AniComfort — в одному місці.</p><button className="button button-light" onClick={() => changeScreen('anime')}>Перейти до каталогу <ArrowUpRight size={17} /></button></div></section>

            <section className="stats-grid" aria-label="Статистика бази даних">
              {[
                { label: 'Аніме в каталозі', value: overview?.animeCount, Icon: Clapperboard, kind: 'violet' },
                { label: 'Користувачі', value: overview?.userCount, Icon: Users, kind: 'cyan' },
                { label: 'Жанри', value: overview?.genreCount, Icon: Tags, kind: 'pink' },
                { label: 'Персонажі', value: overview?.characterCount, Icon: Film, kind: 'gold' },
              ].map(({ label, value, Icon, kind }) => <div key={label} className="stat-card"><div className={`stat-icon stat-${kind}`}><Icon size={21} /></div><div className="stat-label">{label}</div><div className="stat-value">{busy && !overview ? <Spinner small /> : value ?? '—'}</div><div className="stat-bottom"><span className="tiny-dot" /> Дані з PostgreSQL</div></div>)}
            </section>

            <section className="staff-strip" aria-label="Команда та матеріали">
              <div className="staff-card"><div className="stat-icon stat-cyan"><UserCog size={20} /></div><div><strong>{overview?.moderatorCount ?? '—'}</strong><span>Модераторів</span></div></div>
              <div className="staff-card"><div className="stat-icon stat-violet"><Newspaper size={20} /></div><div><strong>{overview?.newsCount ?? '—'}</strong><span>Новин і статей на сайті</span></div></div>
              <button type="button" className={`staff-card staff-queue ${overview?.pendingNewsCount ? 'has-queue' : ''}`} onClick={() => changeScreen('news')}><div className="stat-icon stat-gold"><Clock size={20} /></div><div><strong>{overview?.pendingNewsCount ?? '—'}</strong><span>Чекають перевірки</span></div><ArrowRight size={17} /></button>
            </section>

            <section className="content-card recent-card"><div className="card-heading"><div><div className="section-eyebrow">КАТАЛОГ</div><h2>Останні додані аніме</h2><p>Найновіші записи у твоїй базі</p></div><button className="button button-quiet" onClick={() => changeScreen('anime')}>Усі аніме <ArrowRight size={16} /></button></div>
              {busy && !overview ? <div className="loading-area"><Spinner /></div> : overview?.recentAnime?.length ? <div className="recent-list">{overview.recentAnime.map(item => <div className="recent-item" key={item.id}><Cover anime={item} size="small" /><div className="recent-title"><strong>{item.title}</strong><span>{item.genres.join(' · ') || 'Без жанрів'}</span></div><span className="rating-chip">★ {safeValue(item.rating)}</span><button className="icon-button" onClick={() => { changeScreen('anime'); setModal({ kind: 'anime', item }); }} aria-label={`Редагувати ${item.title}`}><ArrowUpRight size={17} /></button></div>)}</div> : <EmptyState Icon={Clapperboard} title="Каталог поки порожній" text="Додай перше аніме або імпортуй його з AniList." action={<button className="button button-primary" onClick={() => { changeScreen('anime'); setModal({ kind: 'import' }); }}>Імпортувати аніме <ArrowRight size={16} /></button>} />}
            </section>
            <section className="info-strip"><div className="info-icon"><Database size={21} /></div><div><strong>Реальні дані, без демонстраційних записів</strong><p>Адмінпанель звертається безпосередньо до захищених маршрутів AnimeWiki API.</p></div><ShieldCheck size={19} className="info-shield" /></section>
          </>}

          {screen === 'anime' && <section className="content-card table-card"><div className="card-heading card-heading-tight"><div><div className="section-eyebrow">АНІМЕ</div><h2>Бібліотека контенту</h2><p>{anime.totalCount} записів у каталозі</p></div><div className="search-field"><Search size={18} /><input aria-label="Пошук аніме" placeholder="Пошук за назвою..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></div></div>
            <div className="bulk-bar">{selected.length > 0 ? <><span className="bulk-bar-count">Вибрано: {selected.length}</span><button className="button button-danger" onClick={() => setModal({ kind: 'bulkDelete', itemKind: 'anime', all: false })}><Trash2 size={16} /> Видалити вибрані</button><button className="button button-ghost" onClick={() => setSelected([])}>Зняти вибір</button></> : <span className="muted-small">Познач рядки галочками, щоб видалити їх або завантажити заново.</span>}<button className="button button-outline danger-outline bulk-bar-clear" disabled={!anime.totalCount} onClick={() => setModal({ kind: 'bulkDelete', itemKind: 'anime', all: true })}><Trash2 size={16} /> Очистити весь каталог</button></div>
            {busy ? <div className="loading-area"><Spinner /></div> : anime.items.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th className="check-col"><input type="checkbox" aria-label="Вибрати все на сторінці" checked={anime.items.length > 0 && anime.items.every(i => selected.includes(i.id))} onChange={() => toggleAllSelected(anime.items)} /></th><th>АНІМЕ</th><th>ANILIST ID</th><th>ЖАНРИ</th><th>ЕПІЗОДИ</th><th>РЕЙТИНГ</th><th>ДІЇ</th></tr></thead><tbody>{anime.items.map(item => <tr key={item.id} className={selected.includes(item.id) ? 'row-selected' : ''}><td className="check-col"><input type="checkbox" aria-label={`Вибрати ${item.title}`} checked={selected.includes(item.id)} onChange={() => toggleSelected(item.id)} /></td><td><div className="table-anime"><Cover anime={item} size="small" /><div><strong>{item.title}</strong><span>{item.originalTitle || `ID: ${item.id}`}</span></div></div></td><td><span className="code-pill">#{item.aniListId}</span></td><td><div className="tag-group">{item.genres.length ? item.genres.slice(0, 2).map(g => <span key={g} className="tag-chip">{g}</span>) : <span className="muted-small">—</span>}{item.genres.length > 2 && <span className="tag-chip">+{item.genres.length - 2}</span>}</div></td><td>{safeValue(item.episodes)}</td><td><span className="rating-chip">★ {safeValue(item.rating)}</span></td><td><div className="row-actions"><button className="icon-button" onClick={() => setModal({ kind: 'episodes', item })} aria-label={`Серії: ${item.title}`} title="Серії та джерела"><Film size={16} /></button><button className="icon-button" onClick={() => setModal({ kind: 'anime', item })} aria-label={`Редагувати ${item.title}`} title="Редагувати"><Edit3 size={16} /></button><button className="icon-button danger-icon" onClick={() => setModal({ kind: 'delete', item, itemKind: 'anime' })} aria-label={`Видалити ${item.title}`} title="Видалити"><Trash2 size={16} /></button></div></td></tr>)}</tbody></table></div> : <EmptyState Icon={Search} title="Нічого не знайдено" text={search ? 'Спробуй іншу назву аніме.' : 'Каталог порожній. Почни з імпорту AniList.'} />}
            <Pagination current={page} total={anime.totalPages} onChange={setPage} />
          </section>}

          {screen === 'manga' && <ChapterSyncCard token={token} onDone={() => setRefreshKey(v => v + 1)} />}

          {screen === 'manga' && <section className="content-card table-card"><div className="card-heading card-heading-tight"><div><div className="section-eyebrow">МАНГА</div><h2>Бібліотека манги</h2><p>{manga.totalCount} записів у каталозі</p></div><div className="search-field"><Search size={18} /><input aria-label="Пошук манги" placeholder="Пошук за назвою..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></div></div>
            <div className="bulk-bar">{selected.length > 0 ? <><span className="bulk-bar-count">Вибрано: {selected.length}</span><button className="button button-danger" onClick={() => setModal({ kind: 'bulkDelete', itemKind: 'manga', all: false })}><Trash2 size={16} /> Видалити вибрані</button><button className="button button-ghost" onClick={() => setSelected([])}>Зняти вибір</button></> : <span className="muted-small">Познач рядки галочками, щоб видалити їх або завантажити заново.</span>}<button className="button button-outline danger-outline bulk-bar-clear" disabled={!manga.totalCount} onClick={() => setModal({ kind: 'bulkDelete', itemKind: 'manga', all: true })}><Trash2 size={16} /> Очистити весь каталог</button></div>
            {busy ? <div className="loading-area"><Spinner /></div> : manga.items.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th className="check-col"><input type="checkbox" aria-label="Вибрати все на сторінці" checked={manga.items.length > 0 && manga.items.every(i => selected.includes(i.id))} onChange={() => toggleAllSelected(manga.items)} /></th><th>МАНГА</th><th>ВІК</th><th>ANILIST ID</th><th>ЖАНРИ</th><th>РОЗДІЛИ / ТОМИ</th><th>НА САЙТІ</th><th>ДІЇ</th></tr></thead><tbody>{manga.items.map(item => <tr key={item.id} className={selected.includes(item.id) ? 'row-selected' : ''}><td className="check-col"><input type="checkbox" aria-label={`Вибрати ${item.title}`} checked={selected.includes(item.id)} onChange={() => toggleSelected(item.id)} /></td><td><div className="table-anime"><Cover anime={{ id: item.id, title: item.title, coverImageUrl: item.cover }} size="small" /><div><strong>{item.title}</strong><span>{item.native || `ID: ${item.id}`}</span></div></div></td><td><span className={`age-pill ${item.ageRating === '18+' ? 'adult' : ''}`}>{item.ageRating || '—'}</span></td><td><span className="code-pill">{item.id >= 1000000 ? 'власна' : `#${item.id}`}</span></td><td><div className="tag-group">{item.genres.length ? item.genres.slice(0, 2).map(g => <span key={g} className="tag-chip">{g}</span>) : <span className="muted-small">—</span>}{item.genres.length > 2 && <span className="tag-chip">+{item.genres.length - 2}</span>}</div></td><td>{safeValue(item.chapters)} / {safeValue(item.volumes)}</td><td><span className="code-pill">{item.chaptersCount ? `${item.chaptersCount} розд.` : 'демо'}</span></td><td><div className="row-actions"><button className="icon-button" onClick={() => setModal({ kind: 'chapters', item })} aria-label={`Розділи: ${item.title}`} title="Розділи для читання"><BookOpen size={16} /></button><button className="icon-button" onClick={() => setModal({ kind: 'manga', item })} aria-label={`Редагувати ${item.title}`} title="Редагувати"><Edit3 size={16} /></button><button className="icon-button danger-icon" onClick={() => setModal({ kind: 'delete', item, itemKind: 'manga' })} aria-label={`Видалити ${item.title}`} title="Видалити"><Trash2 size={16} /></button></div></td></tr>)}</tbody></table></div> : <EmptyState Icon={BookOpen} title="Нічого не знайдено" text={search ? 'Спробуй іншу назву манги.' : 'Каталог манги порожній. Почни з імпорту AniList.'} />}
            <Pagination current={page} total={manga.totalPages} onChange={setPage} />
          </section>}

          {screen === 'genres' && <section className="content-card"><div className="card-heading card-heading-tight"><div><div className="section-eyebrow">КАТЕГОРІЇ</div><h2>Жанри каталогу</h2><p>{genres.length} жанрів у базі</p></div><div className="search-field"><Search size={18} /><input aria-label="Пошук жанрів" placeholder="Знайти жанр..." value={search} onChange={e => setSearch(e.target.value)} /></div></div>
            {busy ? <div className="loading-area"><Spinner /></div> : filteredGenres.length ? <div className="genre-grid">{filteredGenres.map(genre => <div className="genre-card" key={genre.id}><div className="genre-icon"><Tags size={20} /></div><div className="genre-content"><h3>{genre.name}</h3><span>{`${genre.animeCount} аніме · ${genre.mangaCount ?? 0} манги`}</span></div><div className="genre-actions"><button className="icon-button" onClick={() => setModal({ kind: 'genre', item: genre })} aria-label={`Редагувати жанр ${genre.name}`}><Edit3 size={16} /></button><button className="icon-button danger-icon" onClick={() => setModal({ kind: 'delete', item: genre, itemKind: 'genre' })} aria-label={`Видалити жанр ${genre.name}`}><Trash2 size={16} /></button></div></div>)}</div> : <EmptyState Icon={Tags} title="Жанрів не знайдено" text="Додай перший жанр або зміни пошуковий запит." />}
          </section>}

          {screen === 'news' && <NewsScreen token={token} refreshKey={refreshKey} onChanged={() => setSummaryKey(v => v + 1)} notify={showMessage} onUnauthorized={expireSession} />}

          {screen === 'comments' && <CommentsScreen token={token} refreshKey={refreshKey} notify={showMessage} onUnauthorized={expireSession} />}

          {screen === 'users' && <><section className="role-legend" aria-label="Ролі на сайті">
            {['User', 'Moderator', 'Admin'].map(r => <div className="role-legend-item" key={r}><span className={`role-badge role-${r.toLowerCase()}`}>{r === 'Admin' ? <ShieldCheck size={13} /> : r === 'Moderator' ? <UserCog size={13} /> : <UserRound size={13} />}{ROLE_LABEL[r]}</span><p>{ROLE_INFO[r]}</p></div>)}
          </section><section className="content-card table-card"><div className="card-heading card-heading-tight"><div><div className="section-eyebrow">СПІЛЬНОТА</div><h2>Користувачі AniComfort</h2><p>{users.totalCount} облікових записів</p></div><div className="search-field"><Search size={18} /><input aria-label="Пошук користувачів" placeholder="Ім’я або email..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></div></div>
            {busy ? <div className="loading-area"><Spinner /></div> : users.items.length ? <div className="table-scroll"><table className="data-table users-table"><thead><tr><th>КОРИСТУВАЧ</th><th>EMAIL</th><th>РОЛЬ</th><th>ЗМІНИТИ РОЛЬ</th><th>ДАТА РЕЄСТРАЦІЇ</th></tr></thead><tbody>{users.items.map(user => <tr key={user.id}><td><div className="table-person"><span className="user-avatar user-avatar-row"><UserAvatar user={user} /></span><div><strong>{user.username}</strong><span>ID: {user.id}</span></div></div></td><td>{user.email}</td><td><span className={`role-badge role-${String(user.role).toLowerCase()}`}>{user.role === 'Admin' ? <ShieldCheck size={13} /> : user.role === 'Moderator' ? <UserCog size={13} /> : <UserRound size={13} />}{ROLE_LABEL[user.role] || user.role}</span></td><td><select className="role-select" aria-label={`Роль користувача ${user.username}`} value={user.role} disabled={user.id === session.user.id} title={user.id === session.user.id ? 'Свою роль змінити не можна' : 'Змінити роль'} onChange={e => setModal({ kind: 'role', item: user, role: e.target.value })}><option value="User">Користувач</option><option value="Moderator">Модератор</option><option value="Admin">Адміністратор</option></select></td><td>{formatDate(user.createdAt)}</td></tr>)}</tbody></table></div> : <EmptyState Icon={Users} title="Користувачів не знайдено" text="Спробуй інший пошуковий запит." />}
            <Pagination current={page} total={users.totalPages} onChange={setPage} />
            <div className="table-footnote"><LockKeyhole size={15} /> Паролі та їхні хеші не передаються до адмінпанелі.</div>
          </section></>}
        </div>
        <footer className="app-footer"><span>© AniComfort · Admin panel</span><span>ASP.NET Core 8 · PostgreSQL</span></footer>
      </main>

      {toast && <div className={`toast ${toast.type === 'error' ? 'toast-error' : ''}`} role="status"><div className="toast-icon">{toast.type === 'error' ? <Shield size={18} /> : <Check size={18} />}</div><span>{toast.message}</span><button aria-label="Закрити повідомлення" onClick={() => setToast(null)}><X size={15} /></button></div>}
      {modal?.kind === 'episodes' && <Modal wide title="Серії та джерела" subtitle={modal.item.title} onClose={() => setModal(null)}><EpisodeManager anime={modal.item} token={token} /></Modal>}
      {modal?.kind === 'anime' && <AnimeEditor key={`anime-${modal.item?.id || 'new'}`} anime={modal.item} genres={genres} busy={saving} onSave={saveAnime} onClose={() => setModal(null)} />}
      {modal?.kind === 'genre' && <GenreEditor key={`genre-${modal.item?.id || 'new'}`} genre={modal.item} busy={saving} onSave={saveGenre} onClose={() => setModal(null)} />}
      {modal?.kind === 'import' && <ImportEditor busy={saving} onImport={importAnime} onClose={() => setModal(null)} />}
      {modal?.kind === 'bulk' && <BulkImportDialog progress={bulkStatus} busy={bulkBusy} onStart={startBulkImport} onCancel={cancelBulkImport} onClose={() => setModal(null)} />}
      {modal?.kind === 'manga' && <MangaEditor key={`manga-${modal.item?.id || 'new'}`} item={modal.item} genres={genres} busy={saving} onSave={saveManga} onClose={() => setModal(null)} />}
      {modal?.kind === 'chapters' && <ChaptersModal manga={modal.item} token={token} onClose={() => { setModal(null); setRefreshKey(v => v + 1); }} />}
      {modal?.kind === 'mangaImport' && <ImportEditor manga busy={saving} onImport={importManga} onClose={() => setModal(null)} />}
      {modal?.kind === 'mangaBulk' && <BulkImportDialog manga progress={mangaStatus} busy={mangaBusy} onStart={startMangaImport} onCancel={cancelMangaImport} onClose={() => setModal(null)} />}
      {modal?.kind === 'bulkDelete' && <BulkDeleteDialog kind={modal.itemKind} all={modal.all} count={selected.length} total={modal.itemKind === 'manga' ? manga.totalCount : anime.totalCount} busy={saving} onConfirm={bulkDelete} onClose={() => setModal(null)} />}
      {modal?.kind === 'role' && <RoleDialog user={modal.item} role={modal.role} busy={saving} onConfirm={changeRole} onClose={() => setModal(null)} />}
      {modal?.kind === 'delete' && <DeleteDialog kind={modal.itemKind} title={modal.item.title || modal.item.name} busy={saving} onConfirm={deleteItem} onClose={() => setModal(null)} />}
    </div>
  );
}
