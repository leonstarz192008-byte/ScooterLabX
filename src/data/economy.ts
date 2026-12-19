import { getPartById, TUNING_PARTS } from './parts';
import { SetupMetrics, TuningSetup } from '../types/scooter';

export const STARTING_CASH = 500;

export const STARTER_VEHICLE_IDS: readonly string[] = [
  'yamaha-aerox-2008',
  'derbi-senda-drd-2009',
];

export const VEHICLE_PRICES: Record<string, number> = {
  'yamaha-aerox-2008': 0,
  'derbi-senda-drd-2009': 0,
  'cpi-hussar-2003': 450,
  'cpi-oliver-2004': 550,
  'malaguti-f12-2004': 850,
  'peugeot-speedfight2-2005': 950,
  'beta-ark-2006': 1050,
  'mbk-nitro-2006': 1250,
  'yamaha-dt50x-2007': 1350,
  'aprilia-sr50-street-2011': 1450,
  'piaggio-zip-sp-2005': 1600,
  'piaggio-nrg-2010': 1750,
  'peugeot-speedfight3-2012': 1950,
  'yamaha-aerox-naked-2015': 2100,
  'derbi-senda-xtreme-2014': 2200,
  'aprilia-sr50r-2008': 2450,
  'gilera-runner-2009': 2750,
  'rieju-mrt-pro-2018': 2950,
  'aprilia-sx50-2019': 3200,
  'beta-rr50-track-2020': 3600,
};

export const PART_PRICES: Record<string, number> = {
  // Cylinder
  'cyl-50-stock': 0,
  'cyl-50-sport': 480,
  'cyl-70-sport': 950,
  'cyl-70-racing': 2100,
  'cyl-80-racing': 3600,
  'cyl-100-twofast': 6800,
  // Cylinder head
  'head-stock': 0,
  'head-cnc-red': 380,
  'head-cnc-gold': 520,
  'head-cnc-blue': 780,
  // Crankshaft
  'crank-stock': 0,
  'crank-hpc': 850,
  'crank-2fast-44': 2400,
  // Exhaust
  'ex-stock': 0,
  'ex-tecnigas-nextr': 360,
  'ex-stage6-pro': 620,
  'ex-yasuni-r': 980,
  'ex-yasuni-c21': 1850,
  'ex-roost-2fast': 4200,
  // Carburetor
  'carb-12': 0,
  'carb-19': 280,
  'carb-21': 420,
  'carb-24-pwk': 760,
  'carb-28-pwk': 1250,
  'carb-32-pwk': 2100,
  // Air filter
  'air-stock': 0,
  'air-sponge': 110,
  'air-pod-s6': 260,
  'air-stack': 520,
  // Intake
  'int-stock': 0,
  'int-short-21': 190,
  'int-cnc-28': 460,
  // Reed valve
  'reed-stock': 0,
  'reed-carbon': 220,
  'reed-vforce': 540,
  // CVT
  'var-stock': 0,
  'var-multivar': 340,
  'var-s6-sport': 590,
  'var-mhr-overrange': 1350,
  'cs-stock': 0,
  'cs-white': 120,
  'cs-yellow': 190,
  'cs-red': 310,
  'cl-stock': 0,
  'cl-delta': 390,
  'cl-torque-control': 820,
  'belt-stock': 0,
  'belt-kevlar': 210,
  'belt-overrange': 480,
  'fg-stock': 0,
  'fg-plus13': 380,
  'fg-plus22': 740,
  'fg-plus34': 1450,
  // Manual
  'mcl-stock': 0,
  'mcl-5disc': 480,
  'gb-stock': 0,
  'gb-closeratio': 1350,
  // Rims
  'rim-oem-5': 0,
  'rim-sport-10': 540,
  'rim-cnc-orange': 890,
  'rim-cnc-gold': 1150,
  // Tires
  'tire-street': 0,
  'tire-enduro': 240,
  'tire-semislick': 460,
  // Shock
  'shock-stock': 0,
  'shock-yss-red': 360,
  'shock-s6-rt': 790,
  // Handlebar
  'bar-stock': 0,
  'bar-downhill-black': 280,
  'bar-downhill-gold': 440,
  // Grips
  'grip-black': 0,
  'grip-orange': 90,
  'grip-blue': 90,
  'grip-red': 90,
  // Seat
  'seat-stock': 0,
  'seat-alcantara': 220,
  'seat-red-race': 260,
  // Fairing colors
  'paint-oem': 0,
  'paint-graphite': 180,
  'paint-pearl-white': 180,
  'paint-racing-red': 240,
  'paint-electric-blue': 280,
  'paint-kawa-green': 280,
  'paint-factory-orange': 320,
  // Lighting
  'light-halogen': 0,
  'light-led-white': 210,
  'light-xenon-ice': 340,
  'light-race-plate': 260,
};

export const STARTER_PART_IDS: readonly string[] = TUNING_PARTS.filter(
  (p) => (PART_PRICES[p.id] ?? 0) === 0
).map((p) => p.id);

export function getVehiclePrice(vehicleId: string): number {
  return VEHICLE_PRICES[vehicleId] ?? 500;
}

export function getPartPrice(partId: string): number {
  return PART_PRICES[partId] ?? 250;
}

export function formatEur(amount: number): string {
  return `${Math.max(0, Math.round(amount)).toLocaleString('de-DE')} €`;
}

export function computeSetupScore(
  peakPs: number,
  topSpeedKmh: number,
  bestWheelieSec: number
): number {
  return Math.max(
    0,
    Math.min(
      250000,
      Math.round(peakPs * 120 + topSpeedKmh * 15 + bestWheelieSec * 55)
    )
  );
}

export function summarizeSetupParts(setup: TuningSetup, metrics: SetupMetrics): string {
  const cyl = getPartById(setup.parts.cylinder)?.name ?? metrics.tierLabel;
  const exh = getPartById(setup.parts.exhaust)?.name ?? '';
  const carb = getPartById(setup.parts.carburetor)?.name ?? '';
  return [cyl, exh, carb].filter(Boolean).join(' · ').slice(0, 120);
}

export interface LocalProgressionState {
  cash: number;
  totalEarned: number;
  bestWheelieSec: number;
  bestWheelieDeg: number;
  bestTopSpeedKmh: number;
  unlockedVehicles: string[];
  unlockedParts: string[];
}

const PROGRESSION_STORAGE_KEY = 'slx_progression_v1';

export function createDefaultProgression(): LocalProgressionState {
  return {
    cash: STARTING_CASH,
    totalEarned: 0,
    bestWheelieSec: 0,
    bestWheelieDeg: 0,
    bestTopSpeedKmh: 0,
    unlockedVehicles: [...STARTER_VEHICLE_IDS],
    unlockedParts: [...STARTER_PART_IDS],
  };
}

export function normalizeProgression(raw: Partial<LocalProgressionState> | null | undefined): LocalProgressionState {
  const base = createDefaultProgression();
  if (!raw) return base;
  const unlockedVehicles = Array.from(
    new Set([...STARTER_VEHICLE_IDS, ...(Array.isArray(raw.unlockedVehicles) ? raw.unlockedVehicles.filter((x): x is string => typeof x === 'string') : [])])
  ).slice(0, 30);
  const unlockedParts = Array.from(
    new Set([...STARTER_PART_IDS, ...(Array.isArray(raw.unlockedParts) ? raw.unlockedParts.filter((x): x is string => typeof x === 'string') : [])])
  ).slice(0, 150);

  return {
    cash: typeof raw.cash === 'number' && Number.isFinite(raw.cash) ? Math.max(0, Math.min(100_000_000, Math.round(raw.cash))) : STARTING_CASH,
    totalEarned: typeof raw.totalEarned === 'number' && Number.isFinite(raw.totalEarned) ? Math.max(0, Math.min(100_000_000, Math.round(raw.totalEarned))) : 0,
    bestWheelieSec: typeof raw.bestWheelieSec === 'number' && Number.isFinite(raw.bestWheelieSec) ? Math.max(0, Math.min(3600, raw.bestWheelieSec)) : 0,
    bestWheelieDeg: typeof raw.bestWheelieDeg === 'number' && Number.isFinite(raw.bestWheelieDeg) ? Math.max(0, Math.min(90, raw.bestWheelieDeg)) : 0,
    bestTopSpeedKmh: typeof raw.bestTopSpeedKmh === 'number' && Number.isFinite(raw.bestTopSpeedKmh) ? Math.max(0, Math.min(300, raw.bestTopSpeedKmh)) : 0,
    unlockedVehicles,
    unlockedParts,
  };
}

export function loadLocalProgression(): LocalProgressionState {
  try {
    const raw = window.localStorage.getItem(PROGRESSION_STORAGE_KEY);
    if (!raw) return createDefaultProgression();
    return normalizeProgression(JSON.parse(raw) as Partial<LocalProgressionState>);
  } catch {
    return createDefaultProgression();
  }
}

export function saveLocalProgression(state: LocalProgressionState): void {
  try {
    window.localStorage.setItem(PROGRESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage limits
  }
}
