export type CustomModelKind = 'scooter' | 'exhaust';

export interface StoredCustomModel {
  slotKey: string; // e.g. 'scooter:yamaha-aerox-r' or 'exhaust:ex-stage6-pro'
  kind: CustomModelKind;
  targetId: string;
  sourceLabel: string;
  sourceUrl?: string;
  bytes: ArrayBuffer;
  updatedAt: number;
}

export interface CustomModelMeta {
  slotKey: string;
  kind: CustomModelKind;
  targetId: string;
  sourceLabel: string;
  sourceUrl?: string;
}

const DB_NAME = 'scooterlab_custom_models_v1';
const STORE_NAME = 'models';

function openModelDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB nicht verfügbar'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slotKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('DB-Fehler'));
  });
}

export function makeModelSlotKey(kind: CustomModelKind, targetId: string): string {
  return `${kind}:${targetId}`;
}

export async function saveCustomModel(entry: StoredCustomModel): Promise<void> {
  const db = await openModelDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Speichern fehlgeschlagen'));
    });
  } finally {
    db.close();
  }
}

export async function loadCustomModel(slotKey: string): Promise<StoredCustomModel | null> {
  try {
    const db = await openModelDb();
    try {
      return await new Promise<StoredCustomModel | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(slotKey);
        req.onsuccess = () => resolve((req.result as StoredCustomModel | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Laden fehlgeschlagen'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function loadAllCustomModelMeta(): Promise<CustomModelMeta[]> {
  try {
    const db = await openModelDb();
    try {
      const rows = await new Promise<StoredCustomModel[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as StoredCustomModel[] | undefined) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Laden fehlgeschlagen'));
      });
      return rows.map(({ slotKey, kind, targetId, sourceLabel, sourceUrl }) => ({
        slotKey,
        kind,
        targetId,
        sourceLabel,
        sourceUrl,
      }));
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function deleteCustomModel(slotKey: string): Promise<void> {
  try {
    const db = await openModelDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(slotKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Löschen fehlgeschlagen'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore storage errors
  }
}

export async function fetchModelBytesFromUrl(rawUrl: string): Promise<{
  bytes: ArrayBuffer;
  label: string;
  normalizedUrl: string;
}> {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Bitte eine gültige http:// oder https:// URL zu einer .glb/.gltf-Datei eingeben.');
  }

  let res: Response;
  try {
    res = await fetch(trimmed, { mode: 'cors' });
  } catch {
    throw new Error(
      'Download blockiert (z.B. CORS auf dem Server). Nutze einen direkten GitHub/CDN-.glb Link oder lade die .glb Datei lokal hoch.'
    );
  }
  if (!res.ok) {
    throw new Error(`Server-Fehler HTTP ${res.status} beim Laden des 3D-Modells.`);
  }
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength < 64) {
    throw new Error('Die geladene Datei ist leer oder kein gültiges 3D-Modell.');
  }
  const cleanName = trimmed.split('?')[0].split('/').filter(Boolean).pop() || 'web-modell.glb';
  return {
    bytes,
    label: cleanName,
    normalizedUrl: trimmed,
  };
}
