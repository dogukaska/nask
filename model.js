import { readingDetails } from './book-details.js?v=20261211';
import { readInventory, safeCover, customCoverFields } from './inventory-model.js?v=20261217';
export const states = {
  planned: 'Okuyacağım', reading: 'Okuyorum', finished: 'Okudum', paused: 'Yarıda bıraktım',
};
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = () => dayFormatter.format(new Date());
export const blankLibrary = () => ({ version: 1, books: [], goals: {}, shelves: [], owned: [] });
export const lastPage = book => book.log.reduce((sum, entry) => sum + entry.pages, 0);
const ownFinishDates = book => [...(book.earlierFinishedOn ?? []), book.firstFinishedOn, book.finishedOn].filter(Boolean);
export const readingRuns = book => [...(book.sessions ?? []), book];
export const finishDates = book => readingRuns(book).flatMap(ownFinishDates);
export const pauseDates = book => readingRuns(book).filter(run => run.status === 'paused' && run.pausedOn)
  .map(run => run.pausedOn);
export const readingDates = book => readingRuns(book).flatMap(run => run.log.map(entry => entry.date));
export const sessionCount = book => readingRuns(book).length;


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
      pages, status: book.status, finishedOn: book.finishedOn || '', log, ...readingDetails(book) };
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
    if (book.sessions !== undefined) {
      if (!Array.isArray(book.sessions) || book.sessions.length > 1000) throw new Error('Okuma oturumları geçersiz.');
      const sessions = book.sessions.map((run, index) => {
        if (!run || !['finished', 'paused'].includes(run.status)) throw new Error('Arşivlenmiş oturum geçersiz.');
        const validated = readLibrary({version: 1, goals: {}, books: [{
          id: String(index), title: 'Oturum', status: run.status, pages: run.pages, log: run.log,
          finishedOn: run.finishedOn, pausedOn: run.pausedOn, readTwice: run.readTwice,
          firstFinishedOn: run.firstFinishedOn, earlierFinishedOn: run.earlierFinishedOn,
          completionPages: run.completionPages
        }]}).books[0];
        const {status, pages, log, finishedOn, pausedOn, readTwice, firstFinishedOn, earlierFinishedOn, completionPages} = validated;
        return {status, pages, log, finishedOn, ...(pausedOn ? {pausedOn} : {}), ...(readTwice ? {readTwice} : {}),
          ...(firstFinishedOn ? {firstFinishedOn} : {}), ...(earlierFinishedOn ? {earlierFinishedOn} : {}),
          ...(completionPages !== undefined ? {completionPages} : {})};
      });
      if (sessions.length) parsed.sessions = sessions;
    }
    return parsed;
  });
  const goals = readGoals(value.goals, 999);
  const pageGoals = readGoals(value.pageGoals === undefined ? {} : value.pageGoals, 9_999_999);
  return { version: 1, books, goals, ...readInventory(value),
    ...(Object.keys(pageGoals).length ? { pageGoals } : {}) };
}

function readGoals(goals, limit) {
  const invalid = () => new Error('Yedekteki okuma hedefi geçersiz.');
  if (!goals || typeof goals !== 'object' || Array.isArray(goals)) throw invalid();
  return Object.fromEntries(Object.entries(goals).map(([year, target]) => {
    if (!/^\d{4}$/.test(year) || !Number.isSafeInteger(target) || target < 1 || target > limit) throw invalid();
    return [year, target];
  }));
}

export function saveBook(library, details, maxDate = today()) {
  const original = library.books.find(book => book.id === details.id);
  const date = details.date || maxDate;
  if (!validDate(date) || date > maxDate) throw new Error('Bugün ya da geçmiş bir okuma tarihi seç.');
  const pages = details.pages === '' || details.pages == null ? null : count(details.pages);
  const finished = details.status === 'finished';
  const paused = details.status === 'paused';
  const readTwice = finished && details.readTwice === true;
  const undated = readTwice && !details.date;
  const previousPage = original ? lastPage(original) : 0;
  const pauseWithoutPage = paused && (details.current === '' || details.current == null);
  const log = (original?.log ?? []).map(entry => ({ ...entry }));
  // When correcting a finish, the edition total may have been added automatically.
  // Keep any separate progress already logged before or on that date.
  if (pauseWithoutPage && original?.finishedOn && original.pages) {
    const completion = log.find(entry => entry.date === original.finishedOn);
    if (completion) completion.pages -= original.completionPages ?? completion.pages;
  }
  const current = pauseWithoutPage ? log.reduce((sum, entry) => sum + entry.pages, 0)
    : undated ? previousPage : finished && pages ? pages : count(details.current || 0, true);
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
  let change = nextPage - log.reduce((sum, entry) => sum + entry.pages, 0);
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
    pausedOn: paused ? date : '', completionPages, log: log.filter(entry => entry.pages) };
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

// Distinct completions may share a date; only the last one is in the page log.
const earlierReads = book => book.finishedOn ? ownFinishDates(book).slice(0, -1) : [];
export const runPages = (run, prefix = '') => run.log.reduce((sum, entry) => sum + (entry.date.startsWith(prefix) ? entry.pages : 0), 0)
  + earlierReads(run).filter(date => date.startsWith(prefix)).length * (run.pages ?? 0);
export function readingPageEntries(run){return [...run.log,...earlierReads(run).map(date=>({date,pages:run.pages??0}))];}
export const totalReadPages = book => readingRuns(book).reduce((sum, run) => sum + runPages(run), 0);
export function startReadingSession(library, id) {
  const book = library.books.find(row => row.id === id);
  if (!book || !['finished','paused'].includes(book.status)) throw new Error('Yeni oturum için mevcut okumayı bitir veya yarıda bırak.');
  const {status, pages, log, finishedOn, pausedOn, readTwice, firstFinishedOn, earlierFinishedOn, completionPages} = book;
  const sessions = [...(book.sessions ?? []), {status, pages, log, finishedOn, pausedOn, readTwice, firstFinishedOn, earlierFinishedOn, completionPages}];
  const next = {...book, sessions, status: 'reading', log: [], finishedOn: '', pausedOn: '', readTwice: false,
    firstFinishedOn: '', earlierFinishedOn: [], completionPages: undefined};
  return readLibrary({...library, books: library.books.map(row => row.id === id ? next : row)});
}

export function yearStats(library, year) {
  const prefix = String(year) + '-';
  const finished = library.books.filter(book => finishDates(book).some(date => date.startsWith(prefix)));
  const completed = new Set(finished);
  const paused = library.books.filter(book => !completed.has(book) && pauseDates(book).some(date => date.startsWith(prefix))).length;
  return {
    finished,
    paused,
    pages: library.books.reduce((sum, book) => sum + readingRuns(book).reduce((total, run) => total + runPages(run, prefix), 0), 0),
    missingPages: finished.filter(book => readingRuns(book).some(run => !run.pages && ownFinishDates(run).some(date => date.startsWith(prefix)) && (!lastPage(run) || earlierReads(run).some(date => date.startsWith(prefix))))).length,
    goal: library.goals[year] ?? 0,
    pageGoal: library.pageGoals?.[year] ?? 0,
  };
}
