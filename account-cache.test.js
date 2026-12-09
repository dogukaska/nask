import assert from 'node:assert/strict';
import test from 'node:test';
import { blankLibrary, saveBook } from './model.js';
import { readAccountCache, writeAccountCache } from './account-cache.js';
import { mergeLibraries } from './sync.js';

const ownedBook = id => ({
  id, title: `Kitap ${id}`, author: '', publisher: '', isbn: '', pages: null, cover: '', shelf: 'Roman',
});

test('account cache reads legacy data and stores unchanged collections only once', () => {
  const base = { ...blankLibrary(), shelves: ['Roman'], owned: [ownedBook('a')] };
  const library = saveBook(base, { title: 'Başka kitap', status: 'planned' });
  assert.deepEqual(readAccountCache({ library, base }), { library, base });
  assert.deepEqual(readAccountCache({ library, baseChanges: { books: [] } }), { library, base });
  const encoded = JSON.parse(writeAccountCache(library, base));
  assert.deepEqual(encoded.basePatch, { books: { added: [library.books[0].id], previous: [] } });
  assert.deepEqual(readAccountCache(encoded), { library, base });
  assert.deepEqual(JSON.parse(writeAccountCache(library, library)).baseChanges, {});
});

test('one shelf change fits in browser storage with a large library and survives sync', () => {
  const owned = Array.from({ length: 6723 }, (_, index) => ({
    ...ownedBook(String(index)),
    cover: 'https://covers.openlibrary.org/' + 'cover-'.repeat(22) + index + '.jpg',
  }));
  const base = { ...blankLibrary(), shelves: ['Roman', 'Deneme'], owned };
  const edited = { ...owned[3000], shelf: 'Deneme' };
  const library = { ...base, owned: owned.map(book => book.id === edited.id ? edited : book) };
  const quota = 5 * 1024 * 1024;
  const raw = writeAccountCache(library, base);
  assert.ok(JSON.stringify({ library, baseChanges: { owned } }).length * 2 > quota);
  assert.ok(raw.length * 2 < quota);
  const encoded = JSON.parse(raw);
  assert.deepEqual(encoded.basePatch, { owned: { added: [], previous: [[3000, owned[3000]]] } });
  const restored = readAccountCache(encoded);
  assert.ok(JSON.stringify(restored.library) === JSON.stringify(library));
  assert.ok(JSON.stringify(restored.base) === JSON.stringify(base));
  const remote = { ...base, owned: [{ ...owned[0], author: 'Yazar' }, ...owned.slice(1)] };
  const merged = mergeLibraries(restored.base, restored.library, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.library.owned[0].author, 'Yazar');
  assert.deepEqual(merged.library.owned[3000], edited);
});

test('account cache restores original book order and removed entries', () => {
  const [a, b, c, d, e, f] = ['a', 'b', 'c', 'd', 'e', 'f'].map(ownedBook);
  const base = { ...blankLibrary(), owned: [a, b, c, d], shelves: ['Roman', 'Deneme'], goals: { 2026: 12 } };
  const library = { ...base, owned: [e, d, b, { ...a, pages: 200 }, f], goals: {}, shelves: ['Roman'] };
  const encoded = JSON.parse(writeAccountCache(library, base));
  assert.deepEqual(encoded.basePatch.owned.order, ['b', 'd']);
  assert.deepEqual(readAccountCache(encoded), { library, base });
});
