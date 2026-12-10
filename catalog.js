import { canonicalIsbn, safeCover } from './inventory-model.js?v=20261217';

const base = 'https://openlibrary.org';
const covers = 'https://covers.openlibrary.org';
const fields = 'key,title,author_name,cover_i';
const searchFields = fields + ',editions,editions.title,editions.key,editions.language,editions.cover_i';
const memo = new Map();
const cover = id => Number.isSafeInteger(id) && id > 0 ? covers + '/b/id/' + id + '-M.jpg?default=false' : '';

async function lookup(path, signal) {
  if (memo.has(path)) return memo.get(path);
  const response = await fetch(base + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(response.status === 429 ? 'Katalog şu anda yoğun. Biraz sonra yeniden ara.'
    : 'Kitap kataloğuna ulaşılamadı. Yeniden deneyebilir veya elle ekleyebilirsin.');
  const result = await response.json();
  if (memo.size >= 45) memo.delete(memo.keys().next().value);
  memo.set(path, result);
  return result;
}

function edition(row, book) {
  return {
    ...book, title: row.title || book.title, edition: row.key || '', published: row.publish_date || '', publisher: row.publishers?.[0] || '',
    isbn: row.isbn_13?.[0] || row.isbn_10?.[0] || '', pages: Number.isSafeInteger(row.number_of_pages)
      && row.number_of_pages > 0 && row.number_of_pages <= 100000 ? row.number_of_pages : null,
    cover: cover(row.covers?.find(id => id > 0)) || (row.key === book.preferredEdition ? book.cover : ''),
  };
}

const titleKey = value => value?.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '')
  .replaceAll('ı', 'i').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const term = value => '"' + value.replace(/["\\]/g, ' ') + '"';

async function googleCover(book, signal) {
  const params = new URLSearchParams({
    q: 'intitle:' + term(book.title) + ' inauthor:' + term(book.author),
    maxResults: 6, fields: 'items(volumeInfo(title,authors,language,imageLinks))',
  });
  const response = await fetch('https://www.googleapis.com/books/v1/volumes?' + params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (!response.ok) throw new Error('Google Books kapağına ulaşılamadı.');
  const { items = [] } = await response.json();
  for (const { volumeInfo: row } of items) {
    if (row?.language !== 'tr' || titleKey(row.title) !== titleKey(book.title)
        || !row.authors?.some(name => titleKey(name) === titleKey(book.author))) continue;
    const thumbnail = row.imageLinks?.thumbnail || row.imageLinks?.smallThumbnail;
    if (!thumbnail) continue;
    const url = new URL(thumbnail);
    if (url.hostname !== 'books.google.com' || url.pathname !== '/books/content'
        || !/^[\w-]+$/.test(url.searchParams.get('id') ?? '') || url.searchParams.get('img') !== '1') continue;
    url.protocol = 'https:';
    url.searchParams.delete('edge');
    return url.href;
  }
  return '';
}

export async function findReadingCovers(books, signal, { moreSources = false } = {}) {
  const missing = books.filter(book => !book.cover && book.author);
  const matches = new Map();
  const titleWorks = new Map();
  for (let i = 0; i < missing.length; i += 5) {
    const batch = missing.slice(i, i + 5);
    const q = 'language:tur AND (' + batch.map(book =>
      '(title:' + term(book.title) + ' AND author:' + term(book.author) + ')').join(' OR ') + ')';
    const params = new URLSearchParams({ q, fields: searchFields, limit: 30, lang: 'tr' });
    let result;
    try { result = await lookup('/search.json?' + params, signal); }
    catch { if (signal.aborted) break; else continue; }
    for (const book of batch) {
      const title = titleKey(book.title);
      const author = titleKey(book.author);
      const candidates = (result?.docs ?? []).filter(row => row.author_name?.some(name => titleKey(name) === author));
      const match = candidates.flatMap(row => row.editions?.docs ?? []).find(row =>
        row.language?.includes('tur') && titleKey(row.title) === title && cover(row.cover_i));
      if (match) matches.set(book.id, cover(match.cover_i));
      else if (moreSources) {
        const work = candidates.find(row => (titleKey(row.title) === title || row.editions?.docs?.some(edition =>
          edition.language?.includes('tur') && titleKey(edition.title) === title)) && /^\/works\/OL\d+W$/.test(row.key));
        if (work) titleWorks.set(book.id, work.key);
      }
    }
  }
  if (!moreSources) return matches;
  for (const book of missing) {
    if (signal.aborted) break;
    if (matches.has(book.id) || !titleWorks.has(book.id)) continue;
    try {
      const editions = await searchEditions({ key: titleWorks.get(book.id), title: book.title }, signal, true);
      const match = editions.find(row => row.cover && titleKey(row.title) === titleKey(book.title));
      if (match) matches.set(book.id, match.cover);
    } catch { if (signal.aborted) break; else continue; }
  }
  for (const book of missing) {
    if (signal.aborted) break;
    if (matches.has(book.id)) continue;
    try {
      const match = await googleCover(book, signal);
      if (match) matches.set(book.id, match);
    } catch { if (signal.aborted) break; else continue; }
  }
  return matches;
}

export async function searchBooks(input, signal) {
  const isbn = input.replace(/[\s-]/g, '');
  if (/^(?:\d{13}|\d{9}[0-9xX])$/.test(isbn)) {
    const row = await lookup('/isbn/' + isbn + '.json', signal);
    if (!row) return [];
    const key = row.works?.[0]?.key || '';
    const work = /^\/works\/OL\d+W$/.test(key) ? await lookup('/search.json?'
      + new URLSearchParams({ q: 'key:' + key, fields, limit: 1 }), signal).catch(error => {
        if (signal.aborted) throw error;
        return null;
      }) : null;
    return [edition(row, { key, title: row.title, author: work?.docs?.[0]?.author_name?.join(', ') || '', cover: '' })];
  }
  const params = new URLSearchParams({ q: input, fields: searchFields, limit: 12, lang: 'tr' });
  const result = await lookup('/search.json?' + params, signal);
  return (result?.docs ?? []).filter(row => /^\/works\/OL\d+W$/.test(row.key) && row.title).map(row => {
    const preferred = row.editions?.docs?.find(item => item.language?.includes('tur') && item.title);
    return {
      key: row.key, title: preferred?.title || row.title, author: row.author_name?.join(', ') || '',
      cover: cover(preferred ? preferred.cover_i : row.cover_i),
      preferredEdition: preferred?.key || '',
    };
  });
}

export async function searchEditions(book, signal, onlyTurkish = false) {
  const result = await lookup(book.key + '/editions.json?limit=50', signal);
  const entries = [...(result?.entries ?? [])];
  if (/^\/books\/OL\d+M$/.test(book.preferredEdition) && !entries.some(row => row.key === book.preferredEdition)) {
    const preferred = await lookup(book.preferredEdition + '.json', signal).catch(error => {
      if (signal.aborted || !entries.length) throw error;
      return null;
    });
    if (preferred) entries.unshift(preferred);
  }
  return entries.filter(row => row.title && (!onlyTurkish || row.languages?.some(entry => entry.key === '/languages/tur')))
    .sort((a, b) => Number(b.key === book.preferredEdition) - Number(a.key === book.preferredEdition)
      || Number(b.languages?.some(x => x.key === '/languages/tur') ?? false)
      - Number(a.languages?.some(x => x.key === '/languages/tur') ?? false))
    .map(row => edition(row, book));
}

async function searchGoogleBooks(query, signal) {
  let isbn = '';
  try { isbn = canonicalIsbn(query); } catch {}
  const params = new URLSearchParams({
    q: isbn ? 'isbn:' + isbn : query,
    maxResults: 10,
    printType: 'books',
    fields: 'items(id,volumeInfo(title,authors,publisher,pageCount,industryIdentifiers,imageLinks,publishedDate))',
  });
  const response = await fetch('https://www.googleapis.com/books/v1/volumes?' + params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
  });
  if (!response.ok) throw new Error('Google Books kataloğuna ulaşılamadı.');
  const data = await response.json();
  return (data.items ?? []).flatMap(({ id, volumeInfo: book }) => {
    if (!book?.title) return [];
    const codes = (book.industryIdentifiers ?? []).flatMap(({ identifier }) => {
      try { return [canonicalIsbn(identifier)].filter(Boolean); } catch { return []; }
    });
    if (isbn && !codes.includes(isbn)) return [];
    const thumbnail = (book.imageLinks?.thumbnail ?? '').replace(/^http:/, 'https:');
    return [{
      title: book.title, author: book.authors?.join(', ') || '', publisher: book.publisher || '',
      isbn: isbn || codes[0] || '',
      pages: Number.isSafeInteger(book.pageCount) && book.pageCount > 0 && book.pageCount <= 100000 ? book.pageCount : null,
      published: book.publishedDate || '', cover: safeCover(thumbnail), edition: 'google-books:' + id, source: 'Google Books',
    }];
  });
}

export async function searchBookCatalogs(query, signal) {
  const [open, google] = await Promise.allSettled([
    searchBooks(query, signal), searchGoogleBooks(query, signal),
  ]);
  signal.throwIfAborted();
  if (!(open.value?.length || google.value?.length) && (open.status === 'rejected' || google.status === 'rejected')) {
    throw new Error('Kataloğun bir bölümüne ulaşılamadı. Yeniden deneyebilir veya elle ekleyebilirsin.');
  }
  const published = (open.value ?? []).map(book => ({ ...book, source: 'Open Library' }));
  const additional = (google.value ?? []).filter(book => !book.isbn
    || !published.some(other => other.isbn === book.isbn && (other.pages || !book.pages)));
  return [...published, ...additional];
}
