import assert from 'node:assert/strict';
import test from 'node:test';
import { blankLibrary, readLibrary, saveBook, yearStats } from './model.js';
import { importReadingBooks, readReadingCsv } from './reading-csv.js';

const csv = rows => [
  ['1000Kitap v1 Book Id', 'Title', 'Author', 'ISBN', 'Owned', 'Rating', 'Liked', 'Readings', 'Collection'],
  ...rows,
].map(row => row.map(cell => '"' + String(cell).replaceAll('"', '""') + '"').join(',')).join('\r\n');
const row = (id, title, isbn, readings, collection = '') =>
  [id, title, 'Yazar', isbn, 0, 0, 0, JSON.stringify(readings), collection];
const event = (status, date) => [status, '1970-01-01 00:00:00', date + ' 01:00:00', 0, 1];

test('1000Kitap import retains completed, abandoned and undated reread records without adding page totals', () => {
  const source = csv([
    row(1, 'İki kez, aynı kitap', '9780306406157', [event(1, '2024-06-01'), event(1, '2025-02-04')]),
    row(2, 'Yarım kitap', '', [event(3, '2024-09-01')]),
    row(3, 'Tarihsiz tekrar', '', []),
    row(4, 'Tek okuma', '', [event(1, '2025-04-04')]),
    row(5, 'Okunacak kitap', '', []),
    row('', 'İki Defa Okuduklarım', '', [], JSON.stringify(['15', 3, 'İki Defa Okuduklarım', 0, ['1', '3']])),
  ]);
  const { books, errors } = readReadingCsv(source, '2026-12-09');
  const imported = importReadingBooks({ ...blankLibrary(), goals: { 2025: 15 }, shelves: ['Şiir'] }, books);
  assert.deepEqual(errors, []);
  assert.equal(imported.added, 4);
  const { next } = imported;
  assert.match(next.books[0].cover, /9780306406157/);
  assert.equal(next.books[1].pausedOn, '2024-09-01');
  assert.equal(next.books[2].readTwice, true);
  assert.equal(next.books[2].finishedOn, '');
  assert.equal(yearStats(next, 2024).finished.length, 1);
  assert.equal(yearStats(next, 2025).finished.length, 2);
  assert.equal(yearStats(next, 2025).pages, 0);
  assert.equal(yearStats(next, 2025).goal, 15);
  assert.deepEqual(next.shelves, ['Şiir']);
  assert.deepEqual(readLibrary(JSON.parse(JSON.stringify(next))), next);
  assert.equal(importReadingBooks(next, books).skipped, 4);
});

test('import keeps an existing date and page log and adds reread metadata to the same ISBN', () => {
  const current = saveBook(blankLibrary(), { title: 'Benim başlığım', isbn: '9780306406157', status: 'finished',
    pages: 200, date: '2025-03-03' });
  const { books } = readReadingCsv(csv([
    row(1, 'Dış kaynak başlığı', '9780306406157', [event(1, '2024-06-01'), event(1, '2025-02-04')]),
  ]));
  const { next, added, updated } = importReadingBooks(current, books);
  assert.equal(added, 0);
  assert.equal(updated, 1);
  assert.equal(next.books[0].title, 'Benim başlığım');
  assert.equal(next.books[0].finishedOn, '2025-03-03');
  assert.equal(next.books[0].firstFinishedOn, '2024-06-01');
  assert.equal(next.books[0].readTwice, true);
  assert.deepEqual(next.books[0].log, current.books[0].log);
});

test('a reread can be edited without inventing a finish date and appears on both dated shelves', () => {
  const details = { title: 'Tekrar', status: 'finished', readTwice: true, date: '' };
  const undated = saveBook(blankLibrary(), details, '2026-12-09');
  assert.equal(undated.books[0].finishedOn, '');
  const dated = saveBook(undated, { ...undated.books[0], firstFinishedOn: '2024-02-01', date: '2025-04-01' }, '2026-12-09');
  assert.equal(yearStats(dated, '2024').finished.length, 1);
  assert.equal(yearStats(dated, '2025').finished.length, 1);
});
