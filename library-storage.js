// IndexedDB is the authoritative store; legacy localStorage is read only on migration.
let opening;
function database() {
  return opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('nask-library-storage', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('libraries');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { opening = undefined; throw error; });
}
async function transaction(key, expected, next, legacy, backup) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('libraries', 'readwrite');
    const store = tx.objectStore('libraries');
    const request = store.get(key);
    let result;
    request.onsuccess = () => {
      const current = request.result ?? null;
      if (legacy && current === null) {
        result = legacy;
        store.put(legacy, key);
      } else if (next !== undefined) {
        if (current !== expected) { result = false; return; }
        if (next !== current) {
          if(backup && current!==null){
            const backupKey=key+backup.suffix;
            const earlier=store.get(backupKey);
            earlier.onsuccess=()=>{
              let keep=false;
              if(!backup.force&&earlier.result)try{keep=JSON.parse(earlier.result).date===backup.date;}catch{}
              if(!keep)store.put(JSON.stringify({date:backup.date,raw:current}),backupKey);
            };
          }
          store.put(next, key);
        }
        result = true;
      } else result = current;
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error('Kitaplık kaydı tamamlanamadı.'));
  });
}
export async function readStoredLibrary(key) {
  const current = await transaction(key);
  if (current !== null) return current;
  let legacy;
  try { legacy = localStorage.getItem(key); } catch {}
  if (!legacy) return null;
  // Keep the old copy as a recovery source; never overwrite it.
  return transaction(key, undefined, undefined, legacy);
}
export const storeLibrary = (key, expected, next, backup) => transaction(key, expected, next, undefined, backup);
