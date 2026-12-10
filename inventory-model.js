import { classification } from './book-details.js?v=20261211';
const clean = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const fold = value => value.trim().normalize('NFC').toLocaleLowerCase('tr');

export function canonicalIsbn(value) {
  const code = String(value ?? '').replace(/[-\s]/g, '').toUpperCase();
  if (!code) return '';
  const check13 = prefix => (10 - [...prefix].reduce((sum, n, i) => sum + Number(n) * (i % 2 ? 3 : 1), 0) % 10) % 10;
  if (/^97[89]\d{10}$/.test(code) && check13(code.slice(0, 12)) === Number(code[12])) return code;
  if (/^\d{9}[0-9X]$/.test(code) && [...code].reduce((sum, n, i) =>
    sum + (n === 'X' ? 10 : Number(n)) * (10 - i), 0) % 11 === 0) {
    const prefix = '978' + code.slice(0, 9);
    return prefix + check13(prefix);
  }
  throw new Error('Geçerli bir ISBN-10 veya ISBN-13 gir.');
}

const catalogCoverPaths = new Map([
  ['https://kitapkurdu.net.tr', /^\/kapak\/\d{4}\/\d{2}\/[\w-]+\.jpe?g$/i],
  ['https://www.lisyayinevi.com', /^\/u\/lisyayinevi\/img\/(?:[a-z0-9]\/){3}[\w-]+\.(?:jpe?g|webp)$/i],
  ['https://cdn1.dokuzsoft.com', /^\/u\/(?:sehadetkitap|illakitap)\/img\/(?:[a-z0-9]\/){3}[\w-]+\.(?:jpe?g|png|webp)$/i],
  ['https://guneskitabevleri.com', /^\/covers\/crm-[a-f0-9]{64}\.jpg$/i],
  ['https://heyamola.net', /^\/\d+-large_default\/[\w-]+\.jpg$/i],
  ['https://r2.1k-cdn.com', /^\/sig\/size:\d{2,4}\/plain\/https%3A%2F%2F1k-cdn\.com%2Fresimler%2Fkitaplar%2F[\w-]+\.jpg@webp$/i],
  ['https://wardoz.com', /^\/uploads\/products\/\d+\.webp$/i],
  ['https://www.wardoz.com', /^\/uploads\/products\/\d+\.webp$/i],
  ['https://api.nobelkitap.com', /^\/uploads\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-large\.webp$/i],
  ['https://akademimkitapligi.com', /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[\w-]+\.jpe?g$/i],
  ['https://pictures.abebooks.com', /^\/isbn\/\d{13}-[a-z]{2}\._SL\d{2,4}_\.jpg$/i],
  ['https://www.kitapaloku.com', /^\/Gorsel\/Urun\/\d+px\/\d+\/[\d-]+\.jpg$/i],
  ['https://cdn.shopier.app', /^\/pictures_large\/160INCIKILOMETRE_[a-f0-9]+\.jpg$/i],
  ['https://d38vousazc6cao.cloudfront.net', /^\/Images\/Shop\/\d+\/Product\/\d+\/\d+\/[a-f0-9]+\.jpg$/i],
  ['https://dipnotkitap.com', /^\/Images\/UserFiles\/Images\/Spot\/[\w-]+\.(?:jpe?g|webp)$/i],
  ['https://cinairoman.com', /^\/kapaklar\/kapak\d+\.(?:gif|jpe?g)$/i],
  ['https://www.ravzakitap.com', /^\/[\w-]+-\d+-\d+-\d+-O\.jpg$/i],
  ['https://www.varlik.com.tr', /^\/images\/kitapResim\/resimB\/[a-z]\/\d+\.jpg$/i],
  ['https://www.vbky.com.tr', /^\/media\/t1\/(?:\d{3}\/){4}[\w-]+\.webp$/i],
  ['https://pirtuk.piransoft.com', /^\/Content\/BookImage\/[\w%-]+\.jpg$/i],
  ['https://cdn.kitapsec.com', /^\/image\/urun\/img\/\d+\/B-\d+\.(?:jpe?g|png|webp)$/i],
  ['https://cdn.kobo.com', /^\/book-images\/Images\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/\d{1,4}\/\d{1,4}\/False\/image\.jpg$/i],
  ['https://s3.cloud.ngn.com.tr', /^\/kitantik\/images\/\d{4}-\d{2}-\d{2}\/[a-z0-9]+(?:-thumb)?\.(?:jpe?g|png|webp)$/i],
  ['https://i.dr.com.tr', /^\/cache\/.+\.(?:jpe?g|png|webp)$/i],
  ['https://static.nadirkitap.com', /^\/fotograf\/\d+\/\d+\/[^/]+\.(?:jpe?g|png|webp)$/i],
  ['https://metiskitap.blob.core.windows.net', /^\/catalog\/\d+$/],
  ['https://ayrintiyayingrubu.com', /^\/images\/thumbs\/.+\.(?:jpe?g|png|webp)$/i],
  ['https://www.ithakiyayingrubu.com', /^\/images\/thumbs\/.+\.(?:jpe?g|png|webp)$/i],
  ['https://www.canyayinlari.com', /^\/productimages\/.+\.(?:jpe?g|png|webp)$/i],
  ['https://wwwithakiyayingrubucom.sm.mncdn.com', /^\/wwwithakiyayingrubucom-pictures\/.+\.(?:jpe?g|png|webp)$/i],
  ['https://d3g3ru9u2lc58p.cloudfront.net', /^\/fit-in\/\d+x\d+\/images\/products\/.+\.(?:jpe?g|png|webp)$/i],
  ['https://everestyayinlari.com', /^\/media\/catalog\/product\/.+\.(?:jpe?g|png|webp)$/i],
  ['https://www.dergikapinda.com', /^\/idea\/lc\/23\/myassets\/products\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$/i],
  ['https://alakarga.com.tr', /^\/books\/full\/\d+\.(?:jpe?g|png|webp)$/i],
  ['https://www.iskultur.com.tr', /^\/dosyalar\/\d{4}\/\d{2}\/[\w-]+\.(?:jpe?g|png|webp)$/i],
  ['https://img.iskultur.com.tr', /^\/webp\/\d{4}\/\d{2}\/[\w-]+\.(?:jpe?g|png|webp)$/i],
  ['https://www.nubihar.com', /^\/shop\/covers\/project\/\d+$/],
  ['https://birikimdergisi.com', /^\/Images\/UserFiles\/Images\/Spot\/[\w-]+\.(?:jpe?g|png|webp)$/i],
  ['https://iletisim.com.tr', /^\/Images\/UserFiles\/Images\/Spot\/.+\.(?:jpe?g|png|webp)$/i],
]);

export const searchKey = value => value.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '')
  .replaceAll('ı', 'i').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function localBookMatches(books, query, limit = Infinity) {
  let isbn;
  try { isbn = canonicalIsbn(query); } catch {}
  const words = searchKey(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const matches = [];
  for (const book of books) {
    const text = searchKey([book.title, book.author, book.isbn].join(' '));
    let exactIsbn = false;
    try { exactIsbn = Boolean(isbn && isbn === canonicalIsbn(book.isbn)); } catch {}
    if (isbn ? exactIsbn : words.every(word => text.includes(word))) matches.push(book);
    if (matches.length >= limit) break;
  }
  return matches;
}

export function safeCover(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return '';
    if (catalogCoverPaths.get(url.origin)?.test(url.pathname)) {
      if (url.hostname === 'r2.1k-cdn.com' && url.search) return '';
      return url.href;
    }
    if (url.origin === 'https://i.idefix.com' && url.pathname.startsWith('/cache/')) return url.href;
    if (url.protocol === 'https:' && !url.port && /^image0[1-9]\.idefix\.com$/.test(url.hostname)
        && /^\/resize\/\d{1,4}\/\d{1,4}\/(?:cache|product)\//.test(url.pathname)) return url.href;
    if (url.origin === 'https://covers.openlibrary.org') return url.href;
    if (url.origin === 'https://books.google.com' && url.pathname === '/books/content'
        && /^[\w-]+$/.test(url.searchParams.get('id') ?? '') && url.searchParams.get('img') === '1') return url.href;
    return url.origin === 'https://img.kitapyurdu.com' && url.pathname.startsWith('/v1/getImage/') ? url.href : '';
  } catch { return ''; }
}
// Only locally generated JPEG data is accepted; never interpret arbitrary data URLs.
export function customCover(value) {
  if (value === '') return '';
  if (typeof value !== 'string' || value.length > 2_000_000
      || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error('Geçersiz özel kitap kapağı.');
  }
  return value;
}
export function customCoverFields(book) {
  return Object.hasOwn(book, 'customCover') ? { customCover: customCover(book.customCover) } : {};
}

// A pair is remembered by record id, so newly added editions are still reviewed.
function duplicateReviewFields(book) {
  if(!Array.isArray(book.duplicateReviewedWith)) return {};
  const ids=[...new Set(book.duplicateReviewedWith.filter(id=>typeof id==='string' && id && id!==book.id && id.length<=250))].sort().slice(0,10000);
  return ids.length ? {duplicateReviewedWith:ids} : {};
}
export function ownedBook(book) {
  const title = clean(book?.title, 250);
  if (!title) throw new Error('Kitap adını gir.');
  const pages = book.pages === '' || book.pages == null ? null : Number(book.pages);
  if (pages !== null && (!Number.isSafeInteger(pages) || pages < 1 || pages > 100000)) {
    throw new Error('Geçerli bir sayfa sayısı gir.');
  }
  const isbn = canonicalIsbn(book.isbn);
  return { id: book.id || (isbn ? 'isbn-' + isbn : crypto.randomUUID()), title, author: clean(book.author, 200),
    publisher: clean(book.publisher, 160), isbn, pages, cover: safeCover(book.cover), ...customCoverFields(book), ...classification(book), ...duplicateReviewFields(book), shelf: clean(book.shelf, 80) };
}
export function readInventory({ owned = [], shelves = [] }) {
  if (!Array.isArray(owned) || owned.length > 10000 || !Array.isArray(shelves) || shelves.length > 10000) {
    throw new Error('Kütüphane kayıtları geçersiz veya 10.000 kayıt sınırını aşıyor.');
  }
  const ids = new Set();
  const names = new Map();
  function shelfName(raw) {
    const name = clean(raw, 80);
    if (!name) return '';
    const key = fold(name);
    if (!names.has(key)) names.set(key, name);
    return names.get(key);
  }
  for (const name of shelves) {
    if (!shelfName(name)) throw new Error('Geçersiz raf adı.');
  }
  const books = owned.map(raw => {
    if (typeof raw?.id !== 'string' || !raw.id || ids.has(raw.id)) throw new Error('Geçersiz kütüphane kaydı.');
    ids.add(raw.id);
    return { ...ownedBook(raw), shelf: shelfName(raw.shelf) };
  });
  if (names.size > 10000) throw new Error('10.000 raf sınırına ulaşıldı.');
  return { shelves: [...names.values()], owned: books };
}
export function changeShelf(library, source, destination, merge) {
  if (!library.shelves.includes(source)) throw new Error('Düzenlenecek rafı seç.');
  const name = destination.trim().normalize('NFC');
  if (!name || name.length > 80) throw new Error('1–80 karakterlik bir raf adı gir.');
  const existing = library.shelves.find(shelf => shelf !== source && fold(shelf) === fold(name));
  if (merge && !existing) throw new Error('Birleştirmek için başka bir raf seç.');
  if (!merge && existing) throw new Error('Bu ad zaten var. İstersen rafları birleştirebilirsin.');
  const target = existing ?? name;
  const shelves = merge ? library.shelves.filter(shelf => shelf !== source)
    : library.shelves.map(shelf => shelf === source ? target : shelf);
  return { target, shelves, owned: library.owned.map(book => book.shelf === source ? { ...book, shelf: target } : book) };
}
export function ownedIdentity(book) {
  return book.isbn || JSON.stringify([book.title, book.author, book.publisher].map(fold));
}
export function importOwned(library, rows) {
  const owned = [...library.owned];
  const known = new Map(owned.map((book, index) => [ownedIdentity(book), index]));
  const ids = new Set(owned.map(book => book.id));
  let added = 0, updated = 0, skipped = 0;
  for (const row of rows) {
    const book = ownedBook(row);
    const identity = ownedIdentity(book);
    const index = known.get(identity);
    const previousCover = safeCover(row.previousCover);
    if (row.previousCover && (!previousCover || !book.cover || index === undefined
        || owned[index].cover !== previousCover)) {
      skipped++;
      continue;
    }
    if (index !== undefined) {
      if (book.cover && owned[index].cover !== book.cover && (!owned[index].cover || previousCover)) {
        owned[index] = { ...owned[index], cover: book.cover };
        updated++;
      } else skipped++;
      continue;
    }
    if (row.id && ids.has(row.id)) { skipped++; continue; }
    if (ids.has(book.id)) book.id = crypto.randomUUID();
    known.set(identity, owned.length);
    ids.add(book.id);
    owned.push(book);
    added++;
  }
  const inventory = readInventory({ shelves: library.shelves, owned });
  return { next: { ...library, ...inventory }, added, updated, skipped };
}
