import { canonicalIsbn, importOwned, localBookMatches, searchKey, ownedBook, ownedIdentity, readInventory } from './inventory-model.js?v=6';
import { searchBookCatalogs } from './catalog.js?v=8';
import { bindOwnedCsv } from './owned-csv.js?v=5';
import { prepareDeviceCover, readDeviceCover, writeDeviceCover } from './device-cover.js';

const $ = id => document.getElementById(id);
const fields = ['title', 'author', 'publisher', 'isbn', 'pages', 'shelf'];
const byName = (a, b) => a.localeCompare(b, 'tr');
const sameName = (a, b) => a.trim().toLocaleLowerCase('tr') === b.trim().toLocaleLowerCase('tr');
const pageSize = 50;
const coverCacheSize = pageSize * 3;

export function setupInventory({ getLibrary, getScope, commit, listRow, notice, isReading, onReadingScan }) {
  let editing;
  let filter = '*';
  let camera;
  let page = 1;
  let indexedBooks;
  let sortedBooks = [];
  const searchTexts = new WeakMap();
  const rowCache = new Map();
  const pagers = [...document.querySelectorAll('[data-owned-pages]')];
  const selectedShelf = () => filter.startsWith(':') ? filter.slice(1) : '';

  function render() {
    const { shelves } = getLibrary();
    const names = [...shelves].sort(byName);
    if (filter.startsWith(':') && !names.includes(selectedShelf())) { filter = '*'; page = 1; }
    const selector = $('owned-filter');
    selector.replaceChildren(new Option('Tüm raflar', '*'), new Option('Henüz rafa konmamış', ''),
      ...names.map(name => new Option(name, ':' + name)));
    selector.value = filter;
    $('shelf-names').replaceChildren(...names.map(name => new Option(name, name)));
    renderBooks();
  }
  function rowFor(book) {
    let entry = rowCache.get(book.id);
    if (!entry || ['title', 'author', 'shelf', 'cover'].some(key => entry.book[key] !== book[key])) {
      const added = { book };
      const scope = getScope();
      added.node = listRow(book, [book.author, book.shelf].filter(Boolean).join(' · '),
        'Kitabı düzenle', () => edit(added.book), '#i-pencil', () => readDeviceCover(scope, book.id));
      entry = added;
    }
    entry.book = book;
    rowCache.delete(book.id);
    rowCache.set(book.id, entry);
    if (rowCache.size > coverCacheSize) rowCache.delete(rowCache.keys().next().value);
    return entry.node;
  }
  function renderPagers(last) {
    const start = Math.max(1, Math.min(page - 1, last - 3));
    const middle = Array.from({ length: Math.min(4, last) }, (_, i) => start + i);
    const numbers = [...new Set([1, ...middle, last])];
    for (const pager of pagers) {
      const button = (label, destination) => {
        const control = document.createElement('button');
        control.type = 'button';
        control.textContent = label;
        control.dataset.page = destination;
        return control;
      };
      const previous = button('‹', page - 1);
      previous.setAttribute('aria-label', 'Önceki sayfa');
      previous.disabled = page === 1;
      const next = button('›', page + 1);
      next.setAttribute('aria-label', 'Sonraki sayfa');
      next.disabled = page === last;
      const controls = [previous];
      numbers.forEach((number, i) => {
        if (i > 0 && number - numbers[i - 1] > 1) {
          const gap = document.createElement('span');
          gap.textContent = '…';
          gap.setAttribute('aria-hidden', 'true');
          controls.push(gap);
        }
        const control = button(number.toLocaleString('tr'), number);
        control.setAttribute('aria-label', number + '. sayfa');
        if (number === page) control.setAttribute('aria-current', 'page');
        controls.push(control);
      });
      pager.replaceChildren(...controls, next);
      pager.hidden = last === 1;
    }
  }
  function renderBooks() {
    const { owned } = getLibrary();
    if (owned !== indexedBooks) {
      indexedBooks = owned;
      sortedBooks = [...owned].sort((a, b) => byName(a.title, b.title));
    }
    const query = searchKey($('owned-search').value);
    const terms = query ? query.split(' ') : [];
    const shown = sortedBooks.filter(book => {
      if (filter !== '*' && book.shelf !== selectedShelf()) return false;
      if (!terms.length) return true;
      let text = searchTexts.get(book);
      if (text === undefined) {
        text = searchKey(book.title + ' ' + book.author);
        searchTexts.set(book, text);
      }
      return terms.every(term => text.includes(term));
    });
    const last = Math.max(1, Math.ceil(shown.length / pageSize));
    page = Math.min(page, last);
    const offset = (page - 1) * pageSize;
    const range = last > 1 ? ' · ' + (offset + 1).toLocaleString('tr') + '–'
      + Math.min(offset + pageSize, shown.length).toLocaleString('tr') : '';
    $('owned-count').textContent = shown.length ? shown.length.toLocaleString('tr') + ' kitap' + range
      : query ? 'Eşleşen kitap bulunamadı.'
      : filter === '*' ? 'Sahip olduğun ilk kitabı + ile ekleyebilirsin.' : 'Bu rafta henüz kitap yok.';
    $('owned-books').replaceChildren(...shown.slice(offset, offset + pageSize).map(rowFor));
    renderPagers(last);
  }
  for (const pager of pagers) {
    pager.addEventListener('click', event => {
      const control = event.target.closest('button[data-page]');
      if (!control || control.disabled || control.hasAttribute('aria-current')) return;
      page = Number(control.dataset.page);
      renderBooks();
      pagers[0].querySelector('[aria-current="page"]').focus({ preventScroll: true });
      $('owned-count').scrollIntoView({ block: 'start' });
    });
  }
  function showFirstPage() {
    page = 1;
    renderBooks();
  }
  function saveRows(rows) {
    const { next, added, updated, skipped } = importOwned(getLibrary(), rows);
    if (added || updated) commit(next);
    render();
    return { added, updated, skipped };
  }
  const resetCsv = bindOwnedCsv($('owned-csv'), {
    getBooks: () => getLibrary().owned, importRows: saveRows, notify: notice,
  });
  const searchToggle = $('owned-search-toggle');
  const searchField = $('owned-search-field');
  const search = $('owned-search');
  function showSearch(open) {
    searchField.hidden = !open;
    searchToggle.setAttribute('aria-expanded', String(open));
    if (!open) search.value = '';
  }
  searchToggle.addEventListener('click', () => {
    const open = searchField.hidden;
    showSearch(open);
    if (open) {
      filter = '*';
      $('owned-filter').value = filter;
      search.focus({ preventScroll: true });
    }
    showFirstPage();
  });
  search.addEventListener('input', showFirstPage);
  search.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    showSearch(false);
    showFirstPage();
    searchToggle.focus({ preventScroll: true });
  });
  $('owned-filter').addEventListener('change', event => { filter = event.target.value; showFirstPage(); });
  $('new-shelf').addEventListener('click', () => {
    $('shelf-name').value = '';
    $('shelf-error').hidden = true;
    $('shelf-editor').showModal();
  });
  $('new-shelf-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const name = $('shelf-name').value.trim();
      if (!name) throw new Error('Raf adını gir.');
      const library = getLibrary();
      if (library.shelves.some(value => sameName(value, name))) throw new Error('Bu isimde bir raf zaten var.');
      commit({ ...library, ...readInventory({ ...library, shelves: [...library.shelves, name] }) });
      filter = ':' + name;
      page = 1;
      $('shelf-editor').close();
      render();
    } catch (error) { showError('shelf-error', error.message); }
  });
  function showError(id, message) {
    $(id).textContent = message;
    $(id).hidden = false;
  }
  const coverInput = $('owned-cover-file');
  const coverPick = $('owned-cover-pick');
  const coverImage = $('owned-cover-image');
  const coverRemove = $('owned-cover-remove');
  const coverStatus = $('owned-cover-status');
  const saveButton = $('owned-form').querySelector('[type="submit"]');
  let coverDraft;
  let editGeneration = 0;
  let pickGeneration = 0;
  let saving = false;
  function showDeviceCover(cover) {
    coverImage.hidden = !cover;
    if (cover) coverImage.src = cover;
    else coverImage.removeAttribute('src');
    coverRemove.hidden = !cover;
  }
  coverPick.addEventListener('click', () => coverInput.click());
  coverInput.addEventListener('change', async () => {
    const file = coverInput.files[0];
    coverInput.value = '';
    if (!file) return;
    const generation = editGeneration;
    const pick = ++pickGeneration;
    saveButton.disabled = true;
    coverStatus.textContent = 'Kapak hazırlanıyor…';
    try {
      const cover = await prepareDeviceCover(file);
      if (generation !== editGeneration || pick !== pickGeneration) return;
      coverDraft = cover;
      showDeviceCover(cover);
      coverStatus.textContent = 'Yeni kapak hazır.';
    } catch (error) {
      if (generation === editGeneration && pick === pickGeneration) {
        coverStatus.textContent = error.message || 'Görsel hazırlanamadı.';
      }
    } finally {
      if (generation === editGeneration && pick === pickGeneration && !saving) saveButton.disabled = false;
    }
  });
  coverRemove.addEventListener('click', () => {
    pickGeneration++;
    coverDraft = null;
    showDeviceCover(null);
    saveButton.disabled = saving;
    coverStatus.textContent = 'Cihazdaki kapak kaldırılacak.';
  });
  $('owned-editor').addEventListener('close', () => {
    if (!$('owned-editor').open) editGeneration++;
  });

  function edit(book = {}, hint) {
    stopScan();
    if ($('finder').open) $('finder').close();
    editing = book;
    const generation = ++editGeneration;
    coverDraft = undefined;
    coverInput.value = '';
    coverStatus.textContent = '';
    saveButton.disabled = false;
    showDeviceCover(null);
    if (book.id) {
      readDeviceCover(getScope(), book.id).then(cover => {
        if (generation !== editGeneration) return;
        if (coverDraft === undefined) showDeviceCover(cover);
      }).catch(() => {});
    }
    for (const key of fields) $('owned-' + key).value = book[key] ?? (key === 'shelf' ? selectedShelf() : '');
    $('owned-editor-title').textContent = book.id ? 'Kitabı düzenle' : 'Kütüphaneme ekle';
    $('owned-delete').hidden = !book.id;
    $('owned-error').hidden = true;
    if (hint) showError('owned-error', hint);
    $('owned-editor').showModal();
  }
  $('owned-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || saveButton.disabled) return;
    const generation = editGeneration;
    const scope = getScope();
    const pendingCover = coverDraft;
    saving = true;
    saveButton.disabled = true;
    coverPick.disabled = true;
    coverRemove.disabled = true;
    try {
      const library = getLibrary();
      const book = ownedBook({ ...editing, ...Object.fromEntries(fields.map(key => [key, $('owned-' + key).value])) });
      if (library.owned.some(row => row.id !== editing.id && ownedIdentity(row) === ownedIdentity(book))) {
        throw new Error('Bu kitap kütüphanende zaten var.');
      }
      if (!editing.id && library.owned.some(row => row.id === book.id)) book.id = crypto.randomUUID();
      const owned = editing.id ? library.owned.map(row => row.id === editing.id ? book : row) : [...library.owned, book];
      const inventory = readInventory({ ...library, owned });
      if (pendingCover !== undefined) {
        const previous = await readDeviceCover(scope, book.id);
        if (generation !== editGeneration || scope !== getScope()) return;
        await writeDeviceCover(scope, book.id, pendingCover);
        try {
          if (generation !== editGeneration || scope !== getScope() || !$('owned-editor').open) {
            await writeDeviceCover(scope, book.id, previous);
            return;
          }
          commit({ ...library, ...inventory });
        } catch (error) {
          await writeDeviceCover(scope, book.id, previous);
          throw error;
        }
        rowCache.delete(book.id);
      } else commit({ ...library, ...inventory });
      const savedShelf = inventory.owned.find(row => row.id === book.id).shelf;
      if (filter !== '*') {
        const nextFilter = savedShelf ? ':' + savedShelf : '';
        if (nextFilter !== filter) page = 1;
        filter = nextFilter;
      }
      $('owned-editor').close();
      render();
      notice('Kitap kütüphanene kaydedildi.');
    } catch (error) {
      if (generation === editGeneration) showError('owned-error', error.message || 'Kapak kaydedilemedi.');
    } finally {
      saving = false;
      coverPick.disabled = false;
      coverRemove.disabled = false;
      if (generation === editGeneration) saveButton.disabled = false;
    }
  });
  $('owned-delete').addEventListener('click', () => {
    if (saving) return;
    if (!confirm('Kitap fiziksel kütüphanenden kaldırılsın mı?')) return;
    try {
      const library = getLibrary();
      commit({ ...library, owned: library.owned.filter(row => row.id !== editing.id) });
      writeDeviceCover(getScope(), editing.id, null).catch(() => {});
      $('owned-editor').close();
      render();
      notice('Kitap kütüphanenden kaldırıldı.');
    } catch (error) { showError('owned-error', error.message); }
  });

  function stopScan() {
    camera?.abort();
    camera = undefined;
    $('scan-video').hidden = true;
    $('scan-isbn').textContent = 'Barkod okut';
    $('scan-status').textContent = '';
  }
  async function lookupScan(isbn, signal) {
    if (signal.aborted || !$('finder').open) return;
    $('scan-video').hidden = true;
    $('scan-status').textContent = 'Barkod okundu. Kitap aranıyor…';
    $('query').value = isbn;
    const library = getLibrary();
    const reading = isReading();
    if (reading) {
      const [existing] = localBookMatches(library.books, isbn, 1);
      if (existing) { onReadingScan(existing); return; }
    }
    const existing = reading ? null : library.owned.find(book => book.isbn === isbn);
    if (existing) {
      $('finder').close();
      stopScan();
      notice(existing.title + ' zaten kütüphanende.');
      return;
    }
    let [book] = localBookMatches(reading ? library.owned : library.books, isbn, 1);
    try { if (!book) [book] = await searchBookCatalogs(isbn, signal); }
    catch {
      if (signal.aborted) return;
    }
    if (signal.aborted || !$('finder').open) return;
    if (reading) {
      onReadingScan({ ...book, id: undefined, isbn, status: 'finished' });
      if (!book) notice('Bu ISBN için künye bulunamadı. Kitap bilgilerini girebilirsin.');
      return;
    }
    if (!book) { edit({ isbn }, 'Katalogda bu ISBN bulunamadı. Kitap bilgilerini girebilirsin.'); return; }
    try {
      const { added } = saveRows([{ ...book, isbn, shelf: selectedShelf() }]);
      $('finder').close();
      stopScan();
      notice(book.title + (added ? ' kütüphanene eklendi.' : ' zaten kütüphanende.'));
    } catch (error) { edit({ ...book, isbn }, error.message); }
  }
  $('scan-isbn').addEventListener('click', async () => {
    if (camera) { stopScan(); return; }
    const { signal } = camera = new AbortController();
    $('scan-isbn').textContent = 'Taramayı durdur';
    $('scan-video').hidden = false;
    $('scan-status').textContent = 'Kitabın arkasındaki ISBN barkodunu kameraya göster.';
    try {
      const { startIsbnScanner } = await import('./scanner.js');
      if (!signal.aborted) await startIsbnScanner($('scan-video'), isbn => lookupScan(isbn, signal), signal);
    } catch (error) {
      if (signal.aborted) return;
      stopScan();
      $('scan-status').textContent = error.message || 'Kamera açılamadı. ISBN ile arayabilir veya kitabı elle ekleyebilirsin.';
    }
  });
  $('finder').addEventListener('close', stopScan);
  function reset() {
    stopScan();
    filter = '*';
    page = 1;
    indexedBooks = undefined;
    sortedBooks = [];
    rowCache.clear();
    $('owned-books').replaceChildren();
    for (const pager of pagers) { pager.replaceChildren(); pager.hidden = true; }
    showSearch(false);
    resetCsv();
  }
  function manual(query) {
    let isbn;
    try { isbn = canonicalIsbn(query); } catch {}
    edit(isbn ? { isbn } : { title: query });
  }
  return { render, edit, stopScan, reset, manual };
}
