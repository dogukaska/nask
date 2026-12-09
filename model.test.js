import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankLibrary, lastPage, readLibrary, saveBook, yearStats } from './model.js';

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

test('moving a book back to planned preserves progress across years, backup restore, and resuming', () => {
  let lib = saveBook(blankLibrary(), { title: 'Kara Üçleme', pages: 400, status: 'reading', current: 75, date: '2025-12-31' }, end);
  lib = saveBook(lib, { ...lib.books[0], status: 'reading', current: 125, date: '2026-01-01' }, end);
  const originalLog = lib.books[0].log;
  lib = saveBook(lib, { ...lib.books[0], status: 'planned', current: 0 }, end);
  lib = readLibrary(JSON.parse(JSON.stringify(lib)));
  assert.deepEqual(lib.books[0].log, originalLog);
  assert.equal(lastPage(lib.books[0]), 125);
  lib = saveBook(lib, { ...lib.books[0], status: 'reading', current: 150, date: end }, end);
  assert.equal(yearStats(lib, '2025').pages, 75);
  assert.equal(yearStats(lib, '2026').pages, 75);
});

test('backup dates must be strings', () => {
  const lib = saveBook(blankLibrary(), { title: 'Kitap', status: 'finished', date: end }, end);
  lib.books[0].finishedOn = [end];
  assert.throws(() => readLibrary(lib), /geçersiz kitap kaydı/);
});

test('correcting the finish date moves only the pages added on completion', () => {
  const details = { title: 'Kitap', pages: 100, date: '2025-12-31' };
  let lib = saveBook(blankLibrary(), { ...details, status: 'reading', current: 80 }, end);
  lib = saveBook(lib, { ...lib.books[0], status: 'finished', date: details.date }, end);
  lib = readLibrary(JSON.parse(JSON.stringify(lib)));
  lib = saveBook(lib, { ...lib.books[0], date: '2026-01-01' }, end);
  assert.deepEqual(lib.books[0].log, [
    { date: '2025-12-31', pages: 80 },
    { date: '2026-01-01', pages: 20 },
  ]);
});

test('correcting the finish date in a legacy backup preserves ambiguous progress dates', () => {
  const lib = saveBook(blankLibrary(), { title: 'Kitap', pages: 100, status: 'finished', date: '2025-12-31' }, end);
  delete lib.books[0].completionPages;
  const updated = saveBook(readLibrary(lib), { ...lib.books[0], date: '2026-01-01' }, end);
  assert.equal(updated.books[0].finishedOn, '2026-01-01');
  assert.deepEqual(updated.books[0].log, [{ date: '2025-12-31', pages: 100 }]);
});
