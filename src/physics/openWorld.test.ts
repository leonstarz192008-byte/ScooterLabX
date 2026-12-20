import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatActivityLabel } from '../multiplayer/dragPhysics.ts';
import {
  OPEN_WORLD_DRAG_PORTAL,
  OPEN_WORLD_LIMIT,
  OPEN_WORLD_OBSTACLES,
  clampOpenWorldPosition,
  getOpenWorldSpawnPose,
  getOpenWorldZone,
  isNearDragPortal,
  resolveOpenWorldCollision,
} from './openWorld.ts';

describe('Open World pure geometry & presence logic', () => {
  it('assigns unique collision-free spawn poses around Treffpunkt-Plaza', () => {
    const poses = Array.from({ length: 8 }, (_, idx) => getOpenWorldSpawnPose(idx));
    for (let i = 0; i < poses.length; i++) {
      const p = poses[i];
      const col = resolveOpenWorldCollision(p.x, p.z, 0.85);
      assert.equal(col.hit, false, `Spawn slot ${i} should not collide`);
      const zone = getOpenWorldZone(p.x, p.z);
      assert.equal(zone.id, 'plaza', `Spawn slot ${i} should be inside plaza`);
      for (let j = i + 1; j < poses.length; j++) {
        const dist = Math.hypot(p.x - poses[j].x, p.z - poses[j].z);
        assert.ok(dist > 6, `Slots ${i} and ${j} should be well separated`);
      }
    }
  });

  it('classifies all four Open World zones accurately', () => {
    assert.equal(getOpenWorldZone(0, 0).id, 'plaza');
    assert.equal(getOpenWorldZone(80, 0).id, 'drag_boulevard');
    assert.equal(getOpenWorldZone(-80, 0).id, 'industrial');
    assert.equal(getOpenWorldZone(0, 130).id, 'park');
  });

  it('detects proximity to the Drag Race portal arch', () => {
    assert.equal(isNearDragPortal(OPEN_WORLD_DRAG_PORTAL.x, OPEN_WORLD_DRAG_PORTAL.z), true);
    assert.equal(
      isNearDragPortal(OPEN_WORLD_DRAG_PORTAL.x + OPEN_WORLD_DRAG_PORTAL.triggerRadius - 1, 0),
      true
    );
    assert.equal(isNearDragPortal(0, 0), false);
  });

  it('clamps player coordinates strictly inside world bounds', () => {
    const out = clampOpenWorldPosition(999, -999, 1);
    assert.equal(out.hit, true);
    assert.equal(out.x, OPEN_WORLD_LIMIT - 1);
    assert.equal(out.z, -(OPEN_WORLD_LIMIT - 1));
  });

  it('pushes scooter cleanly outside solid building footprints', () => {
    const hall = OPEN_WORLD_OBSTACLES[0];
    const inside = resolveOpenWorldCollision(hall.cx, hall.cz, 0.85);
    assert.equal(inside.hit, true);
    const outsideAgain = resolveOpenWorldCollision(inside.x, inside.z, 0.84);
    assert.equal(outsideAgain.hit, false);
  });

  it('formats all 6 online activities including Open World in German', () => {
    assert.equal(formatActivityLabel('openworld'), 'In der Open World');
    assert.equal(formatActivityLabel('garage'), 'In der Garage');
    assert.equal(formatActivityLabel('tuning'), 'Im Tuning');
    assert.equal(formatActivityLabel('dyno'), 'Am Prüfstand');
    assert.equal(formatActivityLabel('drive'), 'Auf Testfahrt');
    assert.equal(formatActivityLabel('drag'), 'Im Drag Race');
  });
});
