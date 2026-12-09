import assert from 'node:assert/strict';
import test from 'node:test';
import { findReadingCovers, searchBooks, searchEditions } from './catalog.js';

test('Türkçe baskı sonuç kartında görünür ve ilk 50 baskının dışında da seçilebilir', async t => {
  const work = '/works/OL16064734W', key = '/books/OL32609627M';
  t.mock.method(globalThis, 'fetch', async url => {
    const parsed = new URL(url);
    if (parsed.pathname === '/search.json') {
      assert.equal(parsed.searchParams.get('lang'), 'tr');
      assert.ok(parsed.searchParams.get('fields').includes('editions.title'));
      return Response.json({docs: [{key: work, title:'Snow', cover_i:1, author_name:['Orhan Pamuk'],
        editions:{docs:[{key, title:'Kar', language:['tur'], cover_i:2}]}}]});
    }
    if (parsed.pathname.endsWith('/editions.json')) return Response.json({entries:[{key:'/books/OL1M',title:'Snow'}]});
    assert.equal(parsed.pathname, key + '.json');
    return Response.json({key, title:'Kar', publishers:['İletişim'], isbn_10:['9754709610']});
  });
  const signal = new AbortController().signal;
  const [book] = await searchBooks('Kar Orhan Pamuk', signal);
  assert.equal(book.title, 'Kar');
  assert.match(book.cover, /\/2-M/);
  assert.ok(!book.edition);
  const [tr, en] = await searchEditions(book, signal);
  assert.equal(tr.isbn, '9754709610');
  assert.equal(tr.cover, book.cover);
  assert.equal(en.cover, '');
});

test('title-based cover recovery uses Turkish editions and a matching Google volume', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const parsed = new URL(url);
    if (parsed.hostname === 'www.googleapis.com') return Response.json({ items: [
      { volumeInfo: { title: 'Öyküler', authors: ['Başka Yazar'], language: 'tr',
        imageLinks: { thumbnail: 'http://books.google.com/books/content?id=wrong&img=1' } } },
      { volumeInfo: { title: 'Öyküler', authors: ['Ayşe Can'], language: 'tr',
        imageLinks: { thumbnail: 'http://books.google.com/books/content?id=correct&img=1&edge=curl' } } },
    ] });
    if (parsed.pathname.endsWith('/editions.json')) return Response.json({ entries: [
      { title: 'Bir Roman', languages: [{ key: '/languages/tur' }], covers: [330] },
    ] });
    return Response.json({ docs: [
      { key: '/works/OL400W', title: 'Bir Roman', author_name: ['Bir Yazar'],
        editions: { docs: [{ title: 'Bir Roman', language: ['tur'] }] } },
    ] });
  });
  const covers = await findReadingCovers([
    { id: 'roman', title: 'Bir Roman', author: 'Bir Yazar' },
    { id: 'oyku', title: 'Öyküler', author: 'Ayşe Can' },
  ], new AbortController().signal, { moreSources: true });
  assert.match(covers.get('roman'), /\/330-M/);
  assert.equal(covers.get('oyku'), 'https://books.google.com/books/content?id=correct&img=1');
});
