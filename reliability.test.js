import test from 'node:test';
import assert from 'node:assert/strict';
import { blankLibrary, readLibrary, saveBook, totalReadPages, yearStats, finishDates } from './model.js?v=20261237';
import { ownedBook } from './inventory-model.js?v=20261217';
import { mergeLibraries, readCloudLibrary, writeCloudLibrary } from './sync.js?v=20261236';
import { readAccountCache, writeAccountCache } from './account-cache.js?v=20261236';
import { readFileSync } from 'node:fs';

const cover = 'data:image/jpeg;base64,/9j/4AAQ';
const date = '2026-12-10';
test('custom covers survive backup, account cache and independent sync edits', () => {
  const base = saveBook(blankLibrary(), { title: 'Kitap', status: 'finished', pages: 100, date }, date);
  const book = { ...base.books[0], customCover: cover };
  const local = readLibrary({ ...base, books: [book], owned: [ownedBook({ title: 'Fiziksel', customCover: cover })] });
  const remote = { ...base, goals: { 2026: 30 } };
  const result = mergeLibraries(base, local, remote).library;
  assert.equal(result.books[0].customCover, cover);
  assert.equal(result.owned[0].customCover, cover);
  assert.equal(result.goals[2026], 30);
  assert.deepEqual(readAccountCache(JSON.parse(writeAccountCache(result, base))).library, result);
  assert.throws(() => ownedBook({ title: 'X', customCover: 'data:image/svg+xml;base64,AAAA' }));
  assert.equal(ownedBook({ title: 'X', customCover: '' }).customCover, '');
});
test('older read dates survive JSON validation and contribute pages each year', () => {
  const library = saveBook(blankLibrary(), { title: 'Kitap', status: 'finished', pages: 100, date,
    readTwice: true, firstFinishedOn: '2025-04-02', earlierFinishedOn: ['2023-01-01','2024-02-02'] }, date);
  assert.equal(finishDates(library.books[0]).length, 4);
  assert.equal(totalReadPages(library.books[0]), 400);
  assert.equal(yearStats(library, 2023).pages, 100);
  assert.equal(yearStats(library, 2026).pages, 100);
  assert.deepEqual(readLibrary(JSON.parse(JSON.stringify(library))), library);
});
test('partitioned RPC read and compare-and-swap write, with legacy fallback only for missing RPC', async () => {
  const signal = new AbortController().signal;
  const data = { revision: 'old', library: blankLibrary() };
  const calls = [];
  const client = { rpc(name, args) {
    calls.push([name,args]);
    return { abortSignal: async () => {
      if (name === 'nask_read_library_with_page_goals') return { error: { code: 'PGRST202' } };
      return { data: name === 'nask_read_library' ? data : true };
    } };
  } };
  assert.deepEqual(await readCloudLibrary(client, 'user', signal), { row: data, partitioned: true });
  assert.equal(await writeCloudLibrary(client, 'user', data, 'new', data.library, true, signal), true);
  assert.equal(calls[2][1].expected, 'old');
  const current = { ...data, library: { ...data.library, pageGoals: { 2026: 10_000 } } };
  const latest = { rpc(name, args) {
    calls.push([name, args]);
    return { abortSignal: async () => ({ data: name === 'nask_read_library_with_page_goals' ? current : true }) };
  } };
  assert.deepEqual(await readCloudLibrary(latest, 'user', signal), { row: current, partitioned: true, pageGoalsSupported: true });
  assert.equal(await writeCloudLibrary(latest, 'user', current, 'new', current.library, true, signal, true), true);
  assert.equal(calls.at(-1)[0], 'nask_write_library_with_page_goals');
  assert.equal(calls.at(-1)[1].snapshot.pageGoals[2026], 10_000);
  const fallback = { rpc: () => ({ abortSignal: async () => ({ error: { code: 'PGRST202' }}) }),
    from: () => ({ select: () => ({ eq: () => ({ abortSignal: () => ({ maybeSingle: async () => ({ data }) }) }) }) }) };
  assert.deepEqual(await readCloudLibrary(fallback, 'user', signal), { row: data, partitioned: false });
  const denied = { rpc: () => ({ abortSignal: async () => ({ error: { code: '42501' } }) }) };
  await assert.rejects(readCloudLibrary(denied, 'user', signal));
});
test('offline shell includes every local JS module referenced by application', () => {
  const shell = readFileSync('sw.js', 'utf8');
  const assets = JSON.parse(shell.match(/const ASSETS = (\[[\s\S]*?\]);/)[1]);
  for (const asset of assets) if (asset !== './') assert.ok(readFileSync(asset.split('?')[0]).length > 0);
  for (const path of assets.filter(path => path.includes('.js'))) {
    for (const [, ref] of readFileSync(path.split('?')[0], 'utf8').matchAll(/["'](\.\/[\w/-]+\.js(?:\?v=\d+)?)["']/g)) {
      if (ref === './sw.js') continue;
      assert.ok(assets.includes(ref), ref);
    }
  }
});

test('returning a book to planned preserves reading history and resume progress', () => {
  let lib = saveBook(blankLibrary(), { title: 'Kitap', pages: 300, status: 'reading', current: 75, date: '2025-12-31' }, date);
  const log = lib.books[0].log;
  lib = saveBook(lib, { ...lib.books[0], status: 'planned', current: 0 }, date);
  assert.deepEqual(lib.books[0].log, log);
  lib = saveBook(lib, { ...lib.books[0], status: 'reading', current: 100, date }, date);
  assert.equal(yearStats(lib, 2025).pages, 75);
  assert.equal(yearStats(lib, 2026).pages, 25);
});
test('moving a completion date moves only the pages recorded by the finish action', () => {
  let lib = saveBook(blankLibrary(), { title: 'Kitap', pages: 100, status: 'reading', current: 80, date: '2025-12-31' }, date);
  lib = saveBook(lib, { ...lib.books[0], status: 'finished', date: '2025-12-31' }, date);
  lib = saveBook(lib, { ...lib.books[0], date: '2026-01-01' }, date);
  assert.deepEqual(lib.books[0].log, [{ date: '2025-12-31', pages: 80 }, { date: '2026-01-01', pages: 20 }]);
});

test('footer version matches package version', () => {
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  for (const page of ['index.html','media.html']) {
    const html = readFileSync(new URL('./'+page, import.meta.url), 'utf8');
    assert.ok(html.includes('<strong id="app-version">v' + version + '</strong>'), 'Update footer version in '+page);
  }
});

test('page targets survive backup and cache and merge independently of book targets', () => {
  const old = { ...blankLibrary(), goals: { 2026: 30 } };
  assert.deepEqual(readLibrary(old), old);
  const next = saveBook({ ...old, pageGoals: { 2026: 10_000 } }, {
    title: 'Kitap', status: 'reading', pages: 500, current: 150, date,
  }, date);
  assert.equal(yearStats(next, 2026).pages, 150);
  assert.equal(yearStats(next, 2026).finished.length, 0);
  assert.equal(yearStats(next, 2026).pageGoal, 10_000);
  assert.deepEqual(readLibrary(JSON.parse(JSON.stringify(next))), next);
  assert.deepEqual(readAccountCache(JSON.parse(writeAccountCache(next, old))), { library: next, base: old });
  const merged = mergeLibraries(old, next, { ...old, goals: { 2026: 20 } });
  assert.equal(merged.library.goals[2026], 20);
  assert.equal(merged.library.pageGoals[2026], 10_000);
  assert.deepEqual(merged.conflicts, []);
  const cleared = readLibrary({ ...next, pageGoals: {} });
  assert.deepEqual(mergeLibraries(next, cleared, next).library, cleared);
  assert.throws(() => readLibrary({ ...old, pageGoals: { 2026: -1 } }), /geçersiz/);
});
