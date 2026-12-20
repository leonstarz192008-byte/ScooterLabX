export interface StoredLocalTrack {
  id: string;
  title: string;
  artist: string;
  fileName: string;
  mimeType: string;
  bytes: ArrayBuffer;
  durationSec: number;
  addedAt: number;
}

export interface LocalTrackMeta {
  id: string;
  title: string;
  artist: string;
  fileName: string;
  mimeType: string;
  durationSec: number;
  addedAt: number;
}

const DB_NAME = 'scooterlab_music_v1';
const STORE_NAME = 'local_tracks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB Fehler'));
  });
}

export async function saveLocalTrack(track: StoredLocalTrack): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(track);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Speichern fehlgeschlagen'));
    });
  } finally {
    db.close();
  }
}

export async function loadLocalTrack(id: string): Promise<StoredLocalTrack | null> {
  const db = await openDb();
  try {
    return await new Promise<StoredLocalTrack | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredLocalTrack | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error('Laden fehlgeschlagen'));
    });
  } finally {
    db.close();
  }
}

export async function loadAllLocalTrackMeta(): Promise<LocalTrackMeta[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  try {
    return await new Promise<LocalTrackMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as StoredLocalTrack[] | undefined) ?? [];
        items.sort((a, b) => a.addedAt - b.addedAt);
        resolve(
          items.map(({ bytes: _b, ...meta }) => meta)
        );
      };
      req.onerror = () => reject(req.error || new Error('Laden fehlgeschlagen'));
    });
  } finally {
    db.close();
  }
}

export async function deleteLocalTrack(id: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Löschen fehlgeschlagen'));
    });
  } finally {
    db.close();
  }
}
