import test from 'node:test';
import assert from 'node:assert/strict';
import { readOwnedCsv, writeOwnedCsv } from './owned-csv.js';

test('cover correction requires two supported catalog addresses', () => {
  const previousCover = 'https://i.idefix.com/cache/old.jpg';
  const cover = 'https://static.nadirkitap.com/fotograf/62475/50/book.jpg';
  const input = 'Kitap adı;Kapak adresi;Önceki kapak adresi\n';
  const { rows, errors } = readOwnedCsv(input + 'Kitap;' + cover + ';' + previousCover + '\nDiğer;;' + previousCover);
  assert.equal(rows[0].previousCover, previousCover);
  assert.equal(rows[0].cover, cover);
  assert.equal(errors.length, 1);
});

const row = {
  title: 'Gül; "Kırmızı"\nGül', author: 'İpek, Can', publisher: '=1+2', pages: 123,
  isbn: '9780306406157', cover: 'https://covers.openlibrary.org/b/id/5-M.jpg', shelf: "'Mitoloji",
};
test('Turkish CSV preserves quotes, Turkish text, shelves, newlines and guarded spreadsheet cells', () => {
  const text = writeOwnedCsv([row]);
  assert.ok(text.startsWith('\uFEFF'));
  assert.ok(text.includes('"\'=1+2"'));
  assert.deepEqual(readOwnedCsv(text), { rows: [row], errors: [] });
  for (const title of ['=1+1', "'=1+1", '+foo', '-foo', '@foo', "'foo"]) {
    assert.equal(readOwnedCsv(writeOwnedCsv([{ title }])).rows[0].title, title);
  }
});
test('accepts alternate delimiters, flexible columns and ISBN-10, reports physical line numbers', () => {
  const text = 'ISBN,RAF ADI,BAŞLIK,SAYFA\r\n0-306-40615-2,Öykü,"A, B\r\nC",20\r\n\r\ninvalid,,Hatalı,10\r\n,,Eksik,1.4\r\n,,İnce,';
  const { rows, errors } = readOwnedCsv(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].shelf, 'Öykü');
  assert.equal(rows[0].title, 'A, B\r\nC');
  assert.equal(rows[1].pages, null);
  assert.match(errors[0], /^5\. satır/);
  assert.match(errors[1], /^6\. satır/);
});
test('requires unambiguous headers and reports unsupported or malformed rows', () => {
  assert.throws(() => readOwnedCsv('yazar,sayfa'), /Kitap adı/);
  assert.throws(() => readOwnedCsv('title;başlık'), /birden fazla/);
  assert.throws(() => readOwnedCsv('title\n"unfinished'), /tırnak/);
  assert.deepEqual(readOwnedCsv(writeOwnedCsv([])), { rows: [], errors: [] });
  assert.equal(readOwnedCsv('title,shelf\n,roman\nabc,d,e').errors.length, 2);
  assert.equal(readOwnedCsv('title,cover\nabc,javascript:x').errors.length, 1);
});
