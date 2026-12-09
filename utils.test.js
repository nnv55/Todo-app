import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTitle, validateTitle, makeId, createTask, toggleTask, updateTask, removeTask, clearCompleted,
  countActive, filterTasks, normalizeApiTodo, parseStoredTasks, nextSkip, formatLogEntry,
  splitIntoChunks, decodeEntities, MAX_TITLE,
} from './utils.js';

const mk = (id, title, completed = false) => ({ id, title, completed, serverId: null, createdAt: 0, syncError: false });

test('normalizeTitle убирает лишние пробелы', () => {
  assert.equal(normalizeTitle('  Купить   хлеб \n'), 'Купить хлеб');
  assert.equal(normalizeTitle(null), '');
});

test('validateTitle: пустая строка, длина, дубликаты, успех', () => {
  const tasks = [mk('1', 'Купить хлеб')];
  assert.equal(validateTitle('   ', tasks).error, 'Введите текст задачи.');
  assert.equal(validateTitle('x'.repeat(MAX_TITLE + 1), tasks).ok, false);
  assert.equal(validateTitle('купить ХЛЕБ', tasks).error, 'Такая задача уже есть.');
  assert.equal(validateTitle('Купить хлеб', tasks, '1').ok, true); // та же задача при редактировании
  assert.deepEqual(validateTitle('  Выучить   JS ', tasks), { ok: true, value: 'Выучить JS', error: '' });
});

test('makeId даёт строку и разные значения для разных чисел', () => {
  assert.match(makeId(1000, () => 0.5), /^t-[a-z0-9]+-[a-z0-9]+$/);
  assert.notEqual(makeId(1000, () => 0.1), makeId(1000, () => 0.9));
});

test('createTask создаёт задачу нужной формы', () => {
  const t = createTask('Сделать', { now: 5, id: 'x', serverId: 7, completed: true });
  assert.deepEqual(t, { id: 'x', title: 'Сделать', completed: true, serverId: 7, createdAt: 5, syncError: false });
});

test('toggle, update, remove, clearCompleted не меняют исходный массив', () => {
  const tasks = [mk('1', 'a'), mk('2', 'b', true)];
  const snapshot = JSON.stringify(tasks);
  assert.equal(toggleTask(tasks, '1')[0].completed, true);
  assert.equal(updateTask(tasks, '2', { title: 'z' })[1].title, 'z');
  assert.deepEqual(removeTask(tasks, '1').map((t) => t.id), ['2']);
  assert.deepEqual(clearCompleted(tasks).map((t) => t.id), ['1']);
  assert.equal(JSON.stringify(tasks), snapshot);
});

test('filterTasks и countActive', () => {
  const tasks = [mk('1', 'a'), mk('2', 'b', true), mk('3', 'c')];
  assert.equal(filterTasks(tasks, 'all').length, 3);
  assert.deepEqual(filterTasks(tasks, 'active').map((t) => t.id), ['1', '3']);
  assert.deepEqual(filterTasks(tasks, 'done').map((t) => t.id), ['2']);
  assert.equal(countActive(tasks), 2);
});

test('normalizeApiTodo приводит ответ DummyJSON и отбрасывает мусор', () => {
  assert.deepEqual(normalizeApiTodo({ id: 3, todo: ' Walk the dog ', completed: 1, userId: 2 }), { serverId: 3, title: 'Walk the dog', completed: true });
  assert.equal(normalizeApiTodo({ id: 'x', todo: 'a' }), null);
  assert.equal(normalizeApiTodo({ id: 1, todo: '  ' }), null);
  assert.equal(normalizeApiTodo(null), null);
});

test('parseStoredTasks устойчив к повреждённым данным', () => {
  assert.deepEqual(parseStoredTasks(null), []);
  assert.deepEqual(parseStoredTasks('{oops'), []);
  assert.deepEqual(parseStoredTasks('{"a":1}'), []);
  const parsed = parseStoredTasks(JSON.stringify([{ id: 'a', title: 'ok', completed: 1 }, { id: 5, title: 'bad' }, { id: 'b', title: '  ' }, null]));
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0], { id: 'a', title: 'ok', completed: true, serverId: null, createdAt: 0, syncError: false });
});

test('nextSkip идёт по кругу', () => {
  assert.equal(nextSkip(0, 254), 5);
  assert.equal(nextSkip(250, 254), 0);
  assert.equal(nextSkip(5, NaN), 0);
});

test('formatLogEntry', () => {
  assert.equal(formatLogEntry({ method: 'GET', path: '/todos?limit=5', status: 200, ms: 120 }), 'GET /todos?limit=5 · 200 · 120 мс');
});

test('splitIntoChunks и decodeEntities', () => {
  assert.deepEqual(splitIntoChunks('Hello.'), ['Hello.']);
  assert.deepEqual(splitIntoChunks('  '), []);
  const chunks = splitIntoChunks('First one here. Second one here. Third one here.', 25);
  assert.ok(chunks.length >= 2 && chunks.every((c) => c.length <= 25));
  assert.equal(decodeEntities('It&#39;s &quot;ok&quot; &amp; fine'), 'It\'s "ok" & fine');
});
