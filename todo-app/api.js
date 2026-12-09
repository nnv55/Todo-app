import { normalizeApiTodo, splitIntoChunks, decodeEntities, formatLogEntry } from './utils.js';

const TIMEOUT_MS = 8000;
// Учебный сервер DummyJSON: поддерживает GET, POST, PUT и DELETE для задач,
// но изменения не сохраняет (это имитация записи).
const BASE = 'https://dummyjson.com/todos';
// Перевод примеров на русский: MyMemory (бесплатно, без ключа).
const TRANSLATE_URL = 'https://api.mymemory.translated.net/get';

let logger = () => {};
/** Подписка на журнал запросов: получает { method, path, status, ms, ok, text }. */
export function setLogger(fn) { logger = fn; }

async function withTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('превышено время ожидания ответа');
    if (error instanceof TypeError) throw new Error('нет подключения к интернету');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Запрос к API задач с таймаутом, проверкой статуса и записью в журнал. */
async function request(method, path = '', body) {
  const started = performance.now();
  const entry = { method, path: `/todos${path}`, status: '—', ok: false };
  try {
    const response = await withTimeout(`${BASE}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    entry.status = response.status;
    entry.ok = response.ok;
    if (!response.ok) throw new Error(`ошибка сервера (HTTP ${response.status})`);
    return await response.json();
  } finally {
    entry.ms = Math.round(performance.now() - started);
    entry.text = formatLogEntry(entry);
    logger(entry);
  }
}

/** GET: порция готовых задач. */
export async function fetchTodosPage(skip, limit = 5) {
  const data = await request('GET', `?limit=${limit}&skip=${skip}`);
  const todos = (data.todos || []).map(normalizeApiTodo).filter(Boolean);
  if (!todos.length) throw new Error('сервер вернул пустой список');
  return { todos, total: Number(data.total) };
}

/** POST: создание задачи на сервере. */
export const createTodoOnServer = (title) => request('POST', '/add', { todo: title, completed: false, userId: 5 });
/** PUT: изменение задачи ({ completed } или { todo }). */
export const updateTodoOnServer = (serverId, patch) => request('PUT', `/${serverId}`, patch);
/** DELETE: удаление задачи. */
export const deleteTodoOnServer = (serverId) => request('DELETE', `/${serverId}`);

/** Перевод английского текста на русский. Бросает ошибку, если сервис недоступен. */
export async function translateToRussian(text) {
  const result = [];
  for (const part of splitIntoChunks(text)) {
    const url = `${TRANSLATE_URL}?q=${encodeURIComponent(part)}&langpair=${encodeURIComponent('en|ru')}`;
    const response = await withTimeout(url);
    if (!response.ok) throw new Error('перевод недоступен');
    const data = await response.json();
    const translated = data.responseData && data.responseData.translatedText;
    const bad =
      data.quotaFinished ||
      Number(data.responseStatus) !== 200 ||
      typeof translated !== 'string' ||
      !translated.trim() ||
      /MYMEMORY WARNING|INVALID/i.test(translated);
    if (bad) throw new Error('перевод недоступен');
    result.push(decodeEntities(translated.trim()));
  }
  return result.join(' ');
}
