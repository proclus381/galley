// What is kept in the browser: the batch, the texts it is made from (so that another style needs no second download), books that
// have not gone into a folder, and a few settings.
const NAME = 'galley';
let db = null;

const open = () =>
  (db ??= new Promise((ok, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      for (const s of ['jobs', 'texts', 'books', 'own']) r.result.createObjectStore(s);
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close();
      ok(r.result);
    };
    r.onerror = () => ((db = null), no(r.error));
  }));

/** One transaction: act(its store) → what the request it returns gives. */
async function on(name, mode, act) {
  const t = (await open()).transaction(name, mode);
  return new Promise((ok, no) => {
    const r = act(t.objectStore(name));
    t.oncomplete = () => ok(r ? r.result : undefined);
    t.onerror = t.onabort = () => no(t.error || new DOMException('storage', 'UnknownError'));
  });
}

export const get = (name, key) => on(name, 'readonly', (s) => s.get(key));
export const all = (name) => on(name, 'readonly', (s) => s.getAll());
export const put = (name, value, key) => on(name, 'readwrite', (s) => s.put(value, key));
export const putAll = (name, pairs) => on(name, 'readwrite', (s) => void pairs.forEach(([k, v]) => s.put(v, k)));
export const drop = (name, keys) => on(name, 'readwrite', (s) => void [].concat(keys).forEach((k) => s.delete(k)));
export const empty = (name) => on(name, 'readwrite', (s) => s.clear());
