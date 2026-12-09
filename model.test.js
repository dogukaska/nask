import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankLibrary, readLibrary, saveBook, yearStats } from './model.js';

const end = '2026-12-09';
test('progress from a previous year is kept separate when a book is finished', () => {
  let lib = saveBook(blankLibrary(), { title: 'Kara Üçleme', pages: 408, status: 'reading', current: 100, date: '2025-12-31' }, end);
  lib = saveBook(lib, { ...lib.books[0], status: 'finished', date: '2026-01-01' }, end);
  assert.equal(yearStats(lib, '2025').pages, 100);
  assert.equal(yearStats(lib, '2026').pages, 308);
  assert.equal(yearStats(lib, '2026').finished.length, 1);
  lib = saveBook(lib, { ...lib.books[0], date: '2026-02-03' }, end);
  assert.equal(lib.books[0].log[1].date, '2026-02-03');
  assert.equal(yearStats(lib, '2026').pages, 308);
});

test('abandoning a book preserves read pages and corrections roll back the newest pages first', () => {
  let lib = saveBook(blankLibrary(), { title: 'Uzun bir kitap', pages: 400, status: 'reading', current: 30, date: '2026-12-05' }, end);
  lib = saveBook(lib, { ...lib.books[0], status: 'paused', current: 80, date: end }, end);
  assert.equal(yearStats(lib, '2026').pages, 80);
  assert.equal(yearStats(lib, '2026').finished.length, 0);
  lib = saveBook(lib, { ...lib.books[0], current: 20, date: end }, end);
  assert.deepEqual(lib.books[0].log, [{ date: '2026-12-05', pages: 20 }]);
  assert.throws(() => saveBook(lib, { ...lib.books[0], current: 401, date: end }, end), /toplam sayfasını aşamaz/);
});

test('missing edition page count is not guessed and future reading dates are rejected', () => {
  const lib = saveBook(blankLibrary(), { title: 'Baskısı belirsiz', status: 'finished', date: end }, end);
  assert.equal(yearStats(lib, '2026').finished.length, 1);
  assert.equal(yearStats(lib, '2026').pages, 0);
  assert.throws(() => saveBook(lib, { ...lib.books[0], date: '2026-12-10' }, end), /geçmiş/);
  assert.deepEqual(readLibrary(JSON.parse(JSON.stringify(lib))), lib);
});

test('edited books keep their shelf position only within the same year', () => {
  let lib = saveBook(blankLibrary(), { title: 'Deneme', status: 'finished', pages: 120, date: '2025-12-28' }, end);
  lib.books[0].shelfIndex = 2;
  lib = readLibrary(JSON.parse(JSON.stringify(lib)));
  assert.equal(lib.books[0].shelfIndex, 2);
  lib = saveBook(lib, { ...lib.books[0], title: 'Denemeler', date: '2025-12-29' }, end);
  assert.equal(lib.books[0].shelfIndex, 2);
  lib = saveBook(lib, { ...lib.books[0], date: '2026-01-03' }, end);
  assert.equal(lib.books[0].shelfIndex, undefined);
});
