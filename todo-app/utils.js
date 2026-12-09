// Чистые функции без обращения к DOM и сети: их легко тестировать в Node.js.

export const MAX_TITLE = 200;

export function normalizeTitle(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ');
}

/** Проверка текста задачи: не пусто, не длиннее лимита, без дубликатов. */
export function validateTitle(raw, tasks = [], excludeId = null) {
  const value = normalizeTitle(raw);
  if (!value) return { ok: false, value, error: 'Введите текст задачи.' };
  if (value.length > MAX_TITLE) return { ok: false, value, error: `Не более ${MAX_TITLE} символов.` };
  const duplicate = tasks.some((t) => t.id !== excludeId && t.title.toLowerCase() === value.toLowerCase());
  if (duplicate) return { ok: false, value, error: 'Такая задача уже есть.' };
  return { ok: true, value, error: '' };
}

export function makeId(now = Date.now(), rng = Math.random) {
  return `t-${now.toString(36)}-${Math.floor(rng() * 1e6).toString(36)}`;
}

export function createTask(title, { now = Date.now(), id, serverId = null, completed = false } = {}) {
  return { id: id ?? makeId(now), title, completed, serverId, createdAt: now, syncError: false };
}

export const toggleTask = (tasks, id) => tasks.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t));
export const updateTask = (tasks, id, patch) => tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
export const removeTask = (tasks, id) => tasks.filter((t) => t.id !== id);
export const clearCompleted = (tasks) => tasks.filter((t) => !t.completed);
export const countActive = (tasks) => tasks.filter((t) => !t.completed).length;

/** filter: 'all' | 'active' | 'done' */
export function filterTasks(tasks, filter) {
  if (filter === 'active') return tasks.filter((t) => !t.completed);
  if (filter === 'done') return tasks.filter((t) => t.completed);
  return tasks;
}

/** Приводит задачу из ответа DummyJSON к формату приложения. */
export function normalizeApiTodo(raw) {
  if (!raw || typeof raw.todo !== 'string') return null;
  const title = normalizeTitle(raw.todo);
  if (!title || !Number.isFinite(raw.id)) return null;
  return { serverId: raw.id, title, completed: Boolean(raw.completed) };
}

/** Безопасно разбирает сохранённые задачи: выбрасывает всё, что не похоже на задачу. */
export function parseStoredTasks(raw) {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value
      .filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string' && t.title.trim())
      .map((t) => ({
        id: t.id,
        title: t.title,
        completed: Boolean(t.completed),
        serverId: Number.isFinite(t.serverId) ? t.serverId : null,
        createdAt: Number.isFinite(t.createdAt) ? t.createdAt : 0,
        syncError: Boolean(t.syncError),
      }));
  } catch {
    return [];
  }
}

/** Смещение для следующей порции примеров с сервера (по кругу). */
export function nextSkip(skip, total, page = 5) {
  const next = skip + page;
  return !Number.isFinite(total) || next >= total ? 0 : next;
}

/** Строка журнала: «GET /todos?limit=5 · 200 · 120 мс». */
export function formatLogEntry({ method, path, status, ms }) {
  return `${method} ${path} · ${status} · ${ms} мс`;
}

/** Разбивает длинный текст на части (по предложениям) не длиннее max символов. */
export function splitIntoChunks(text, max = 450) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (clean.length <= max) return [clean];
  const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) || [clean];
  const chunks = [];
  let current = '';
  const push = () => { if (current.trim()) chunks.push(current.trim()); current = ''; };
  for (const sentence of sentences) {
    if (sentence.length > max) {
      push();
      let part = '';
      for (const word of sentence.split(/\s+/)) {
        if ((part + ' ' + word).trim().length > max) { chunks.push(part.trim()); part = word; }
        else part = (part + ' ' + word).trim();
      }
      if (part) chunks.push(part.trim());
    } else if ((current + sentence).length > max) {
      push();
      current = sentence;
    } else {
      current += sentence;
    }
  }
  push();
  return chunks;
}

/** API перевода иногда отдаёт HTML-сущности (&#39; &quot;): превращаем их в обычные символы. */
export function decodeEntities(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
