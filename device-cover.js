const storeName = 'covers';
let opening;

function database() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('nask-device-covers', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      opening = undefined;
      throw error;
    });
  }
  return opening;
}

async function access(key, cover) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, cover === undefined ? 'readonly' : 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = cover === undefined ? store.get(key) : cover ? store.put(cover, key) : store.delete(key);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Kapak kaydı tamamlanamadı.'));
  });
}

export function readDeviceCover(scope, bookId) {
  return access([scope, bookId]);
}

export function writeDeviceCover(scope, bookId, cover) {
  return access([scope, bookId], cover ?? null);
}

export async function legacyDeviceCovers(scope) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.openCursor(IDBKeyRange.bound([scope], [scope, []]));
    const covers = new Map();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      covers.set(cursor.key[1], cursor.value);
      cursor.continue();
    };
    tx.oncomplete = () => resolve(covers);
    tx.onabort = () => reject(tx.error);
  });
}

export async function prepareDeviceCover(file) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('20 MB veya daha küçük bir görsel seç.');
  if (file.type && !/^image\/(?:jpeg|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.type)) {
    throw new Error('JPG, PNG, WebP veya desteklenen başka bir fotoğraf seç.');
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw new Error('Görsel açılamadı. JPG, PNG veya WebP deneyebilirsin.'); }
    if (image.naturalWidth < 16 || image.naturalHeight < 20) throw new Error('Görsel kapak için çok küçük.');

    const scale = Math.min(1, 900 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .84);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function bindDeviceCoverEditor(form, template, getScope, getCatalogCover) {
  const dialog = form.closest('dialog');
  const container = form.querySelector('[data-cover-editor]');
  container.append(template.content.cloneNode(true));
  const field = name => container.querySelector('[data-cover-' + name + ']');
  const preview = field('preview');
  const input = field('file');
  const choose = field('choose');
  const remove = field('remove');
  const hint = field('hint');
  const status = field('status');
  const submit = form.querySelector('[type="submit"]');
  let active;

  function show(session, local) {
    const src = local || session.catalog;
    preview.replaceChildren();
    remove.hidden = !local;
    choose.hidden = Boolean(src);
    hint.hidden = !local && Boolean(src);
    if (!src) return;
    const image = new Image();
    image.alt = 'Kitap kapağı';
    image.referrerPolicy = 'no-referrer';
    preview.append(image);
    image.addEventListener('error', () => {
      if (active !== session || image.parentNode !== preview) return;
      image.remove();
      choose.hidden = false;
      hint.hidden = false;
    }, { once: true });
    image.src = src;
  }

  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    const session = active;
    if (!file || !session || session.saving) return;
    const request = {};
    session.request = request;
    submit.disabled = true;
    status.textContent = 'Kapak hazırlanıyor…';
    try {
      const cover = await prepareDeviceCover(file);
      if (active !== session || session.request !== request) return;
      session.draft = cover;
      show(session, cover);
      status.textContent = 'Yeni kapak hazır.';
    } catch (error) {
      if (active === session && session.request === request) status.textContent = error.message;
    } finally {
      if (active === session && session.request === request) submit.disabled = false;
    }
  });
  remove.addEventListener('click', () => {
    if (!active || active.saving) return;
    active.draft = null;
    show(active);
    status.textContent = 'Özel kapak kaldırılacak.';
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      active = undefined;
      preview.replaceChildren();
    }
  });

  function open(book) {
    const session = { scope: getScope(), catalog: getCatalogCover(book.cover) };
    active = session;
    input.value = '';
    status.textContent = '';
    submit.disabled = choose.disabled = remove.disabled = false;
    show(session);
    if (Object.hasOwn(book, "customCover")) show(session, book.customCover);
    else if (book.id) readDeviceCover(session.scope, book.id).then(cover => {
      if (active === session && session.draft === undefined && cover) show(session, cover);
    }).catch(() => {});
  }

  async function save(bookId, commit) {
    const session = active;
    if (!session || submit.disabled) return false;
    if (session.draft === undefined) {
      session.saving = true;
      submit.disabled = true;
      try { await commit(); return true; }
      finally { session.saving = false; if (active === session) submit.disabled = false; }
    }
    session.saving = true;
    submit.disabled = choose.disabled = remove.disabled = true;
    const isCurrent = () => active === session && dialog.open && session.scope === getScope();
    try {
      if (!isCurrent()) return false;
      await commit(session.draft ?? '');
      return true;
    } finally {
      session.saving = false;
      if (active === session) submit.disabled = choose.disabled = remove.disabled = false;
    }
  }
  return { open, save, busy: () => submit.disabled };
}
