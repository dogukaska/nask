import { canonicalIsbn, safeCover } from './inventory-model.js?v=20261217';
import { readLibrary, today, validDate, withPageCount } from './model.js?v=20261237';
import { readCsvRecords } from './owned-csv.js?v=20261223';

const idColumn = '1000Kitap v1 Book Id';
const rereadCollection = 'iki defa okuduklarım';
const field = (cells, index) => cells[index]?.trim() ?? '';

function importedIsbn(value) {
  try { return canonicalIsbn(value); }
  catch { return ''; }
}

export function readReadingCsv(source, maxDate = today()) {
  const [header, ...records] = readCsvRecords(source);
  const columns = new Map(header?.cells.map((name, index) => [name.trim(), index]));
  const required = [idColumn, 'Title', 'Author', 'ISBN', 'Readings', 'Collection'];
  if (required.some(name => !columns.has(name))) {
    throw new Error('1000Kitap’tan indirilen kitaplık CSV dosyasını seç.');
  }
  const get = (cells, name) => field(cells, columns.get(name));
  const pagesColumn = ['Number of Pages', 'Page Count', 'Pages', 'Sayfa Sayısı'].find(name => columns.has(name));
  const rereads = new Set();
  const rows = [];
  const errors = [];
  for (const { cells, line } of records) {
    try {
      if (cells.length !== header.cells.length) throw new Error('Sütun sayısı uyuşmuyor.');
      const collection = get(cells, 'Collection');
      if (collection) {
        const [, , name, , ids] = JSON.parse(collection);
        if (name?.toLocaleLowerCase('tr').trim() === rereadCollection && Array.isArray(ids)) {
          for (const id of ids) rereads.add(String(id));
        }
      }
      const id = get(cells, idColumn);
      if (!id && collection) continue;
      const title = get(cells, 'Title');
      if (!/^\d{1,20}$/.test(id) || !title) throw new Error('Kitap adı veya 1000Kitap kimliği eksik.');
      const isbn = importedIsbn(get(cells, 'ISBN'));
      const rawCover = get(cells, 'Cover');
      const suppliedCover = safeCover(rawCover);
      if (rawCover && !suppliedCover) errors.push(line + '. satır: Kapak adresi desteklenmiyor.');
      const rawPrevious = get(cells, 'Previous Cover');
      if (rawPrevious) {
        const previousCover = safeCover(rawPrevious);
        if (!previousCover || !suppliedCover) throw new Error('Kapak değişimi için iki geçerli kapak adresi gir.');
        rows.push({ id, title, isbn, previousCover, suppliedCover });
        continue;
      }
      const readings = JSON.parse(get(cells, 'Readings') || '[]');
      if (!Array.isArray(readings) || readings.some(row => !Array.isArray(row))) {
        throw new Error('Okuma kayıtları geçersiz.');
      }
      rows.push({ id, title, author: get(cells, 'Author'), isbn, readings, line, suppliedCover, pages: Number(get(cells, pagesColumn)) });
    } catch (error) {
      errors.push(line + '. satır: ' + error.message);
    }
  }
  const books = [];
  for (const { id, title, author, isbn, readings, line, suppliedCover, pages, previousCover } of rows) {
    if (previousCover) {
      books.push({ id: '1000kitap-' + id, title, isbn, cover: suppliedCover, previousCover });
      continue;
    }
    const relevant = readings.filter(([status]) => status === 1 || status === 3);
    const events = relevant.map(([status, , date]) => ({ status, date: typeof date === 'string' ? date.slice(0, 10) : '' }));
    if (events.some(({ date }) => !validDate(date) || date <= '1970-01-01' || date > maxDate)) {
      errors.push(line + '. satır: Geçersiz okuma tarihi.');
    }
    const dated = events.filter(({ date }) => validDate(date) && date > '1970-01-01' && date <= maxDate);
    const finishes = dated.filter(event => event.status === 1).map(event => event.date).sort();
    const pauses = [...new Set(dated.filter(event => event.status === 3).map(event => event.date))].sort();
    const pausedOn = pauses.at(-1);
    const finishedOn = finishes.at(-1) ?? '';
    const readTwice = rereads.has(id) || relevant.filter(([status]) => status === 1).length >= 2;
    if (!finishedOn && !pausedOn && !readTwice) continue;
    const finished = !pausedOn || Boolean(finishedOn && finishedOn >= pausedOn);
    const sessions = pauses.slice(0, finished ? pauses.length : -1).map(date => ({
      status: 'paused', pausedOn: date, finishedOn: '', pages: null, log: [],
    }));
    // A later abandoned reread must not erase earlier completions or their page totals.
    const history = {status:'finished', finishedOn, readTwice,
      firstFinishedOn: finishes.at(-2) || '', earlierFinishedOn: finishes.slice(0, -2)};
    if (!finished && finishedOn) sessions.push(withPageCount({...history, pages:null, log:[]}, pages));
    sessions.sort((a,b)=>(a.pausedOn||a.finishedOn).localeCompare(b.pausedOn||b.finishedOn));
    const book = { id: '1000kitap-' + id, title, author, isbn, pages: null, log: [],
      cover: suppliedCover || (isbn ? 'https://covers.openlibrary.org/b/isbn/' + isbn + '-M.jpg?default=false' : ''),
      suppliedCover: Boolean(suppliedCover),
      ...(finished ? history : {status:'paused', pausedOn, finishedOn:''}),
      ...(sessions.length ? {sessions} : {}) };
    books.push(withPageCount(book, pages));
  }
  return { books, errors };
}

export function importReadingBooks(library, books) {
  const next = [...library.books];
  const ids = new Map(next.map((book, index) => [book.id, index]));
  const isbns = new Map();
  next.forEach((book, index) => {
    const isbn = importedIsbn(book.isbn);
    if (isbn) isbns.set(isbn, index);
  });
  let added = 0;
  let updated = 0;
  for (const book of books) {
    if (book.previousCover) {
      const position = ids.get(book.id);
      const existing = next[position];
      if (existing?.cover === book.previousCover && existing.title === book.title && existing.isbn === book.isbn
          && book.cover !== existing.cover) {
        next[position] = { ...existing, cover: book.cover };
        updated++;
      }
      continue;
    }
    const index = ids.get(book.id) ?? (book.isbn ? isbns.get(book.isbn) : undefined);
    if (index === undefined) {
      ids.set(book.id, next.length);
      if (book.isbn) isbns.set(book.isbn, next.length);
      next.push(book);
      added++;
    } else {
      const existing = next[index];
      const patch = {};
      if (!existing.cover && book.cover) patch.cover = book.cover;
      if (book.suppliedCover && existing.id === book.id && existing.cover !== book.cover
          && /^https:\/\/covers\.openlibrary\.org\/b\/isbn\//.test(existing.cover)) {
        patch.cover = book.cover;
      }
      if (existing.status === 'finished' && book.readTwice && !existing.readTwice) patch.readTwice = true;
      if (existing.status === 'finished' && !existing.firstFinishedOn && book.firstFinishedOn
          && book.firstFinishedOn <= existing.finishedOn) patch.firstFinishedOn = book.firstFinishedOn;
      if (existing.status === 'finished' && book.earlierFinishedOn?.length && existing.finishedOn === book.finishedOn) {
        const earlier = [...new Set([...(existing.earlierFinishedOn ?? []), ...book.earlierFinishedOn])].sort();
        if (earlier.length !== (existing.earlierFinishedOn?.length ?? 0) && earlier.every(date => date <= (existing.firstFinishedOn || patch.firstFinishedOn || existing.finishedOn))) patch.earlierFinishedOn = earlier;
      }
      const completed = withPageCount(existing, book.pages);
      if (completed !== existing || Object.keys(patch).length) {
        next[index] = { ...completed, ...patch };
        updated++;
      }
    }
  }
  return { next: readLibrary({ ...library, books: next }), added, updated, skipped: books.length - added - updated };
}
