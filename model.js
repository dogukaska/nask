export const states = {
  planned: 'Okuyacağım', reading: 'Okuyorum', finished: 'Okudum', paused: 'Yarıda bıraktım',
};
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = () => dayFormatter.format(new Date());
export const blankLibrary = () => ({ version: 1, books: [], goals: {} });
export const lastPage = book => book.log.reduce((sum, entry) => sum + entry.pages, 0);

function validDate(value) {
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
function coverUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === 'https://covers.openlibrary.org' ? url.href : '';
  } catch { return ''; }
}

export function readLibrary(value) {
  if (value?.version !== 1 || !Array.isArray(value.books) || value.books.length > 10000
      || !value.goals || typeof value.goals !== 'object' || Array.isArray(value.goals)) {
    throw new Error('Geçerli bir okuma rafı yedeği seç.');
  }
  const ids = new Set();
  const books = value.books.map(book => {
    if (typeof book?.id !== 'string' || !book.id || ids.has(book.id) || !text(book.title, 250)
        || !Object.hasOwn(states, book.status) || !Array.isArray(book.log) || book.log.length > 100000
        || (book.status === 'finished' ? !validDate(book.finishedOn) : Boolean(book.finishedOn))) {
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
      publisher: text(book.publisher, 160), edition: text(book.edition, 90), isbn: text(book.isbn, 25), cover: coverUrl(book.cover),
      pages, status: book.status, finishedOn: book.finishedOn || '', log };
    if (lastPage(parsed) > (pages ?? 100000) || (parsed.status === 'finished' && pages && lastPage(parsed) !== pages)) {
      throw new Error('Yedekteki ilerleme kitabın sayfa sayısıyla uyuşmuyor.');
    }
    if (parsed.finishedOn && book.completionPages !== undefined) {
      const completionPages = count(book.completionPages, true);
      if (completionPages > (log.find(entry => entry.date === parsed.finishedOn)?.pages ?? 0)) {
        throw new Error('Yedekteki bitiş kaydı kitabın ilerlemesiyle uyuşmuyor.');
      }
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
  return { version: 1, books, goals };
}

export function saveBook(library, details, maxDate = today()) {
  const original = library.books.find(book => book.id === details.id);
  const date = details.date || maxDate;
  if (!validDate(date) || date > maxDate) throw new Error('Bugün ya da geçmiş bir okuma tarihi seç.');
  const pages = details.pages === '' || details.pages == null ? null : count(details.pages);
  const previousPage = original ? lastPage(original) : 0;
  const current = details.status === 'finished' && pages ? pages : count(details.current || 0, true);
  if (details.status === 'planned' && current) throw new Error('İlerleme kaydetmek için okuma durumunu değiştir.');
  const nextPage = details.status === 'planned' ? previousPage : current;
  if (pages && nextPage > pages) throw new Error('Okunan sayfa, kitabın toplam sayfasını aşamaz.');
  const log = (original?.log ?? []).map(entry => ({ ...entry }));
  const finished = details.status === 'finished';
  // Older backups group all pages by day and cannot identify pages from the finish action.
  let completionPages = original?.completionPages ?? 0;
  if (finished && completionPages && date !== original.finishedOn) {
    const completion = log.find(entry => entry.date === original.finishedOn);
    const target = log.find(entry => entry.date === date);
    completion.pages -= completionPages;
    if (target) target.pages += completionPages;
    else log.push({ date, pages: completionPages });
  }
  const latestProgress = log.filter(entry => entry.pages).reduce((latest, entry) => entry.date > latest ? entry.date : latest, '');
  if (finished && latestProgress && date < latestProgress) {
    throw new Error('Bitiş tarihi, son okuma kaydından önce olamaz.');
  }
  log.sort((a, b) => a.date.localeCompare(b.date));
  let change = nextPage - previousPage;
  if (change > 0) {
    const prior = log.find(entry => entry.date === date);
    if (prior) prior.pages += change;
    else log.push({ date, pages: change });
    if (finished) completionPages += change;
  } else if (change < 0) {
    for (let i = log.length - 1; i >= 0 && change < 0; i--) {
      const removed = Math.min(log[i].pages, -change);
      log[i].pages -= removed;
      if (finished && log[i].date === date) completionPages = Math.max(0, completionPages - removed);
      change += removed;
    }
  }
  const book = { ...details, id: original?.id ?? crypto.randomUUID(), pages,
    finishedOn: finished ? date : '', completionPages, log: log.filter(entry => entry.pages) };
  return readLibrary({ ...library, books: [...library.books.filter(row => row.id !== book.id), book] });
}

export function yearStats(library, year) {
  const prefix = String(year) + '-';
  return {
    finished: library.books.filter(book => book.finishedOn.startsWith(prefix)),
    pages: library.books.reduce((sum, book) => book.log.reduce((total, entry) =>
      total + (entry.date.startsWith(prefix) ? entry.pages : 0), sum), 0),
    goal: library.goals[year] ?? 0,
  };
}
