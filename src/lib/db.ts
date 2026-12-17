import type { RecordingMeta, Script } from '../types';

/**
 * Capa de persistencia sobre IndexedDB.
 * Stores: scripts (guiones), recordings (metadatos), blobs (archivos de video).
 */
const DB_NAME = 'heco-teleprompter';
const DB_VERSION = 1;

export const STORES = {
  scripts: 'scripts',
  recordings: 'recordings',
  blobs: 'blobs',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('Este navegador no permite almacenamiento local (IndexedDB).'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORES.scripts)) db.createObjectStore(STORES.scripts, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORES.recordings)) db.createObjectStore(STORES.recordings, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORES.blobs)) db.createObjectStore(STORES.blobs, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(new Error('No se pudo abrir el almacenamiento local. Revisa los permisos del navegador.'));
      };
    });
  }
  return dbPromise;
}

function toPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Error de almacenamiento'));
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return toPromise(fn(db.transaction(store, mode).objectStore(store)));
}

export function getAllScripts(): Promise<Script[]> {
  return run<Script[]>(STORES.scripts, 'readonly', (s) => s.getAll());
}

export async function putScript(script: Script): Promise<void> {
  await run(STORES.scripts, 'readwrite', (s) => s.put(script));
}

export async function deleteScript(id: string): Promise<void> {
  await run(STORES.scripts, 'readwrite', (s) => s.delete(id));
}

export function getAllRecordingMeta(): Promise<RecordingMeta[]> {
  return run<RecordingMeta[]>(STORES.recordings, 'readonly', (s) => s.getAll());
}

export async function getRecordingBlob(id: string): Promise<Blob | undefined> {
  const row = await run<{ id: string; blob: Blob } | undefined>(STORES.blobs, 'readonly', (s) => s.get(id));
  return row?.blob;
}

/** Guarda metadatos y video en una sola transacción: no quedan grabaciones a medias. */
export async function saveRecording(meta: RecordingMeta, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORES.recordings, STORES.blobs], 'readwrite');
    tx.objectStore(STORES.recordings).put(meta);
    tx.objectStore(STORES.blobs).put({ id: meta.id, blob });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar la grabación.'));
    tx.onabort = () =>
      reject(
        tx.error?.name === 'QuotaExceededError'
          ? new Error('No hay espacio suficiente en el dispositivo para guardar la grabación.')
          : new Error('No se pudo guardar la grabación.'),
      );
  });
}

export async function deleteRecording(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORES.recordings, STORES.blobs], 'readwrite');
    tx.objectStore(STORES.recordings).delete(id);
    tx.objectStore(STORES.blobs).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteAllRecordings(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORES.recordings, STORES.blobs], 'readwrite');
    tx.objectStore(STORES.recordings).clear();
    tx.objectStore(STORES.blobs).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Pide al navegador que no elimine los datos locales bajo presión de espacio. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export async function getStorageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (!e) return null;
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}
