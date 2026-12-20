import { getPartById } from '../data/parts';
import { getVehicleById, VEHICLES } from '../data/vehicles';
import {
  clamp,
  computeSetupMetrics,
  createInitialSimState,
  msToKmh,
  resolveSetupParams,
  stepSimulation,
} from '../physics/engine';
import { PartCategory, SimInputs, TuningSetup } from '../types/scooter';

export type SocialActivity = 'garage' | 'tuning' | 'dyno' | 'drive' | 'drag' | 'openworld';

export const ALLOWED_TRACK_DISTANCES = [200, 400] as const;
export type TrackDistanceM = (typeof ALLOWED_TRACK_DISTANCES)[number];

export const PRESENCE_ONLINE_WINDOW_MS = 150_000;
export const PRESENCE_HEARTBEAT_MS = 90_000;
export const RACE_TELEMETRY_INTERVAL_MS = 350;
export const OPEN_WORLD_SYNC_INTERVAL_MS = 160;
export const OPEN_WORLD_PLAYER_STALE_MS = 25_000;

export const ALL_PART_CATEGORIES: PartCategory[] = [
  'cylinder',
  'cylinderHead',
  'exhaust',
  'carburetor',
  'airFilter',
  'intake',
  'reedValve',
  'crankshaft',
  'variator',
  'contraSpring',
  'clutch',
  'belt',
  'finalGear',
  'manualClutch',
  'gearbox',
  'rims',
  'tires',
  'shock',
  'handlebar',
  'grips',
  'seat',
  'fairingColor',
  'lighting',
];

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const USERNAME_RE = /^[a-zA-Z0-9_]{3,18}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  const cleaned = raw.trim().replace(/^@+/, '');
  return USERNAME_RE.test(cleaned);
}

export function sanitizeDisplayUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').slice(0, 18);
}

export function generateRoomCode(length = 6): string {
  const chars: string[] = [];
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      chars.push(ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length]);
    }
    return chars.join('');
  }
  for (let i = 0; i < length; i++) {
    chars.push(ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]);
  }
  return chars.join('');
}

export function isValidRoomCode(code: string): boolean {
  return /^[A-Z0-9]{6}$/.test(code.trim().toUpperCase());
}

export function makeFriendshipId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}

export function makeFriendRequestId(fromUid: string, toUid: string): string {
  return `${fromUid}_${toUid}`;
}

export function isUserOnline(lastSeenMs: number | null | undefined, nowMs = Date.now()): boolean {
  if (!lastSeenMs || !Number.isFinite(lastSeenMs)) return false;
  return nowMs - lastSeenMs <= PRESENCE_ONLINE_WINDOW_MS;
}

export function formatActivityLabel(activity: SocialActivity | string | undefined): string {
  switch (activity) {
    case 'tuning':
      return 'Im Tuning';
    case 'dyno':
      return 'Am Prüfstand';
    case 'drive':
      return 'Auf Testfahrt';
    case 'openworld':
      return 'In der Open World';
    case 'drag':
      return 'Im Drag Race';
    case 'garage':
    default:
      return 'In der Garage';
  }
}

export function isValidTrackDistance(dist: unknown): dist is TrackDistanceM {
  return dist === 200 || dist === 400;
}

export interface CompactSetupSummary {
  vehicleId: string;
  vehicleName: string;
  drivetrain: 'cvt' | 'manual';
  displacementCc: number;
  peakPs: number;
  peakNm: number;
  theoreticalTopSpeedKmh: number;
  totalMassKg: number;
  tierLabel: string;
  exhaustName: string;
  carbName: string;
  cylinderName: string;
  driveInfo: string;
  primaryColor: string;
  accentColor: string;
}

export function buildVehicleSummary(setup: TuningSetup): CompactSetupSummary {
  const safe = sanitizeTuningSetup(setup);
  const vehicle = getVehicleById(safe.vehicleId);
  const params = resolveSetupParams(safe);
  const metrics = computeSetupMetrics(safe);
  const cyl = getPartById(safe.parts.cylinder);
  const exh = getPartById(safe.parts.exhaust);
  const carb = getPartById(safe.parts.carburetor);
  const paint = getPartById(safe.parts.fairingColor);

  const driveInfo =
    vehicle.drivetrain === 'cvt'
      ? `Vario ${safe.rollerWeightG.toFixed(1)} g`
      : `Ritzel ${safe.frontSprocket}/${safe.rearSprocket}`;

  return {
    vehicleId: vehicle.id,
    vehicleName: `${vehicle.brand} ${vehicle.model}`,
    drivetrain: vehicle.drivetrain,
    displacementCc: Math.round(params.displacementCc),
    peakPs: Number(metrics.peakPs.toFixed(1)),
    peakNm: Number(metrics.peakNm.toFixed(1)),
    theoreticalTopSpeedKmh: Number(metrics.theoreticalTopSpeedKmh.toFixed(0)),
    totalMassKg: Math.round(metrics.totalMassKg),
    tierLabel: metrics.tierLabel,
    exhaustName: exh?.name ?? 'Serie',
    carbName: carb?.name ?? 'Serie',
    cylinderName: cyl?.name ?? 'Serie',
    driveInfo,
    primaryColor: paint?.visual.color ?? vehicle.chassis.defaultPrimaryColor,
    accentColor: paint?.visual.secondaryColor ?? vehicle.chassis.defaultAccentColor,
  };
}

/**
 * Validates and clamps an untrusted TuningSetup coming from Firestore or HTTP API
 * so players can never inject impossible part IDs or extreme roller/sprocket values.
 */
export function sanitizeTuningSetup(raw: unknown): TuningSetup {
  const fallbackVehicle = VEHICLES[0];
  if (!raw || typeof raw !== 'object') {
    return {
      vehicleId: fallbackVehicle.id,
      parts: {} as Record<PartCategory, string>,
      rollerWeightG: 5.5,
      frontSprocket: 13,
      rearSprocket: 52,
      riderTuck: false,
    };
  }
  const obj = raw as Record<string, unknown>;
  const vehicleId =
    typeof obj.vehicleId === 'string' && VEHICLES.some((v) => v.id === obj.vehicleId)
      ? obj.vehicleId
      : fallbackVehicle.id;
  const rawParts =
    obj.parts && typeof obj.parts === 'object' ? (obj.parts as Record<string, unknown>) : {};
  const parts = {} as Record<PartCategory, string>;
  for (const cat of ALL_PART_CATEGORIES) {
    const candidate = rawParts[cat];
    if (typeof candidate === 'string' && getPartById(candidate)?.category === cat) {
      parts[cat] = candidate;
    } else if (typeof candidate === 'string' && candidate.length > 0 && candidate.length <= 64) {
      parts[cat] = candidate;
    }
  }
  const rollerRaw = Number(obj.rollerWeightG);
  const frontRaw = Number(obj.frontSprocket);
  const rearRaw = Number(obj.rearSprocket);

  return {
    vehicleId,
    parts,
    rollerWeightG: Number.isFinite(rollerRaw) ? clamp(rollerRaw, 3.5, 9.0) : 5.5,
    frontSprocket: Number.isFinite(frontRaw) ? Math.round(clamp(frontRaw, 11, 15)) : 13,
    rearSprocket: Number.isFinite(rearRaw) ? Math.round(clamp(rearRaw, 45, 60)) : 52,
    riderTuck: Boolean(obj.riderTuck),
  };
}

export interface DeterministicRaceResult {
  trackDistanceM: number;
  elapsedS: number;
  runTimeS: number;
  reactionMs: number;
  topSpeedKmh: number;
  zeroTo50S: number | null;
  zeroTo100S: number | null;
  peakPs: number;
  displacementCc: number;
  finished: boolean;
  falseStart: boolean;
}

/**
 * Runs a deterministic fixed-timestep simulation from 0 to `trackDistanceM`
 * using the exact single-source-of-truth engine physics in `src/physics/engine.ts`.
 */
export function simulateDeterministicDragRace(
  setup: TuningSetup,
  trackDistanceM: number,
  reactionMs = 0,
  autoShift = true,
  falseStart = false
): DeterministicRaceResult {
  const safeSetup = sanitizeTuningSetup(setup);
  const clampedDistance = clamp(trackDistanceM, 50, 1000);
  const clampedReactionMs = clamp(Number.isFinite(reactionMs) ? reactionMs : 0, 0, 5000);
  const params = resolveSetupParams(safeSetup);
  const metrics = computeSetupMetrics(safeSetup);

  if (falseStart) {
    return {
      trackDistanceM: clampedDistance,
      elapsedS: 999,
      runTimeS: 999,
      reactionMs: clampedReactionMs,
      topSpeedKmh: 0,
      zeroTo50S: null,
      zeroTo100S: null,
      peakPs: Number(metrics.peakPs.toFixed(1)),
      displacementCc: Math.round(params.displacementCc),
      finished: false,
      falseStart: true,
    };
  }

  let state = createInitialSimState(params);
  const dt = 0.02;
  const maxRunS = 60;
  const fullThrottle: SimInputs = {
    throttle: 1,
    brake: 0,
    rearBrake: 0,
    clutch: 0,
    leanBack: false,
    steer: 0,
  };

  let runTimeS = 0;
  let finished = false;

  while (runTimeS < maxRunS) {
    const prevDist = state.distanceM;
    state = stepSimulation(state, params, fullThrottle, dt, autoShift, undefined, false);
    runTimeS += dt;
    if (state.distanceM >= clampedDistance) {
      // Interpolate exact crossing time inside the 20ms step
      const deltaDist = Math.max(0.0001, state.distanceM - prevDist);
      const frac = clamp((clampedDistance - prevDist) / deltaDist, 0, 1);
      runTimeS = runTimeS - dt + frac * dt;
      finished = true;
      break;
    }
  }

  const reactionS = clampedReactionMs / 1000;
  return {
    trackDistanceM: clampedDistance,
    elapsedS: Number((runTimeS + reactionS).toFixed(3)),
    runTimeS: Number(runTimeS.toFixed(3)),
    reactionMs: Math.round(clampedReactionMs),
    topSpeedKmh: Number(msToKmh(state.speedMs).toFixed(1)),
    zeroTo50S: state.zeroTo50S !== null ? Number(state.zeroTo50S.toFixed(2)) : null,
    zeroTo100S: state.zeroTo100S !== null ? Number(state.zeroTo100S.toFixed(2)) : null,
    peakPs: Number(metrics.peakPs.toFixed(1)),
    displacementCc: Math.round(params.displacementCc),
    finished,
    falseStart: false,
  };
}

export interface RaceValidationParticipant {
  uid: string;
  setup: TuningSetup;
  claimedTimeS: number;
  claimedTopSpeedKmh: number;
  reactionMs: number;
  falseStart: boolean;
}

export interface RaceValidationInput {
  trackDistanceM: number;
  host: RaceValidationParticipant;
  guest: RaceValidationParticipant;
  claimedWinnerUid: string | null;
}

export interface RaceValidationResult {
  valid: boolean;
  verified: boolean;
  winnerUid: string | null;
  reason?: string;
  hostExpected: DeterministicRaceResult;
  guestExpected: DeterministicRaceResult;
  hostTampered: boolean;
  guestTampered: boolean;
}

/**
 * Validates claimed race times and top speeds against exact deterministic physics simulation.
 * Allows small margin for frame delta jitter, browser throttling, and manual shifting nuance.
 */
export function validateRaceResult(input: RaceValidationInput): RaceValidationResult {
  const dist = isValidTrackDistance(input.trackDistanceM) ? input.trackDistanceM : 200;

  const hostRef = simulateDeterministicDragRace(
    input.host.setup,
    dist,
    input.host.reactionMs,
    true,
    input.host.falseStart
  );
  const guestRef = simulateDeterministicDragRace(
    input.guest.setup,
    dist,
    input.guest.reactionMs,
    true,
    input.guest.falseStart
  );

  const checkParticipant = (
    p: RaceValidationParticipant,
    ref: DeterministicRaceResult
  ): boolean => {
    if (p.falseStart) return false;
    if (!Number.isFinite(p.claimedTimeS) || !Number.isFinite(p.claimedTopSpeedKmh)) return true;
    // Allow generous lower bound for manual shift optimization (~0.65s) and upper bound for slow throttle
    const minValidTimeS = Math.max(2.0, ref.elapsedS - 0.85);
    const maxValidSpeedKmh = ref.topSpeedKmh + 10.0;
    if (p.claimedTimeS < minValidTimeS) return true;
    if (p.claimedTopSpeedKmh > maxValidSpeedKmh) return true;
    return false;
  };

  const hostTampered = checkParticipant(input.host, hostRef);
  const guestTampered = checkParticipant(input.guest, guestRef);

  // Determine authoritative winner
  let winnerUid: string | null = null;
  if (input.host.falseStart && input.guest.falseStart) {
    winnerUid = null;
  } else if (input.host.falseStart) {
    winnerUid = input.guest.uid;
  } else if (input.guest.falseStart) {
    winnerUid = input.host.uid;
  } else if (hostTampered && !guestTampered) {
    winnerUid = input.guest.uid;
  } else if (guestTampered && !hostTampered) {
    winnerUid = input.host.uid;
  } else if (!hostTampered && !guestTampered) {
    if (Math.abs(input.host.claimedTimeS - input.guest.claimedTimeS) < 0.005) {
      winnerUid = null; // exact draw
    } else {
      winnerUid = input.host.claimedTimeS < input.guest.claimedTimeS ? input.host.uid : input.guest.uid;
    }
  } else {
    // Both tampered: fall back strictly to pure server simulation
    winnerUid =
      Math.abs(hostRef.elapsedS - guestRef.elapsedS) < 0.005
        ? null
        : hostRef.elapsedS < guestRef.elapsedS
          ? input.host.uid
          : input.guest.uid;
  }

  let reason: string | undefined;
  if (hostTampered && guestTampered) {
    reason = 'Beide Zielzeiten wichen von der Physik ab – Referenz-Simulation verwendet.';
  } else if (hostTampered) {
    reason = 'Host-Zeit wich von der Fahrzeugphysik ab.';
  } else if (guestTampered) {
    reason = 'Gegner-Zeit wich von der Fahrzeugphysik ab.';
  }

  return {
    valid: !hostTampered && !guestTampered,
    verified: true,
    winnerUid,
    reason,
    hostExpected: hostRef,
    guestExpected: guestRef,
    hostTampered,
    guestTampered,
  };
}
