import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankLibrary, readLibrary, saveBook } from './model.js';
import { changeShelf, importOwned, safeCover } from './inventory-model.js';
import { mergeLibraries } from './sync.js';

test('CSV cover corrections update only the matching previous cover', () => {
  const previousCover = 'https://i.idefix.com/cache/600x600-0/originals/example.jpg';
  const cover = 'https://i.dr.com.tr/cache/180x245-0/originals/0000000291905-1.jpg';
  const { next: library } = importOwned(blankLibrary(), [{ title: 'Kitap', cover: previousCover, shelf: 'Roman' }]);
  const replacement = { title: 'Kitap', cover, previousCover };
  const updated = importOwned(library, [replacement]);
  assert.equal(updated.updated, 1);
  assert.deepEqual(updated.next.owned, [{ ...library.owned[0], cover }]);
  assert.equal(importOwned(updated.next, [replacement]).skipped, 1);
  assert.equal(importOwned(blankLibrary(), [replacement]).skipped, 1);
  assert.equal(importOwned(library, [{ ...replacement, previousCover: '' }]).skipped, 1);
});

test('İdefix catalog images survive backup validation on the verified CDN paths', () => {
  const cover = 'https://image03.idefix.com/resize/216/0/product/183504/benim-adim-kirmizi-64366760a9f53.jpg';
  const library = importOwned(blankLibrary(), [{ title: 'Benim Adım Kırmızı', cover }]).next;
  assert.equal(readLibrary(library).owned[0].cover, cover);
  assert.equal(safeCover(cover.replace('image03.idefix.com', 'image03.idefix.com.example.org')), '');
  assert.equal(safeCover('https://image03.idefix.com/banner/test.jpg'), '');
});

test('Kitantik cover URLs remain valid through inventory backup and restoration', () => {
  const cover = 'https://s3.cloud.ngn.com.tr/kitantik/images/2020-05-09/0z8kgltk9z3ymic1hyg.JPG';
  const library = importOwned(blankLibrary(), [{ title: 'Alemdağda Var Bir Yılan', cover }]).next;
  assert.equal(readLibrary(library).owned[0].cover, cover);
  assert.equal(safeCover(cover.replace('/kitantik/images/', '/other/images/')), '');
  assert.equal(safeCover(cover.replace('.JPG', '.svg')), '');
});

test('Kitapseç product photos survive restoration without allowing unrelated CDN paths', () => {
  const cover = 'https://cdn.kitapsec.com/image/urun/img/29/B-670140.jpg';
  const library = importOwned(blankLibrary(), [{ title: 'Mutlu Prens', cover }]).next;
  assert.equal(readLibrary(library).owned[0].cover, cover);
  assert.equal(safeCover(cover.replace('/urun/img/', '/genel/img/')), '');
  assert.equal(safeCover(cover.replace('cdn.kitapsec.com', 'cdn.kitapsec.com.example.org')), '');
});

test('Birikim issue covers remain available after restoring a reading backup', () => {
  const cover = 'https://birikimdergisi.com/Images/UserFiles/Images/Spot/son416-birikim-copy.jpg';
  const library = saveBook(blankLibrary(), { title: 'Birikim 416', status: 'planned', cover });
  assert.equal(readLibrary(JSON.parse(JSON.stringify(library))).books[0].cover, cover);
  assert.equal(safeCover(cover.replace('/Spot/', '/Other/')), '');
  assert.equal(safeCover(cover.replace('.jpg', '.svg')), '');
  assert.equal(safeCover(cover.replace('birikimdergisi.com', 'birikimdergisi.com.example.org')), '');
});

test('Nûbihar cover images survive inventory backup validation', () => {
  const cover = 'https://www.nubihar.com/shop/covers/project/3257?v=2357&preview=1&color_profile=2';
  const library = importOwned(blankLibrary(), [{ title: 'Hîkayetêd Kurmancî', cover }]).next;
  assert.equal(readLibrary(JSON.parse(JSON.stringify(library))).owned[0].cover, cover);
  assert.equal(safeCover(cover.replace('/covers/', '/orders/')), '');
  assert.equal(safeCover(cover.replace('/3257?', '/store?')), '');
  assert.equal(safeCover(cover.replace('www.nubihar.com', 'www.nubihar.com.example.org')), '');
});

test('Dergi Kapında and Alakarga covers use their public image paths', () => {
  const journal = 'https://www.dergikapinda.com/idea/lc/23/myassets/products/253/sakin-yurt-1-sayi-ocak-subat-2022-788.jpeg?revision=1770815649';
  const book = 'https://alakarga.com.tr/books/full/6688432.jpg';
  assert.equal(safeCover(journal), journal);
  assert.equal(safeCover(book), book);
  assert.equal(safeCover(journal.replace('/products/', '/custom/')), '');
  assert.equal(safeCover(book.replace('/full/', '/private/')), '');
});

test('renaming and merging shelves only changes assignments of books in the source shelf', () => {
  const library = importOwned(blankLibrary(), [
    { title: 'Birinci kitap', shelf: 'Öykü,Deneme' },
    { title: 'İkinci kitap', shelf: 'Deneme' },
    { title: 'Üçüncü kitap', shelf: 'Deneme' },
  ]).next;
  assert.throws(() => changeShelf(library, 'Öykü,Deneme', 'deneme', false));
  assert.throws(() => changeShelf(library, 'Öykü,Deneme', 'Öykü,Deneme', true));
  const renamed = changeShelf(library, 'Öykü,Deneme', 'Öykü', false);
  assert.deepEqual(renamed.shelves, ['Öykü', 'Deneme']);
  assert.deepEqual(renamed.owned[0], { ...library.owned[0], shelf: 'Öykü' });
  const merged = changeShelf(renamed, 'Öykü', 'deneme', true);
  assert.deepEqual(merged.shelves, ['Deneme']);
  assert.deepEqual(merged.owned, library.owned.map(book => ({ ...book, shelf: 'Deneme' })));
});

test('physical books and shelves survive backups independently of reading status', () => {
  const library = readLibrary({ version: 1, books: [], goals: {} });
  const result = importOwned(library, [{ title: 'Kar', isbn: '0-306-40615-2', shelf: 'Roman' },
    { title: 'Kar', isbn: '9780306406157', shelf: 'Öykü' }]);
  assert.deepEqual([result.added, result.skipped], [1, 1]);
  const owned = saveBook(result.next, { title: 'Kar', status: 'planned', date: '2020-04-04' });
  assert.deepEqual(readLibrary(JSON.parse(JSON.stringify(owned))), owned);
  assert.deepEqual(owned.shelves, ['Roman']);
  assert.equal(owned.books.length, 1);
  assert.equal(owned.owned.length, 1);
  assert.throws(() => importOwned(owned, [{ title: 'A' }, { title: 'B', isbn: '9780306406156' }]), /ISBN/);
  assert.equal(owned.owned.length, 1);
});

test('sync merges physical records, empty shelves and independent shelf assignments', () => {
  const base = importOwned(blankLibrary(), [{ title: 'Bir' }]).next;
  const local = { ...base, shelves: ['Mitoloji'], owned: [{ ...base.owned[0], shelf: 'Mitoloji' }] };
  const remote = { ...importOwned(base, [{ title: 'İki', shelf: 'Roman' }]).next, shelves: ['Roman', 'Öykü'] };
  const merged = mergeLibraries(base, local, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.library.owned.length, 2);
  assert.deepEqual(merged.library.shelves.sort(), ['Mitoloji', 'Roman', 'Öykü'].sort());
  assert.equal(merged.library.owned.find(row => row.title === 'Bir').shelf, 'Mitoloji');
});

test('CSV reimport fills only missing covers and preserves the user’s shelf', () => {
  const original = importOwned(blankLibrary(), [{ title: 'Kar', shelf: 'Roman' }]).next;
  const row = { title: 'Kar', shelf: 'Yeni', cover: 'https://img.kitapyurdu.com/v1/getImage/fn:123/wi:100/wh:true' };
  const result = importOwned(original, [row, row]);
  assert.deepEqual([result.added, result.updated, result.skipped], [0, 1, 1]);
  assert.deepEqual(result.next.owned[0], { ...original.owned[0], cover: row.cover });
  assert.equal(original.owned[0].cover, '');
});
