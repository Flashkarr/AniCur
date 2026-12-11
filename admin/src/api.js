const base = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function request(path, { token, method = 'GET', data, form, signal } = {}) {
  let response;
  try {
    response = await fetch(`${base}${path}`, {
      method,
      signal,
      headers: {
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(form ? { body: form } : data === undefined ? {} : { body: JSON.stringify(data) }),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Немає з’єднання з бекендом. Перевір, чи запущений API на порту 5080.', 0);
  }

  const raw = await response.text();
  let payload = null;
  if (raw) {
    try { payload = JSON.parse(raw); }
    catch { throw new ApiError('Сервер повернув некоректну відповідь.', response.status); }
  }

  if (!response.ok) {
    const errors = payload?.errors
      ? Object.values(payload.errors).flat().join(' ')
      : null;
    const fallback = response.status === 401 ? 'Сеанс завершено. Увійди ще раз.'
      : response.status === 403 ? 'Недостатньо прав для цієї дії.'
        : response.status === 404 && !payload?.message ? 'Метод API не знайдено (404). Оновіть код бекенду та перезапустіть dotnet run.'
        : response.status === 429 ? 'Забагато запитів. Спробуй трохи пізніше.'
          : `Помилка сервера (${response.status}).`;
    throw new ApiError(errors || payload?.message || payload?.title || fallback, response.status);
  }
  return payload;
}

export const formatDate = (date) => date
  ? new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date))
  : '—';

export const safeValue = (value) => value === null || value === undefined || value === '' ? '—' : value;
