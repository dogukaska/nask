import { canonicalIsbn, safeCover } from './inventory-model.js?v=20261217';

const columns = [
  ['title', 'Kitap adı', ['başlık', 'kitap', 'ad'], 250],
  ['author', 'Yazar', [], 200],
  ['publisher', 'Yayınevi', ['yayıncı'], 160],
  ['isbn', 'ISBN', ['isbn-13', 'isbn-10'], 25],
  ['pages', 'Sayfa sayısı', ['sayfa'], 8],
  ['cover', 'Kapak adresi', ['kapak', 'kapak url'], 2048],
  ['shelf', 'Raf', ['raf adı'], 80],
];

const maxBooks = 10000;
const maxBytes = 8 * 1024 * 1024;
const labelKey = value => value.trim().toLocaleLowerCase('tr').normalize('NFD')
  .replace(/\p{Mark}/gu, '').replaceAll('ı', 'i');
const inputColumns = [...columns, ['previousCover', 'Önceki kapak adresi', [], 2048]];
const headerKeys = new Map(inputColumns.flatMap(([key, name, aliases]) =>
  [key, name, ...aliases].map(alias => [labelKey(alias), key])));

// The guard is reversible even for titles that originally started with an apostrophe.
const needsGuard = value => /^[\s\uFEFF]*[=+@-]|^['\t\r\n]/u.test(value);
function escapeCell(value) {
  const raw = String(value ?? '');
  const safe = needsGuard(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function writeOwnedCsv(books) {
  const lines = [columns.map(([, name]) => escapeCell(name)).join(';')];
  for (const book of books) lines.push(columns.map(([key]) => escapeCell(book[key])).join(';'));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function readCsvRecords(source) {
  source = source.replace(/^\uFEFF/, '');
  const records = [];
  let cells = [], value = '', quoted = false, closed = false, line = 1, start = 1, delimiter;
  const endCell = () => { cells.push(value); value = ''; closed = false; };
  for (let i = 0; i <= source.length; i++) {
    const c = source[i];
    const newline = c === '\r' || c === '\n';
    const crlf = c === '\r' && source[i + 1] === '\n';
    if (quoted) {
      if (c === undefined) throw new Error(start + '. satırdaki tırnak kapanmamış.');
      if (c === '"') {
        if (source[i + 1] === '"') { value += '"'; i++; }
        else { quoted = false; closed = true; }
      } else {
        value += c;
        if (crlf) { value += '\n'; i++; }
        if (newline) line++;
      }
      continue;
    }
    if (newline || c === undefined) {
      endCell();
      if (cells.some(cell => cell.trim())) records.push({ line: start, cells });
      if (records.length > maxBooks + 1) throw new Error('Tek dosyada en fazla 10.000 kitap yükleyebilirsin.');
      cells = [];
      if (crlf) i++;
      start = ++line;
    } else if (c === delimiter || (!delimiter && !records.length && (c === ',' || c === ';'))) {
      delimiter ??= c;
      endCell();
      if (cells.length >= 256) throw new Error('CSV dosyasında çok fazla sütun var.');
    } else if (c === '"' && !value && !closed) {
      quoted = true;
    } else {
      if (closed || c === '"') throw new Error(line + '. satırda tırnak kullanımı geçersiz.');
      value += c;
    }
  }
  return records;
}

function readBook(cells, keys) {
  const book = Object.fromEntries(columns.map(([key]) => [key, '']));
  if (keys.length !== cells.length) throw new Error('Sütun sayısı başlıklarla uyuşmuyor.');
  keys.forEach((key, i) => {
    if (!key) return;
    const value = cells[i];
    book[key] = (value.startsWith("'") && needsGuard(value.slice(1)) ? value.slice(1) : value).trim();
  });
  if (!book.title) throw new Error('Kitap adı eksik.');
  for (const [key, name, , limit] of inputColumns) {
    if (book[key]?.length > limit) throw new Error(name + ' en fazla ' + limit + ' karakter olabilir.');
  }
  book.isbn = canonicalIsbn(book.isbn);
  if (book.pages && (!/^\d+$/.test(book.pages) || Number(book.pages) < 1 || Number(book.pages) > 100000)) {
    throw new Error('Sayfa sayısı 1 ile 100.000 arasında olmalı.');
  }
  if (book.cover && !safeCover(book.cover)) throw new Error('Desteklenen bir kapak adresi gir.');
  if (book.previousCover) {
    book.previousCover = safeCover(book.previousCover);
    if (!book.previousCover || !book.cover) throw new Error('Kapak değişimi için önceki ve yeni kapak adresini gir.');
  } else {
    delete book.previousCover;
  }
  book.pages = book.pages ? Number(book.pages) : null;
  return book;
}
export function readOwnedCsv(source) {
  const [header, ...records] = readCsvRecords(source);
  const keys = (header?.cells || []).map(cell => headerKeys.get(labelKey(cell)));
  if (!keys.includes('title')) throw new Error('Dosyada “Kitap adı” başlığı olan bir sütun bulunmalı.');
  const known = keys.filter(Boolean);
  if (known.length !== new Set(known).size) throw new Error('Aynı sütun başlığı birden fazla kullanılmış.');
  const rows = [], errors = [];
  for (const { line, cells } of records) {
    try { rows.push(readBook(cells, keys)); }
    catch (error) { errors.push(line + '. satır: ' + error.message); }
  }
  return { rows, errors };
}

function download(books, filename) {
  const blob = new Blob([writeOwnedCsv(books)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function bindOwnedCsv(container, { getBooks, importRows, notify }) {
  container.innerHTML = `
    <div class="actions">
      <button type="button" class="quiet" data-load>CSV yükle</button>
      <button type="button" class="quiet" data-save>CSV indir</button>
      <button type="button" class="quiet" data-template>Boş şablon indir</button>
      <input type="file" accept=".csv,text/csv" hidden>
    </div>
    <dialog class="compact-dialog" aria-labelledby="owned-csv-title">
      <div class="dialog-heading"><h2 id="owned-csv-title" tabindex="-1" autofocus>CSV içe aktar</h2>
        <button type="button" class="quiet icon-action dialog-close" data-cancel aria-label="Kapat">×</button></div>
      <div class="dialog-body">
        <p data-summary></p>
        <ul data-sample></ul>
        <p data-errors></p>
        <ul data-messages></ul>
      </div>
      <div class="actions dialog-actions"><button type="button" class="quiet" data-cancel>Vazgeç</button>
        <button type="button" class="primary" data-confirm>Kitapları ekle</button></div>
    </dialog>`;
  const find = selector => container.querySelector(selector);
  const dialog = find('dialog'), fileInput = find('input'), confirm = find('[data-confirm]');
  let pending = [], sequence = 0;
  function reset() {
    sequence++;
    pending = [];
    fileInput.value = '';
    if (dialog.open) dialog.close();
  }
  function fillList(selector, items) {
    find(selector).replaceChildren(...items.map(item => {
      const li = document.createElement('li');
      li.textContent = item;
      return li;
    }));
  }
  find('[data-load]').onclick = () => fileInput.click();
  find('[data-save]').onclick = () => download(getBooks(), 'kutuphanem.csv');
  find('[data-template]').onclick = () => download([], 'kutuphanem-sablon.csv');
  container.querySelectorAll('[data-cancel]').forEach(button => { button.onclick = reset; });
  fileInput.onchange = async () => {
    const file = fileInput.files[0], current = ++sequence;
    fileInput.value = '';
    if (!file) return;
    try {
      if (file.size > maxBytes) throw new Error('8 MB veya daha küçük bir CSV dosyası seç.');
      const contents = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (current !== sequence) return;
      const { rows, errors } = readOwnedCsv(contents);
      pending = rows;
      find('[data-summary]').textContent = rows.length + ' kitap kaydı okundu. Kayıtlı kitapların eksik kapakları tamamlanır.';
      fillList('[data-sample]', rows.slice(0, 3).map(row => [row.title, row.author, row.shelf].filter(Boolean).join(' · ')));
      find('[data-errors]').textContent = errors.length ? errors.length + ' hatalı satır atlanacak.' : '';
      fillList('[data-messages]', errors.slice(0, 5));
      confirm.disabled = !rows.length;
      dialog.showModal();
    } catch (error) {
      if (current === sequence) notify(error instanceof TypeError ? 'Dosyayı UTF-8 CSV biçiminde kaydedip tekrar seç.' : error.message);
    }
  };
  confirm.onclick = async () => {
    if (confirm.disabled || !pending.length) return;
    const current = sequence;
    confirm.disabled = true;
    try {
      const result = await importRows(pending);
      if (current !== sequence) return;
      reset();
      notify(result.added + ' kitap eklendi, ' + (result.updated || 0) + ' eksik kapak tamamlandı, ' + result.skipped + ' tekrar atlandı.');
    } catch (error) {
      if (current === sequence) { confirm.disabled = false; notify(error.message); }
    }
  };
  return reset;
}
