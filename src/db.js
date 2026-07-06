// ─────────────────────────────────────────────────────────────────────────
// db.js — IndexedDB 相册存储
// 对象库: images { id, name, size, format, addedAt, thumbUrl, fullBlob, report }
// 样本图不入库（内存生成）；相册图存原图 Blob + 缩略图 + 分析报告。
// ─────────────────────────────────────────────────────────────────────────

const DB_NAME = 'iqav-db';
const DB_VER = 1;
const STORE = 'images';

let _db = null;

export function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        s.createIndex('addedAt', 'addedAt');
      }
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error);
  });
}

function tx(mode) {
  return openDB().then((db) => db.transaction(STORE, mode).objectStore(STORE));
}

export async function addImage(record) {
  const store = await tx('readwrite');
  return new Promise((resolve, reject) => {
    const r = store.add(record);
    r.onsuccess = () => resolve(r.result); // new id
    r.onerror = () => reject(r.error);
  });
}

export async function getAllImages() {
  const store = await tx('readonly');
  return new Promise((resolve, reject) => {
    const r = store.getAll();
    r.onsuccess = () => resolve(r.result.sort((a, b) => b.addedAt - a.addedAt));
    r.onerror = () => reject(r.error);
  });
}

export async function getImage(id) {
  const store = await tx('readonly');
  return new Promise((resolve, reject) => {
    const r = store.get(id);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function updateImage(id, patch) {
  const store = await tx('readwrite');
  return new Promise((resolve, reject) => {
    const g = store.get(id);
    g.onsuccess = () => {
      const rec = Object.assign({}, g.result, patch);
      const p = store.put(rec);
      p.onsuccess = () => resolve(rec);
      p.onerror = () => reject(p.error);
    };
    g.onerror = () => reject(g.error);
  });
}

export async function deleteImage(id) {
  const store = await tx('readwrite');
  return new Promise((resolve, reject) => {
    const r = store.delete(id);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export async function clearAll() {
  const store = await tx('readwrite');
  return new Promise((resolve, reject) => {
    const r = store.clear();
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

export async function count() {
  const store = await tx('readonly');
  return new Promise((resolve, reject) => {
    const r = store.count();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
