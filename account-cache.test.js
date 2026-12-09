import assert from 'node:assert/strict';
import test from 'node:test';
import { blankLibrary, saveBook } from './model.js';
import { readAccountCache, writeAccountCache } from './account-cache.js';

test('account cache reads legacy data and stores unchanged collections only once', () => {
  const base = { ...blankLibrary(), shelves: ['Roman'], owned: [
    { id: 'a', title: 'Kitap', author: '', publisher: '', isbn: '', pages: null, cover: '', shelf: 'Roman' },
  ] };
  const library = saveBook(base, { title: 'Başka kitap', status: 'planned' });
  assert.deepEqual(readAccountCache({ library, base }), { library, base });
  const encoded = JSON.parse(writeAccountCache(library, base));
  assert.deepEqual(encoded.baseChanges, { books: [] });
  assert.deepEqual(readAccountCache(encoded), { library, base });
  assert.deepEqual(JSON.parse(writeAccountCache(library, library)).baseChanges, {});
});
