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
