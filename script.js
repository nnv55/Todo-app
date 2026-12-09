import {
  fetchTodosPage, createTodoOnServer, updateTodoOnServer, deleteTodoOnServer, translateToRussian, setLogger,
} from './api.js';
import {
  validateTitle, createTask, toggleTask, updateTask, removeTask, clearCompleted, countActive,
  filterTasks, parseStoredTasks, nextSkip,
} from './utils.js';

const KEYS = { tasks: 'todo_tasks_v1', skip: 'todo_skip_v1' };
const MAX_LOG = 8;

const $ = (id) => document.getElementById(id);
const el = {
  app: $('app'), sync: $('sync'), status: $('status'),
  form: $('add-form'), input: $('new-title'), addError: $('add-error'),
  filters: document.querySelectorAll('.filter'),
  list: $('list'), empty: $('empty'), left: $('left'),
  btnClear: $('btn-clear'), btnImport: $('btn-import'),
  logList: $('log-list'), logEmpty: $('log-empty'),
};

/* ---------- localStorage (с защитой от ошибок) ---------- */
function loadTasks() {
  try { return parseStoredTasks(localStorage.getItem(KEYS.tasks)); } catch { return []; }
}
function loadSkip() {
  try {
    const value = JSON.parse(localStorage.getItem(KEYS.skip));
    return Number.isFinite(value) ? value : 0;
  } catch { return 0; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* хранилище недоступно */ }
}

/* ---------- состояние ---------- */
const state = {
  tasks: loadTasks(),
  filter: 'all',
  editingId: null,
  editError: '',
  skip: loadSkip(),
  pending: 0,
  syncState: 'idle', // idle | ok | error
  importing: false,
  log: [],
  translatorPausedUntil: 0,
};

function persist() { save(KEYS.tasks, state.tasks); }

/* ---------- журнал запросов ---------- */
setLogger((entry) => {
  state.log.unshift({ ...entry, time: new Date().toLocaleTimeString('ru-RU') });
  state.log = state.log.slice(0, MAX_LOG);
  renderLog();
});

function renderLog() {
  el.logList.innerHTML = '';
  el.logEmpty.hidden = state.log.length > 0;
  state.log.forEach((entry) => {
    const li = document.createElement('li');
    if (!entry.ok) li.className = 'is-fail';
    const time = document.createElement('time');
    time.textContent = entry.time;
    li.append(time, document.createTextNode(entry.text));
    el.logList.appendChild(li);
  });
}

/* ---------- сообщения ---------- */
function showStatus(message, kind = 'info') {
  el.status.textContent = message;
  el.status.className = `status is-${kind}`;
  el.status.hidden = false;
}
function clearStatus() { el.status.hidden = true; el.status.textContent = ''; }

function renderSync() {
  const busy = state.pending > 0 || state.importing;
  el.app.setAttribute('aria-busy', String(busy));
  el.sync.className = 'sync';
  if (busy) { el.sync.textContent = 'Синхронизация…'; el.sync.classList.add('is-busy'); }
  else if (state.syncState === 'ok') { el.sync.textContent = '✓ Синхронизировано с сервером'; el.sync.classList.add('is-ok'); }
  else if (state.syncState === 'error') { el.sync.textContent = 'Нет связи с сервером'; el.sync.classList.add('is-error'); }
  else el.sync.textContent = '';
  el.btnImport.disabled = state.importing;
  el.btnImport.textContent = state.importing ? 'Загрузка…' : 'Загрузить примеры с сервера';
}

/* ---------- отрисовка ---------- */
function iconButton(label, ariaLabel, onClick, extra = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn btn-small ${extra}`.trim();
  b.textContent = label;
  b.setAttribute('aria-label', ariaLabel);
  b.addEventListener('click', onClick);
  return b;
}

function renderTask(task) {
  const li = document.createElement('li');
  li.className = `task${task.completed ? ' is-done' : ''}`;

  if (state.editingId === task.id) {
    const box = document.createElement('div');
    box.className = 'edit-box';
    const row = document.createElement('div');
    row.className = 'edit-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = task.title;
    input.maxLength = 200;
    input.setAttribute('aria-label', 'Изменить текст задачи');
    if (state.editError) input.classList.add('is-invalid');
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); saveEdit(task.id, input.value); }
      if (event.key === 'Escape') cancelEdit();
    });
    row.append(
      input,
      iconButton('Сохранить', 'Сохранить изменения', () => saveEdit(task.id, input.value), 'btn-primary'),
      iconButton('Отмена', 'Отменить редактирование', cancelEdit),
    );
    box.appendChild(row);
    if (state.editError) {
      const err = document.createElement('p');
      err.className = 'field-error';
      err.setAttribute('role', 'alert');
      err.textContent = state.editError;
      box.appendChild(err);
    }
    li.appendChild(box);
    setTimeout(() => { input.focus(); input.select(); }, 0);
    return li;
  }

  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = task.completed;
  check.setAttribute('aria-label', `Выполнено: ${task.title}`);
  check.addEventListener('change', () => toggle(task.id));

  const title = document.createElement('span');
  title.className = 'task-title';
  title.textContent = task.title;

  li.append(check, title);
  if (task.syncError) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = 'не синхронизировано';
    li.appendChild(badge);
  }
  const actions = document.createElement('div');
  actions.className = 'task-actions';
  actions.append(
    iconButton('Изменить', `Изменить задачу «${task.title}»`, () => startEdit(task.id)),
    iconButton('Удалить', `Удалить задачу «${task.title}»`, () => remove(task.id)),
  );
  li.appendChild(actions);
  return li;
}

function render() {
  const visible = filterTasks(state.tasks, state.filter);
  el.list.innerHTML = '';
  visible.forEach((task) => el.list.appendChild(renderTask(task)));

  if (!state.tasks.length) {
    el.empty.textContent = 'Список пуст. Добавьте первую задачу или загрузите примеры с сервера.';
    el.empty.hidden = false;
  } else if (!visible.length) {
    el.empty.textContent = 'В этом разделе пока ничего нет.';
    el.empty.hidden = false;
  } else {
    el.empty.hidden = true;
  }

  const active = countActive(state.tasks);
  el.left.textContent = state.tasks.length ? `Осталось: ${active}` : '';
  el.btnClear.hidden = !state.tasks.length;
  el.btnClear.disabled = !state.tasks.some((t) => t.completed);
  el.filters.forEach((btn) => {
    const on = btn.dataset.filter === state.filter;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  renderSync();
}

/* ---------- синхронизация с API ---------- */
/** Выполняет запрос к серверу; при сбое помечает задачу и предупреждает пользователя. Локальные данные не теряются. */
async function runSync(taskId, job) {
  state.pending++;
  renderSync();
  try {
    await job();
    state.syncState = 'ok';
    if (taskId) state.tasks = updateTask(state.tasks, taskId, { syncError: false });
  } catch (error) {
    state.syncState = 'error';
    if (taskId) state.tasks = updateTask(state.tasks, taskId, { syncError: true });
    showStatus(`Изменение сохранено на устройстве, но сервер не ответил: ${error.message}.`, 'warn');
  } finally {
    state.pending--;
    persist();
    render();
  }
}

/* ---------- действия ---------- */
function setAddError(message) {
  el.addError.textContent = message;
  el.addError.hidden = !message;
  el.input.classList.toggle('is-invalid', Boolean(message));
  el.input.setAttribute('aria-invalid', String(Boolean(message)));
}

function addTask(raw) {
  const check = validateTitle(raw, state.tasks);
  setAddError(check.error);
  if (!check.ok) return;
  clearStatus();
  const task = createTask(check.value);
  state.tasks = [task, ...state.tasks];
  el.input.value = '';
  persist();
  render();
  runSync(task.id, () => createTodoOnServer(task.title)); // POST
}

function toggle(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) return;
  clearStatus();
  const completed = !task.completed;
  state.tasks = toggleTask(state.tasks, id);
  persist();
  render();
  if (task.serverId !== null) runSync(id, () => updateTodoOnServer(task.serverId, { completed })); // PUT
}

function startEdit(id) { state.editingId = id; state.editError = ''; render(); }
function cancelEdit() { state.editingId = null; state.editError = ''; render(); }

function saveEdit(id, raw) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) return;
  const check = validateTitle(raw, state.tasks, id);
  if (!check.ok) { state.editError = check.error; render(); return; }
  state.editingId = null;
  state.editError = '';
  clearStatus();
  if (check.value === task.title) { render(); return; }
  state.tasks = updateTask(state.tasks, id, { title: check.value });
  persist();
  render();
  if (task.serverId !== null) runSync(id, () => updateTodoOnServer(task.serverId, { todo: check.value })); // PUT
}

function remove(id) {
  const task = state.tasks.find((t) => t.id === id);
  if (!task) return;
  clearStatus();
  state.tasks = removeTask(state.tasks, id);
  persist();
  render();
  if (task.serverId !== null) runSync(null, () => deleteTodoOnServer(task.serverId)); // DELETE
}

function clearDone() {
  const done = state.tasks.filter((t) => t.completed);
  if (!done.length) return;
  clearStatus();
  state.tasks = clearCompleted(state.tasks);
  persist();
  render();
  const synced = done.filter((t) => t.serverId !== null);
  if (synced.length) runSync(null, () => Promise.all(synced.map((t) => deleteTodoOnServer(t.serverId))));
}

/* ---------- загрузка примеров (GET) + перевод ---------- */
async function localizeTitle(title) {
  if (Date.now() < state.translatorPausedUntil) return { title, translated: false };
  try {
    return { title: await translateToRussian(title), translated: true };
  } catch {
    state.translatorPausedUntil = Date.now() + 60000; // не долбим сервис минуту после сбоя
    return { title, translated: false };
  }
}

async function importSamples() {
  if (state.importing) return;
  state.importing = true;
  clearStatus();
  renderSync();
  try {
    const { todos, total } = await fetchTodosPage(state.skip, 5); // GET
    const known = new Set(state.tasks.map((t) => t.serverId).filter((id) => id !== null));
    const fresh = todos.filter((t) => !known.has(t.serverId));
    const localized = await Promise.all(fresh.map((t) => localizeTitle(t.title)));
    const now = Date.now();
    const added = fresh.map((t, i) => createTask(localized[i].title, {
      now: now + i, serverId: t.serverId, completed: t.completed,
    }));
    state.tasks = [...added, ...state.tasks];
    state.skip = nextSkip(state.skip, total);
    save(KEYS.skip, state.skip);
    persist();
    state.syncState = 'ok';
    if (localized.some((l) => !l.translated)) {
      showStatus('Перевод на русский сейчас недоступен, часть задач показана на английском.', 'warn');
    } else if (!added.length) {
      showStatus('Эти примеры уже добавлены. Нажмите ещё раз, чтобы загрузить следующие.', 'info');
    }
  } catch (error) {
    state.syncState = 'error';
    showStatus(`Не удалось загрузить примеры: ${error.message}.`, 'error');
  } finally {
    state.importing = false;
    render();
  }
}

/* ---------- события ---------- */
el.form.addEventListener('submit', (event) => { event.preventDefault(); addTask(el.input.value); });
el.input.addEventListener('input', () => { if (!el.addError.hidden) setAddError(''); });
el.filters.forEach((btn) => btn.addEventListener('click', () => {
  state.filter = btn.dataset.filter;
  state.editingId = null;
  state.editError = '';
  render();
}));
el.btnClear.addEventListener('click', clearDone);
el.btnImport.addEventListener('click', importSamples);

render();
renderLog();
