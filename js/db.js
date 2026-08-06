/**
 * IndexedDB persistence for saved cutting layouts.
 */

const DB_NAME = "sheetcut-db";
const DB_VERSION = 1;
const STORE = "layouts";

/**
 * @returns {Promise<IDBDatabase>}
 */
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("name", "name", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
        store.createIndex("tags", "tags", { unique: false, multiEntry: true });
      }
    };
  });
}

/**
 * @template T
 * @param {IDBRequest<T>} req
 * @returns {Promise<T>}
 */
function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * @param {IDBTransaction} tx
 * @returns {Promise<void>}
 */
function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
  });
}

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   notes: string,
 *   tags: string[],
 *   unit: string,
 *   sheetW: number,
 *   sheetH: number,
 *   kerf: number,
 *   thickness: number,
 *   allowRotate: boolean,
 *   parts: Array<{id: string, name: string, w: number, h: number, qty: number, color: string}>,
 *   result: object | null,
 *   createdAt: string,
 *   updatedAt: string
 * }} SavedLayout
 */

/**
 * @param {Omit<SavedLayout, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }} layout
 * @returns {Promise<SavedLayout>}
 */
export async function saveLayout(layout) {
  const db = await openDb();
  const now = new Date().toISOString();
  /** @type {SavedLayout} */
  const record = {
    id: layout.id || crypto.randomUUID(),
    name: layout.name.trim(),
    notes: layout.notes || "",
    tags: (layout.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    unit: layout.unit,
    sheetW: layout.sheetW,
    sheetH: layout.sheetH,
    kerf: layout.kerf,
    thickness: layout.thickness,
    allowRotate: layout.allowRotate,
    parts: layout.parts,
    result: layout.result,
    createdAt: layout.createdAt || now,
    updatedAt: now,
  };

  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(record);
  await txDone(tx);
  db.close();
  return record;
}

/**
 * @returns {Promise<SavedLayout[]>}
 */
export async function listLayouts() {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const all = await reqToPromise(tx.objectStore(STORE).getAll());
  db.close();
  return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

/**
 * @param {string} id
 * @returns {Promise<SavedLayout | undefined>}
 */
export async function getLayout(id) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const item = await reqToPromise(tx.objectStore(STORE).get(id));
  db.close();
  return item;
}

/**
 * @param {string} id
 */
export async function deleteLayout(id) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  await reqToPromise(tx.objectStore(STORE).delete(id));
  db.close();
}

/**
 * Simple client-side search across name, notes, tags, and part names.
 * @param {string} query
 * @returns {Promise<SavedLayout[]>}
 */
export async function searchLayouts(query) {
  const all = await listLayouts();
  const q = query.trim().toLowerCase();
  if (!q) return all;
  return all.filter((layout) => {
    const hay = [
      layout.name,
      layout.notes,
      ...(layout.tags || []),
      ...layout.parts.map((p) => `${p.name} ${p.w}x${p.h}`),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}
