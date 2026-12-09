import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankLibrary, saveBook } from './model.js';
import { mergeLibraries } from './sync.js';

const date = '2026-12-09';
const add = (library, title, current = 10) =>
  saveBook(library, { title, status: 'reading', pages: 200, current, date }, date);
const change = (library, current) =>
  saveBook(library, { ...library.books[0], current, date }, date);

test('independent additions, progress and goals survive a concurrent merge', () => {
  const base = add(blankLibrary(), 'İlk kitap');
  const local = add(change(base, 33), 'Telefondaki kitap');
  const remote = { ...add(base, 'Bilgisayardaki kitap'), goals: { 2026: 12 } };
  const result = mergeLibraries(base, local, remote);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.library.books.length, 3);
  assert.equal(result.library.books.find(book => book.id === base.books[0].id).log[0].pages, 33);
  assert.equal(result.library.goals[2026], 12);
});

test('deletion is propagated when the other device did not edit the record', () => {
  const base = { ...add(blankLibrary(), 'Silinen kitap'), goals: { 2026: 12 } };
  const result = mergeLibraries(base, blankLibrary(), add(base, 'Yeni kitap'));
  assert.equal(result.conflicts.length, 0);
  assert.deepEqual(result.library.books.map(book => book.title), ['Yeni kitap']);
  assert.deepEqual(result.library.goals, {});
});

test('concurrent edits are preserved until a choice matching both versions', () => {
  const base = add(blankLibrary(), 'Türkçe kitap');
  const local = change(base, 30), remote = change(base, 40);
  const pending = mergeLibraries(base, local, remote);
  assert.equal(pending.conflicts.length, 1);
  const chooseRemote = new Map([[pending.conflicts[0].key, 'cloud']]);
  assert.deepEqual(mergeLibraries(base, local, remote, chooseRemote).library, remote);
  assert.equal(mergeLibraries(base, local, change(base, 42), chooseRemote).conflicts.length, 1);
});
