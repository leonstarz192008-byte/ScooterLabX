import { SavedBuild, TuningSetup } from '../types/scooter';

const STORAGE_KEY = 'scooterlab_x_saved_builds_v6';

export function loadSavedBuilds(): SavedBuild[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBuildToStorage(
  name: string,
  setup: TuningSetup,
  peakPs: number,
  topSpeedKmh: number
): SavedBuild[] {
  const existing = loadSavedBuilds();
  const build: SavedBuild = {
    id: `build-${Date.now()}`,
    name: name.trim() || 'Unbenanntes Setup',
    createdAt: new Date().toISOString(),
    setup: JSON.parse(JSON.stringify(setup)) as TuningSetup,
    peakPs,
    topSpeedKmh,
  };
  const updated = [build, ...existing].slice(0, 20);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Storage full or unavailable
  }
  return updated;
}

export function deleteSavedBuild(id: string): SavedBuild[] {
  const updated = loadSavedBuilds().filter((b) => b.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}
