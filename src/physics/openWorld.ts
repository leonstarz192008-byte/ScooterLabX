/**
 * Pure geometry, zones, spawn logic, and collision solver for the
 * SCOOTERLAB X 3D Online Open World (360m x 360m cohesive map).
 * Decoupled from Three.js so it can be unit-tested cleanly with node:test.
 */

export const OPEN_WORLD_LIMIT = 175;
export const OPEN_WORLD_ROAD_HALF_WIDTH = 7.5;
export const OPEN_WORLD_RING_RADIUS = 112;
export const OPEN_WORLD_PLAZA_RADIUS = 26;

export const OPEN_WORLD_AVENUES = [-112, 0, 112] as const;

export const OPEN_WORLD_DRAG_PORTAL = {
  x: 112,
  z: 0,
  triggerRadius: 8.5,
  label: 'DRAG RACE',
} as const;

export type OpenWorldZoneId = 'plaza' | 'industrial' | 'drag_boulevard' | 'park';

export interface OpenWorldObstacle {
  id: string;
  zone: OpenWorldZoneId;
  kind: 'workshop' | 'tower' | 'container' | 'pavilion' | 'kiosk';
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  height: number;
  accentColor: string;
  bodyColor: string;
}

export const OPEN_WORLD_OBSTACLES: OpenWorldObstacle[] = [
  // === WEST: Industrie & Tuning-Viertel ===
  {
    id: 'ind-hall-1',
    zone: 'industrial',
    kind: 'workshop',
    cx: -58,
    cz: -46,
    halfW: 16,
    halfD: 11,
    height: 9.5,
    accentColor: '#a855f7',
    bodyColor: '#1b202b',
  },
  {
    id: 'ind-hall-2',
    zone: 'industrial',
    kind: 'workshop',
    cx: -58,
    cz: 46,
    halfW: 16,
    halfD: 11,
    height: 9.0,
    accentColor: '#f97316',
    bodyColor: '#1f232c',
  },
  {
    id: 'ind-cont-1',
    zone: 'industrial',
    kind: 'container',
    cx: -86,
    cz: -36,
    halfW: 5.5,
    halfD: 2.6,
    height: 3.1,
    accentColor: '#9333ea',
    bodyColor: '#272038',
  },
  {
    id: 'ind-cont-2',
    zone: 'industrial',
    kind: 'container',
    cx: -86,
    cz: 36,
    halfW: 5.5,
    halfD: 2.6,
    height: 3.1,
    accentColor: '#06b6d4',
    bodyColor: '#142a34',
  },
  {
    id: 'ind-tower-nw',
    zone: 'industrial',
    kind: 'tower',
    cx: -146,
    cz: -68,
    halfW: 13,
    halfD: 13,
    height: 18,
    accentColor: '#a855f7',
    bodyColor: '#181c26',
  },
  {
    id: 'ind-tower-sw',
    zone: 'industrial',
    kind: 'tower',
    cx: -146,
    cz: 68,
    halfW: 13,
    halfD: 13,
    height: 16,
    accentColor: '#f97316',
    bodyColor: '#1c2029',
  },

  // === EAST: Drag-Allee & Boxengasse ===
  {
    id: 'drag-pit-n',
    zone: 'drag_boulevard',
    kind: 'workshop',
    cx: 58,
    cz: -46,
    halfW: 18,
    halfD: 10,
    height: 8.5,
    accentColor: '#a855f7',
    bodyColor: '#1a1628',
  },
  {
    id: 'drag-pit-s',
    zone: 'drag_boulevard',
    kind: 'workshop',
    cx: 58,
    cz: 46,
    halfW: 18,
    halfD: 10,
    height: 8.5,
    accentColor: '#22d3ee',
    bodyColor: '#14222b',
  },
  {
    id: 'drag-tower-ne',
    zone: 'drag_boulevard',
    kind: 'tower',
    cx: 148,
    cz: -56,
    halfW: 12,
    halfD: 12,
    height: 15,
    accentColor: '#a855f7',
    bodyColor: '#1b1829',
  },
  {
    id: 'drag-tower-se',
    zone: 'drag_boulevard',
    kind: 'tower',
    cx: 148,
    cz: 56,
    halfW: 12,
    halfD: 12,
    height: 15,
    accentColor: '#22d3ee',
    bodyColor: '#16232b',
  },

  // === NORTH & SOUTH: Stadtpark & Treff-Kioske ===
  {
    id: 'park-pavilion-n',
    zone: 'park',
    kind: 'pavilion',
    cx: 0,
    cz: -146,
    halfW: 10,
    halfD: 7,
    height: 5.5,
    accentColor: '#a855f7',
    bodyColor: '#1f2833',
  },
  {
    id: 'park-pavilion-s',
    zone: 'park',
    kind: 'pavilion',
    cx: 0,
    cz: 146,
    halfW: 10,
    halfD: 7,
    height: 5.5,
    accentColor: '#f97316',
    bodyColor: '#1f2833',
  },
  {
    id: 'park-kiosk-nw',
    zone: 'park',
    kind: 'kiosk',
    cx: -54,
    cz: -144,
    halfW: 5,
    halfD: 5,
    height: 4.5,
    accentColor: '#10b981',
    bodyColor: '#1c2628',
  },
  {
    id: 'park-kiosk-ne',
    zone: 'park',
    kind: 'kiosk',
    cx: 54,
    cz: -144,
    halfW: 5,
    halfD: 5,
    height: 4.5,
    accentColor: '#a855f7',
    bodyColor: '#221c2c',
  },
  {
    id: 'park-kiosk-sw',
    zone: 'park',
    kind: 'kiosk',
    cx: -54,
    cz: 144,
    halfW: 5,
    halfD: 5,
    height: 4.5,
    accentColor: '#06b6d4',
    bodyColor: '#1a262d',
  },
  {
    id: 'park-kiosk-se',
    zone: 'park',
    kind: 'kiosk',
    cx: 54,
    cz: 144,
    halfW: 5,
    halfD: 5,
    height: 4.5,
    accentColor: '#f97316',
    bodyColor: '#262121',
  },
];

export interface SpawnPose {
  x: number;
  z: number;
  headingRad: number;
}

/**
 * Deterministic spawn slots arranged cleanly around the central meetup plaza
 * so multiple friends joining the same Open World never spawn on top of each other.
 */
export function getOpenWorldSpawnPose(slotIndex: number): SpawnPose {
  const safeSlot = Math.abs(Math.floor(slotIndex)) % 8;
  const angle = (safeSlot / 8) * Math.PI * 2;
  const radius = 12.5;
  return {
    x: Number((Math.cos(angle) * radius).toFixed(2)),
    z: Number((Math.sin(angle) * radius).toFixed(2)),
    headingRad: Number((-angle + Math.PI).toFixed(3)),
  };
}

export function getOpenWorldZone(x: number, z: number): { id: OpenWorldZoneId; label: string } {
  const rSq = x * x + z * z;
  if (rSq <= 34 * 34) return { id: 'plaza', label: 'Treffpunkt-Plaza' };
  if (x >= 28 && Math.abs(z) <= 85) return { id: 'drag_boulevard', label: 'Drag-Allee' };
  if (x <= -28 && Math.abs(z) <= 95) return { id: 'industrial', label: 'Tuning-Viertel' };
  return { id: 'park', label: 'Stadtpark & Ring' };
}

export function isNearDragPortal(x: number, z: number): boolean {
  const dx = x - OPEN_WORLD_DRAG_PORTAL.x;
  const dz = z - OPEN_WORLD_DRAG_PORTAL.z;
  return dx * dx + dz * dz <= OPEN_WORLD_DRAG_PORTAL.triggerRadius * OPEN_WORLD_DRAG_PORTAL.triggerRadius;
}

export function clampOpenWorldPosition(x: number, z: number, radius = 0.85): { x: number; z: number; hit: boolean } {
  let outX = Number.isFinite(x) ? x : 0;
  let outZ = Number.isFinite(z) ? z : 0;
  let hit = false;
  const max = OPEN_WORLD_LIMIT - radius;

  if (outX < -max) {
    outX = -max;
    hit = true;
  } else if (outX > max) {
    outX = max;
    hit = true;
  }
  if (outZ < -max) {
    outZ = -max;
    hit = true;
  } else if (outZ > max) {
    outZ = max;
    hit = true;
  }
  return { x: outX, z: outZ, hit };
}

export function resolveOpenWorldCollision(
  x: number,
  z: number,
  radius = 0.85
): { x: number; z: number; hit: boolean } {
  const bounded = clampOpenWorldPosition(x, z, radius);
  let outX = bounded.x;
  let outZ = bounded.z;
  let hit = bounded.hit;

  for (const b of OPEN_WORLD_OBSTACLES) {
    const minX = b.cx - b.halfW - radius;
    const maxX = b.cx + b.halfW + radius;
    const minZ = b.cz - b.halfD - radius;
    const maxZ = b.cz + b.halfD + radius;

    if (outX > minX && outX < maxX && outZ > minZ && outZ < maxZ) {
      const dl = outX - minX;
      const dr = maxX - outX;
      const dt = outZ - minZ;
      const db = maxZ - outZ;
      const m = Math.min(dl, dr, dt, db);
      if (m === dl) outX = minX;
      else if (m === dr) outX = maxX;
      else if (m === dt) outZ = minZ;
      else outZ = maxZ;
      hit = true;
    }
  }

  return { x: outX, z: outZ, hit };
}
