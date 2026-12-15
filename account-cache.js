import { readLibrary } from './model.js?v=20261237';

const same = (left, right) => left === right || JSON.stringify(left) === JSON.stringify(right);

function bookPatch(local, base) {
  const current = new Map(local.map((book, index) => [book.id, { book, index }]));
  const added = new Set(current.keys());
  const previous = [];
  const order = [];
  let lastIndex = -1;
  let reordered = false;
  for (const [index, book] of base.entries()) {
    const entry = current.get(book.id);
    added.delete(book.id);
    if (!entry || !same(entry.book, book)) {
      previous.push([index, book]);
    } else {
      order.push(book.id);
      if (entry.index < lastIndex) reordered = true;
      lastIndex = entry.index;
    }
  }
  if (!added.size && !previous.length && !reordered) return;
  // Surviving books normally keep their relative order, even when edited books move.
  return { added: [...added], previous, ...(reordered ? { order } : {}) };
}

function restoreBooks(books, { added, previous, order }) {
  const remaining = new Map(books.map(book => [book.id, book]));
  const invalid = () => new Error('Eşitleme önbelleği okunamadı.');
  for (const id of added) {
    if (!remaining.delete(id)) throw invalid();
  }
  for (const [, book] of previous) remaining.delete(book.id);
  if (order && (order.length !== remaining.size || new Set(order).size !== remaining.size
      || order.some(id => !remaining.has(id)))) throw invalid();
  const survivors = order ? order.map(id => remaining.get(id)) : [...remaining.values()];
  const base = [];
  let survivorIndex = 0;
  for (const [index, book] of previous) {
    const gap = index - base.length;
    if (!Number.isSafeInteger(index) || gap < 0 || survivorIndex + gap > survivors.length) {
      throw invalid();
    }
    while (base.length < index) base.push(survivors[survivorIndex++]);
    base.push(book);
  }
  return base.concat(survivors.slice(survivorIndex));
}

export function readAccountCache(data) {
  const library = readLibrary(data.library);
  if (Object.hasOwn(data, 'basePatch')) {
    const { books, owned, goals, pageGoals, shelves } = data.basePatch;
    const base = readLibrary({
      ...library,
      books: books ? restoreBooks(library.books, books) : library.books,
      owned: owned ? restoreBooks(library.owned, owned) : library.owned,
      goals: goals ?? library.goals,
      pageGoals: pageGoals ?? library.pageGoals,
      shelves: shelves ?? library.shelves,
    });
    return { library, base };
  }
  const base = readLibrary(data.baseChanges ? { ...library, ...data.baseChanges } : data.base);
  return { library, base };
}

export function writeAccountCache(library, base) {
  const basePatch = {};
  for (const key of ['books', 'owned']) {
    if (library[key] === base[key]) continue;
    const patch = bookPatch(library[key], base[key]);
    if (patch) basePatch[key] = patch;
  }
  for (const key of ['goals', 'pageGoals', 'shelves']) {
    if (!same(library[key], base[key])) basePatch[key] = base[key] ?? {};
  }
  return JSON.stringify(Object.keys(basePatch).length ? { library, basePatch } : { library, baseChanges: {} });
}
