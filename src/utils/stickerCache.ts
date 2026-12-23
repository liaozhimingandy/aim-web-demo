/**
 * 表情素材的本地持久缓存（IndexedDB）。
 *
 * 为什么需要：服务端下发的表情只带稳定 assetID，展示时需要换成一个短时效签名 URL。
 * 如果每次都走网络，断网/签名过期时气泡里就只剩占位。这里把「assetID -> blob」
 * 落到 IndexedDB，离线直接用，联网时按需刷新，行为与 Android/iOS 的本地缓存一致。
 */

const DB_NAME = 'aim-sticker-cache';
const DB_VERSION = 1;
const STORE = 'assets';
/** 与 Android 一致：整体上限 256 MiB，超出按最久未用淘汰。 */
const LIMIT_BYTES = 256 * 1024 * 1024;

interface CacheRecord {
  key: string;
  blob: Blob;
  size: number;
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDB(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('updatedAt', 'updatedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return openDB().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        try {
          const transaction = db.transaction(STORE, mode);
          const request = run(transaction.objectStore(STORE));
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

export async function readStickerBlob(key: string): Promise<Blob | null> {
  if (!key) return null;
  const record = await tx<CacheRecord>('readonly', (store) => store.get(key) as IDBRequest<CacheRecord>);
  return record?.blob ?? null;
}

export async function writeStickerBlob(key: string, blob: Blob): Promise<void> {
  if (!key || !blob || blob.size === 0) return;
  await tx('readwrite', (store) =>
    store.put({ key, blob, size: blob.size, updatedAt: Date.now() } satisfies CacheRecord),
  );
  void evictIfNeeded();
}

/** 粗略统计缓存占用，供设置页展示。 */
export async function stickerCacheUsage(): Promise<number> {
  const db = await openDB();
  if (!db) return 0;
  return new Promise<number>((resolve) => {
    try {
      const transaction = db.transaction(STORE, 'readonly');
      const request = transaction.objectStore(STORE).getAll() as IDBRequest<CacheRecord[]>;
      request.onsuccess = () => resolve((request.result ?? []).reduce((sum, r) => sum + (r.size || 0), 0));
      request.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

async function evictIfNeeded(): Promise<void> {
  const db = await openDB();
  if (!db) return;
  const records = await new Promise<CacheRecord[]>((resolve) => {
    try {
      const transaction = db.transaction(STORE, 'readonly');
      const request = transaction.objectStore(STORE).getAll() as IDBRequest<CacheRecord[]>;
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  let total = records.reduce((sum, r) => sum + (r.size || 0), 0);
  if (total <= LIMIT_BYTES) return;
  records.sort((a, b) => a.updatedAt - b.updatedAt);
  for (const record of records) {
    if (total <= LIMIT_BYTES) break;
    await tx('readwrite', (store) => store.delete(record.key));
    total -= record.size || 0;
  }
}

export async function clearStickerCache(): Promise<void> {
  await tx('readwrite', (store) => store.clear());
}

export const STICKER_CACHE_LIMIT_BYTES = LIMIT_BYTES;