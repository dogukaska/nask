import test from 'node:test';
import assert from 'node:assert/strict';
import { blankLibrary, readLibrary, saveBook, totalReadPages, yearStats, finishDates } from './model.js?v=20261210';
import { ownedBook } from './inventory-model.js?v=20261210';
import { mergeLibraries, readCloudLibrary, writeCloudLibrary } from './sync.js?v=20261210';
import { readAccountCache, writeAccountCache } from './account-cache.js?v=20261210';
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
  const client = { rpc(name, args) { calls.push([name,args]); return { abortSignal: async () => ({ data: name === 'nask_read_library' ? data : true }) }; } };
  assert.deepEqual(await readCloudLibrary(client, 'user', signal), { row: data, partitioned: true });
  assert.equal(await writeCloudLibrary(client, 'user', data, 'new', data.library, true, signal), true);
  assert.equal(calls[1][1].expected, 'old');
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
