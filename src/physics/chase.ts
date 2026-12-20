import { clamp } from './engine';

export const CITY_ROAD_CENTERS = [-104, -52, 0, 52, 104] as const;
export const CITY_ROAD_HALF_WIDTH = 7.0;
export const CITY_ARENA_LIMIT = 120;

export interface CityBlock {
  id: string;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  height: number;
  styleIdx: number;
}

export const CITY_BLOCKS: CityBlock[] = (() => {
  const blocks: CityBlock[] = [];
  let idx = 0;
  for (let ix = 0; ix < CITY_ROAD_CENTERS.length - 1; ix++) {
    for (let iz = 0; iz < CITY_ROAD_CENTERS.length - 1; iz++) {
      const cx = (CITY_ROAD_CENTERS[ix] + CITY_ROAD_CENTERS[ix + 1]) / 2;
      const cz = (CITY_ROAD_CENTERS[iz] + CITY_ROAD_CENTERS[iz + 1]) / 2;
      const halfW = 17.8;
      const halfD = 17.8;
      const height = 10 + ((idx * 7) % 14);
      blocks.push({
        id: `blk-${ix}-${iz}`,
        cx,
        cz,
        halfW,
        halfD,
        height,
        styleIdx: idx % 4,
      });
      idx++;
    }
  }
  return blocks;
})();

export function resolveCityCollision(
  x: number,
  z: number,
  radius = 0.85
): { x: number; z: number; hit: boolean } {
  let outX = x;
  let outZ = z;
  let hit = false;

  if (outX < -CITY_ARENA_LIMIT + radius) {
    outX = -CITY_ARENA_LIMIT + radius;
    hit = true;
  } else if (outX > CITY_ARENA_LIMIT - radius) {
    outX = CITY_ARENA_LIMIT - radius;
    hit = true;
  }
  if (outZ < -CITY_ARENA_LIMIT + radius) {
    outZ = -CITY_ARENA_LIMIT + radius;
    hit = true;
  } else if (outZ > CITY_ARENA_LIMIT - radius) {
    outZ = CITY_ARENA_LIMIT - radius;
    hit = true;
  }

  for (const b of CITY_BLOCKS) {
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
