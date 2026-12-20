export interface StoredCustomSound {
  exhaustId: string;
  fileName: string;
  bytes: ArrayBuffer;
}

const DB_NAME = 'scooterlab_custom_sounds_v1';
const STORE_NAME = 'samples';

function openSoundDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB nicht verfügbar'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'exhaustId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('DB-Fehler'));
  });
}

export async function saveCustomSound(exhaustId: string, fileName: string, bytes: ArrayBuffer): Promise<void> {
  const db = await openSoundDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ exhaustId, fileName, bytes } satisfies StoredCustomSound);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Speichern fehlgeschlagen'));
    });
  } finally {
    db.close();
  }
}

export async function loadCustomSound(exhaustId: string): Promise<StoredCustomSound | null> {
  try {
    const db = await openSoundDb();
    try {
      return await new Promise<StoredCustomSound | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(exhaustId);
        req.onsuccess = () => resolve((req.result as StoredCustomSound | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Laden fehlgeschlagen'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export interface SampleAcousticMeta {
  estimatedBaseHz: number;
  idleRateAnchor: number;
}

export async function loadAllCustomSounds(): Promise<StoredCustomSound[]> {
  try {
    const db = await openSoundDb();
    try {
      return await new Promise<StoredCustomSound[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as StoredCustomSound[] | undefined) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Laden fehlgeschlagen'));
      });
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function deleteCustomSound(exhaustId: string): Promise<void> {
  try {
    const db = await openSoundDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(exhaustId);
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

/**
 * Estimates dominant firing cadence / base pitch of an exhaust clip via autocorrelation (30..150 Hz)
 * so any uploaded sound automatically anchors its idle speed cleanly without manual tuning.
 */
export function analyzeAudioSamples(samples: Float32Array, sampleRate: number): SampleAcousticMeta {
  if (samples.length < 1024 || sampleRate < 8000) {
    return { estimatedBaseHz: 48, idleRateAnchor: 0.96 };
  }
  const winLen = Math.min(samples.length, Math.round(sampleRate * 0.12));
  const midStart = Math.max(0, Math.floor((samples.length - winLen) / 2));

  const candidates: Array<{ hz: number; normCorr: number }> = [];
  let maxScore = -Infinity;
  for (let hz = 32; hz <= 165; hz += 2) {
    const lag = Math.round(sampleRate / hz);
    if (midStart + winLen + lag >= samples.length) continue;
    let corr = 0;
    let energy = 1e-6;
    for (let i = 0; i < winLen; i += 2) {
      const a = samples[midStart + i];
      const b = samples[midStart + i + lag];
      corr += a * b;
      energy += a * a + b * b;
    }
    const normCorr = corr / energy;
    candidates.push({ hz, normCorr });
    if (normCorr > maxScore) {
      maxScore = normCorr;
    }
  }

  let bestHz = 48;
  if (candidates.length > 0 && maxScore > 0) {
    // Pick the highest frequency (shortest period) within 94% of peak correlation to prevent subharmonic octave halving
    const threshold = maxScore * 0.94;
    for (let i = candidates.length - 1; i >= 0; i--) {
      if (candidates[i].normCorr >= threshold) {
        bestHz = candidates[i].hz;
        break;
      }
    }
  }

  // Recordings centered around higher harmonic/rev cadence automatically tune idle down gently
  const idleRateAnchor =
    bestHz <= 62
      ? 0.98
      : Math.max(0.76, Math.min(0.98, 0.98 - (bestHz - 62) * 0.0024));

  return {
    estimatedBaseHz: bestHz,
    idleRateAnchor,
  };
}

/**
 * Extracts a clean, normalized, seamless crossfaded engine loop from a decoded audio recording.
 * Automatically picks the strongest active segment (up to 4.5s) and blends loop boundaries.
 */
export function buildSeamlessLoopBuffer(ctx: AudioContext, decoded: AudioBuffer): AudioBuffer {
  const sr = decoded.sampleRate;
  const src = decoded.getChannelData(0);
  if (src.length < 256) return decoded;

  // Trim quiet silence and find the energetic core up to 4.5s
  let maxPeak = 0;
  for (let i = 0; i < src.length; i++) {
    const a = Math.abs(src[i]);
    if (a > maxPeak) maxPeak = a;
  }
  const thresh = Math.max(1e-4, maxPeak * 0.08);
  let start = 0;
  while (start < src.length - 1 && Math.abs(src[start]) < thresh) start++;
  let end = src.length - 1;
  while (end > start + 256 && Math.abs(src[end]) < thresh) end--;

  const maxLen = Math.min(end - start, Math.round(sr * 4.5));
  const len = Math.max(Math.min(src.length, Math.round(sr * 0.4)), maxLen);
  const crossfade = Math.min(Math.round(sr * 0.045), Math.floor(len / 4));

  const out = ctx.createBuffer(1, len, sr);
  const dst = out.getChannelData(0);

  // Compute segment peak for gentle normalization (~0.72 peak)
  let segPeak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(src[start + i] ?? 0);
    if (a > segPeak) segPeak = a;
  }
  const norm = segPeak > 1e-4 ? Math.min(6, 0.72 / segPeak) : 1;

  for (let i = 0; i < len; i++) {
    dst[i] = (src[start + i] ?? 0) * norm;
  }

  // Equal-power crossfade tail into head so looping never clicks
  for (let i = 0; i < crossfade; i++) {
    const t = i / crossfade;
    const headVal = dst[i];
    const tailVal = dst[len - crossfade + i];
    dst[i] = headVal * t + tailVal * (1 - t);
  }

  return out;
}
