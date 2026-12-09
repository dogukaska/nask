import { canonicalIsbn, importOwned, ownedBook, ownedIdentity, readInventory } from './inventory-model.js?v=3';
import { searchBooks } from './catalog.js?v=2';
import { bindOwnedCsv } from './owned-csv.js?v=3';

const $ = id => document.getElementById(id);
const fields = ['title', 'author', 'publisher', 'isbn', 'pages', 'shelf'];
const byName = (a, b) => a.localeCompare(b, 'tr');
const searchKey = value => value.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '')
  .replaceAll('ı', 'i').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sameName = (a, b) => a.trim().toLocaleLowerCase('tr') === b.trim().toLocaleLowerCase('tr');

export function setupInventory({ getLibrary, commit, listRow, notice }) {
  let editing;
  let filter = '*';
  let camera;
  const selectedShelf = () => filter.startsWith(':') ? filter.slice(1) : '';

  function render() {
    const { shelves } = getLibrary();
    const names = [...shelves].sort(byName);
    if (filter.startsWith(':') && !names.includes(selectedShelf())) filter = '*';
    const selector = $('owned-filter');
    selector.replaceChildren(new Option('Tüm raflar', '*'), new Option('Henüz rafa konmamış', ''),
      ...names.map(name => new Option(name, ':' + name)));
    selector.value = filter;
    $('shelf-names').replaceChildren(...names.map(name => new Option(name, name)));
    renderBooks();
  }
  function renderBooks() {
    const { owned } = getLibrary();
    const query = searchKey($('owned-search').value);
    const terms = query ? query.split(' ') : [];
    const shown = owned.filter(book => {
      if (filter !== '*' && book.shelf !== selectedShelf()) return false;
      if (!terms.length) return true;
      const text = searchKey(book.title + ' ' + book.author);
      return terms.every(term => text.includes(term));
    });
    $('owned-count').textContent = shown.length ? shown.length.toLocaleString('tr') + ' kitap'
      : query ? 'Eşleşen kitap bulunamadı.'
      : filter === '*' ? 'Sahip olduğun ilk kitabı + ile ekleyebilirsin.' : 'Bu rafta henüz kitap yok.';
    $('owned-books').replaceChildren(...[...shown].sort((a, b) => byName(a.title, b.title)).map(book =>
      listRow(book, [book.author, book.shelf].filter(Boolean).join(' · '), 'Kitabı düzenle', () => edit(book), '#i-pencil')));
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
    renderBooks();
  });
  search.addEventListener('input', renderBooks);
  search.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    showSearch(false);
    renderBooks();
    searchToggle.focus({ preventScroll: true });
  });
  $('owned-filter').addEventListener('change', event => { filter = event.target.value; renderBooks(); });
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
      $('shelf-editor').close();
      render();
    } catch (error) { showError('shelf-error', error.message); }
  });
  function showError(id, message) {
    $(id).textContent = message;
    $(id).hidden = false;
  }
  function edit(book = {}, hint) {
    stopScan();
    if ($('finder').open) $('finder').close();
    editing = book;
    for (const key of fields) $('owned-' + key).value = book[key] ?? (key === 'shelf' ? selectedShelf() : '');
    $('owned-editor-title').textContent = book.id ? 'Kitabı düzenle' : 'Kütüphaneme ekle';
    $('owned-delete').hidden = !book.id;
    $('owned-error').hidden = true;
    if (hint) showError('owned-error', hint);
    $('owned-editor').showModal();
  }
  $('owned-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const library = getLibrary();
      const book = ownedBook({ ...editing, ...Object.fromEntries(fields.map(key => [key, $('owned-' + key).value])) });
      if (library.owned.some(row => row.id !== editing.id && ownedIdentity(row) === ownedIdentity(book))) {
        throw new Error('Bu kitap kütüphanende zaten var.');
      }
      if (!editing.id && library.owned.some(row => row.id === book.id)) book.id = crypto.randomUUID();
      const owned = editing.id ? library.owned.map(row => row.id === editing.id ? book : row) : [...library.owned, book];
      const inventory = readInventory({ ...library, owned });
      commit({ ...library, ...inventory });
      const savedShelf = inventory.owned.find(row => row.id === book.id).shelf;
      if (filter !== '*') filter = savedShelf ? ':' + savedShelf : '';
      $('owned-editor').close();
      render();
      notice('Kitap kütüphanene kaydedildi.');
    } catch (error) { showError('owned-error', error.message); }
  });
  $('owned-delete').addEventListener('click', () => {
    if (!confirm('Kitap fiziksel kütüphanenden kaldırılsın mı?')) return;
    try {
      const library = getLibrary();
      commit({ ...library, owned: library.owned.filter(row => row.id !== editing.id) });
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
    const existing = getLibrary().owned.find(book => book.isbn === isbn);
    if (existing) {
      $('finder').close();
      stopScan();
      notice(existing.title + ' zaten kütüphanende.');
      return;
    }
    let book;
    try { [book] = await searchBooks(isbn, signal); }
    catch {
      if (!signal.aborted) edit({ isbn }, 'Kataloğa ulaşılamadı. ISBN alana yazıldı, kitap bilgilerini girebilirsin.');
      return;
    }
    if (signal.aborted || !$('finder').open) return;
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
  function reset() { stopScan(); filter = '*'; showSearch(false); resetCsv(); }
  function manual(query) {
    let isbn;
    try { isbn = canonicalIsbn(query); } catch {}
    edit(isbn ? { isbn } : { title: query });
  }
  return { render, edit, stopScan, reset, manual };
}
