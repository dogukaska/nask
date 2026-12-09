import { readLibrary } from './model.js?v=5';

export function readAccountCache(data) {
  const library = readLibrary(data.library);
  const base = readLibrary(data.baseChanges ? { ...library, ...data.baseChanges } : data.base);
  return { library, base };
}

export function writeAccountCache(library, base) {
  const baseChanges = {};
  for (const key of ['books', 'goals', 'shelves', 'owned']) {
    if (library[key] !== base[key] && JSON.stringify(library[key]) !== JSON.stringify(base[key])) {
      baseChanges[key] = base[key];
    }
  }
  return JSON.stringify({ library, baseChanges });
}
