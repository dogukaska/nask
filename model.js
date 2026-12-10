import { readInventory, safeCover, customCoverFields } from './inventory-model.js?v=20261210';
export const states = {
  planned: 'Okuyacağım', reading: 'Okuyorum', finished: 'Okudum', paused: 'Yarıda bıraktım',
};
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = () => dayFormatter.format(new Date());
export const blankLibrary = () => ({ version: 1, books: [], goals: {}, shelves: [], owned: [] });
export const lastPage = book => book.log.reduce((sum, entry) => sum + entry.pages, 0);
export const finishDates = book => [...(book.earlierFinishedOn ?? []), book.firstFinishedOn, book.finishedOn].filter(Boolean);

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const count = (raw, allowZero = false) => {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > 100000 || value < (allowZero ? 0 : 1)) {
    throw new Error('Geçerli bir sayfa sayısı gir.');
  }
  return value;
};
export function readLibrary(value) {
  if (value?.version !== 1 || !Array.isArray(value.books) || value.books.length > 10000
      || !value.goals || typeof value.goals !== 'object' || Array.isArray(value.goals)) {
    throw new Error('Geçerli bir okuma rafı yedeği seç.');
  }
  const ids = new Set();
  const books = value.books.map(book => {
    if (typeof book?.id !== 'string' || !book.id || ids.has(book.id) || !text(book.title, 250)
        || !Object.hasOwn(states, book.status) || !Array.isArray(book.log) || book.log.length > 100000
        || (book.status === 'finished'
          ? !validDate(book.finishedOn) && (book.readTwice !== true || Boolean(book.finishedOn))
          : Boolean(book.finishedOn))) {
      throw new Error('Yedekte geçersiz kitap kaydı var.');
    }
    ids.add(book.id);
    const pages = book.pages == null ? null : count(book.pages);
    const dates = new Set();
    const log = book.log.map(entry => {
      if (!validDate(entry?.date) || dates.has(entry.date) || (book.finishedOn && entry.date > book.finishedOn)) {
        throw new Error('Yedekte geçersiz okuma tarihi var.');
      }
      dates.add(entry.date);
      return { date: entry.date, pages: count(entry.pages) };
    }).sort((a, b) => a.date.localeCompare(b.date));
    const parsed = { id: book.id, key: text(book.key, 90), title: text(book.title, 250), author: text(book.author, 200),
      publisher: text(book.publisher, 160), edition: text(book.edition, 90), isbn: text(book.isbn, 25), cover: safeCover(book.cover), ...customCoverFields(book),
      pages, status: book.status, finishedOn: book.finishedOn || '', log };
    if (book.status === 'finished' && book.readTwice === true) {
      const first = book.firstFinishedOn;
      if (first && (!validDate(first) || !parsed.finishedOn || first > parsed.finishedOn)) {
        throw new Error('İlk bitirme tarihi geçersiz.');
      }
      parsed.readTwice = true;
      if (first) parsed.firstFinishedOn = first;
    }
    if (book.earlierFinishedOn !== undefined && book.status === 'finished' && book.readTwice === true) {
      const dates = book.earlierFinishedOn;
      if (!Array.isArray(dates) || dates.length > 1000 || dates.some(date => !validDate(date) || !parsed.finishedOn || date > (parsed.firstFinishedOn || parsed.finishedOn))) {
        throw new Error('Önceki bitirme tarihleri geçersiz.');
      }
      if (dates.length) parsed.earlierFinishedOn = [...dates].sort();
    }
    if (book.status === 'paused' && book.pausedOn) {
      if (!validDate(book.pausedOn)) throw new Error('Yarıda bırakma tarihi geçersiz.');
      parsed.pausedOn = book.pausedOn;
    }
    if (parsed.status === 'finished' && Number.isSafeInteger(book.shelfIndex) && book.shelfIndex >= 0) {
      parsed.shelfIndex = book.shelfIndex;
    }
    if (lastPage(parsed) > (pages ?? 100000) || (parsed.finishedOn && pages && lastPage(parsed) !== pages)) {
      throw new Error('Yedekteki ilerleme kitabın sayfa sayısıyla uyuşmuyor.');
    }
    if (parsed.finishedOn && book.completionPages !== undefined) {
      const completionPages = count(book.completionPages, true);
      if (completionPages > (log.find(entry => entry.date === parsed.finishedOn)?.pages ?? 0)) throw new Error('Bitiş sayfaları ilerlemeyle uyuşmuyor.');
      parsed.completionPages = completionPages;
    }
    return parsed;
  });
  const goals = Object.fromEntries(Object.entries(value.goals).map(([year, target]) => {
    if (!/^\d{4}$/.test(year) || !Number.isSafeInteger(target) || target < 1 || target > 999) {
      throw new Error('Yedekteki okuma hedefi geçersiz.');
    }
    return [year, target];
  }));
  return { version: 1, books, goals, ...readInventory(value) };
}

export function saveBook(library, details, maxDate = today()) {
  const original = library.books.find(book => book.id === details.id);
  const date = details.date || maxDate;
  if (!validDate(date) || date > maxDate) throw new Error('Bugün ya da geçmiş bir okuma tarihi seç.');
  const pages = details.pages === '' || details.pages == null ? null : count(details.pages);
  const finished = details.status === 'finished';
  const readTwice = finished && details.readTwice === true;
  const undated = readTwice && !details.date;
  const previousPage = original ? lastPage(original) : 0;
  const current = undated ? previousPage : finished && pages ? pages : count(details.current || 0, true);
  if (details.status === 'planned' && current) throw new Error('İlerleme kaydetmek için okuma durumunu değiştir.');
  const nextPage = details.status === 'planned' ? previousPage : current;
  if (readTwice && details.firstFinishedOn
      && (undated || !validDate(details.firstFinishedOn) || details.firstFinishedOn > date)) {
    throw new Error('İlk bitirme tarihi, son bitirme tarihinden sonra olamaz.');
  }
  if (pages && nextPage > pages) throw new Error('Okunan sayfa, kitabın toplam sayfasını aşamaz.');
  if (readTwice && details.earlierFinishedOn?.some(value => !validDate(value) || value > (details.firstFinishedOn || date))) {
    throw new Error('Önceki bitirme tarihleri geçersiz.');
  }
  const log = (original?.log ?? []).map(entry => ({ ...entry }));
  let completionPages = original?.completionPages ?? 0;
  if (original?.finishedOn && finished && !undated && date !== original.finishedOn && completionPages) {
    const completion = log.find(entry => entry.date === original.finishedOn);
    const target = log.find(entry => entry.date === date);
    completion.pages -= completionPages;
    if (target) target.pages += completionPages;
    else log.push({ date, pages: completionPages });
  }
  const latestProgress = log.filter(entry => entry.pages).reduce((latest, entry) => entry.date > latest ? entry.date : latest, '');
  if (finished && !undated && latestProgress && date < latestProgress) {
    throw new Error('Bitiş tarihi, son okuma kaydından önce olamaz.');
  }
  log.sort((a, b) => a.date.localeCompare(b.date));
  let change = nextPage - (original ? lastPage(original) : 0);
  if (change > 0) {
    const prior = log.find(entry => entry.date === date);
    if (prior) prior.pages += change;
    else log.push({ date, pages: change });
    if (finished && !undated) completionPages += change;
  } else if (change < 0) {
    for (let i = log.length - 1; i >= 0 && change < 0; i--) {
      const removed = Math.min(log[i].pages, -change);
      log[i].pages -= removed;
      if (finished && log[i].date === date) completionPages = Math.max(0, completionPages - removed);
      change += removed;
    }
  }
  const book = { ...details, id: original?.id ?? crypto.randomUUID(), pages,
    finishedOn: finished && !undated ? date : '', readTwice,
    pausedOn: details.status === 'paused' ? date : '', completionPages, log: log.filter(entry => entry.pages) };
  if (original?.finishedOn.slice(0, 4) !== book.finishedOn.slice(0, 4)) delete book.shelfIndex;
  return readLibrary({ ...library, books: [...library.books.filter(row => row.id !== book.id), book] });
}

export function withPageCount(book, pages) {
  if (book.pages || !Number.isSafeInteger(pages) || pages < 1 || pages > 100000 || lastPage(book) > pages) return book;
  const remaining = book.finishedOn ? pages - lastPage(book) : 0;
  if (!remaining) return { ...book, pages };
  const log = [...book.log];
  const final = log.at(-1);
  if (final?.date === book.finishedOn) log[log.length - 1] = { ...final, pages: final.pages + remaining };
  else log.push({ date: book.finishedOn, pages: remaining });
  return { ...book, pages, log, completionPages: (book.completionPages ?? 0) + remaining };
}

const earlierReads = book => finishDates(book).slice(0, -1).filter(date => date < book.finishedOn);
export const totalReadPages = book => lastPage(book) + earlierReads(book).length * (book.pages ?? 0);

export function yearStats(library, year) {
  const prefix = String(year) + '-';
  const finished = library.books.filter(book => finishDates(book).some(date => date.startsWith(prefix)));
  return {
    finished,
    pages: library.books.reduce((sum, book) => sum
      + book.log.reduce((total, entry) => total + (entry.date.startsWith(prefix) ? entry.pages : 0), 0)
      + earlierReads(book).filter(date => date.startsWith(prefix)).length * (book.pages ?? 0), 0),
    missingPages: finished.filter(book => !book.pages && (
      !lastPage(book) || earlierReads(book).some(date => date.startsWith(prefix)))).length,
    goal: library.goals[year] ?? 0,
  };
}
