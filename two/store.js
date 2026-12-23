// THROWAWAY TEST CODE for R01. Browser storage (IndexedDB). One save is one transaction.
import { empty, metaOf } from './core.js';
const STORES = ['recs', 'held', 'dels', 'decided', 'log', 'review', 'blobs', 'meta'];
const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = tx.onerror = () => no(tx.error ?? new Error('save failed')); });
const get = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function openDB(version, name = 'fhq-test') {
  const rq = indexedDB.open(name, version);
  rq.onupgradeneeded = e => {
    const db = rq.result; if (e.oldVersion < 1) for (const s of STORES) db.createObjectStore(s);
    if (e.oldVersion >= 1 && version >= 2) {                      // release 2 rewrites every record, to give an interrupted update something to interrupt
      let n = 0; const c = rq.transaction.objectStore('recs').openCursor(); c.onsuccess = () => { const k = c.result; if (!k) return; k.update({ ...k.value, upgraded: 2 }); globalThis.onUpgradeStep?.(++n); k.continue(); };
    }
  };
  const db = await get(rq); db.onversionchange = () => db.close(); return db;
}
export async function save(db, ops, meta) {
  const tx = db.transaction(STORES, 'readwrite', { durability: 'strict' });
  for (const [st, k, v] of ops) v === undefined ? tx.objectStore(st).delete(k) : tx.objectStore(st).put(v, k);
  tx.objectStore('meta').put(meta, 'meta'); await done(tx);
}
/** Swaps in a restored state completely or not at all. */
export async function replaceAll(db, s, blobs = null) {
  const tx = db.transaction(STORES, 'readwrite', { durability: 'strict' });
  for (const st of STORES) tx.objectStore(st).clear();
  for (const st of ['recs', 'held', 'dels', 'decided', 'log', 'review']) for (const [k, v] of s[st]) tx.objectStore(st).put(v, k);
  for (const [k, v] of blobs ?? []) tx.objectStore('blobs').put(v, k);
  tx.objectStore('meta').put(metaOf(s), 'meta'); await done(tx);
}
export async function load(db) {
  const tx = db.transaction(STORES), meta = await get(tx.objectStore('meta').get('meta')); if (!meta) return null;
  const s = { ...empty(), ...meta, files: new Set(meta.files) }; delete s.k;
  for (const st of ['recs', 'held', 'dels', 'decided', 'log', 'review']) { const o = tx.objectStore(st), [ks, vs] = await Promise.all([get(o.getAllKeys()), get(o.getAll())]); s[st] = new Map(ks.map((k, i) => [k, vs[i]])); }
  return s;
}
export const blob = (db, id) => get(db.transaction('blobs').objectStore('blobs').get(id));
export const blobKeys = db => get(db.transaction('blobs').objectStore('blobs').getAllKeys());
