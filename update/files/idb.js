'use strict';

/* Общее хранилище больших файлов (обои, свой трек) в IndexedDB */
const IDB = (() => {
  let p = null;
  function open() {
    if (!p) {
      p = new Promise((res, rej) => {
        const r = indexedDB.open('omnisearch', 2);
        r.onupgradeneeded = () => {
          const d = r.result;
          for (const s of ['wp', 'music']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return p;
  }
  async function put(store, key, val) {
    const d = await open();
    return new Promise((res, rej) => {
      const tx = d.transaction(store, 'readwrite');
      tx.objectStore(store).put(val, key);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }
  async function get(store, key) {
    const d = await open();
    return new Promise((res, rej) => {
      const q = d.transaction(store).objectStore(store).get(key);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => rej(q.error);
    });
  }
  return { put, get };
})();
