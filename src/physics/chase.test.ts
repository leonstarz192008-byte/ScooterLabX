import test from 'node:test';
import assert from 'node:assert/strict';
import { CITY_BLOCKS, resolveCityCollision } from './chase';
import { createInitialSimState, resolveSetupParams, stepSimulation } from './engine';
import { createDefaultSetup } from '../data/parts';
import { VEHICLES } from '../data/vehicles';
import { SimInputs } from '../types/scooter';

test('City grid keeps central intersection (0,0) clear and resolves building AABB collisions', () => {
  assert.equal(CITY_BLOCKS.length, 16);

  const center = resolveCityCollision(0, 0, 0.85);
  assert.equal(center.hit, false);
  assert.equal(center.x, 0);
  assert.equal(center.z, 0);

  // Inside block at (26, 26) should push cleanly outside block edge
  const insideBlock = resolveCityCollision(26, 26, 0.85);
  assert.equal(insideBlock.hit, true);
  assert.ok(Math.abs(insideBlock.x - 26) >= 17.8 || Math.abs(insideBlock.z - 26) >= 17.8);
});

test('Free-steer 3D drive mode turns heading and moves along XZ plane rather than straight drag only', () => {
  const setup = createDefaultSetup(VEHICLES[0]);
  const params = resolveSetupParams(setup);
  let sim = createInitialSimState(params);

  const inputs: SimInputs = {
    throttle: 1,
    brake: 0,
    rearBrake: 0,
    clutch: 0,
    leanBack: false,
    steer: -1, // turn left
  };

  for (let i = 0; i < 120; i++) {
    sim = stepSimulation(sim, params, inputs, 1 / 60, true, undefined, true);
  }

  assert.ok(sim.worldHeadingRad > 0.4, `Expected left turn heading > 0.4 rad, got ${sim.worldHeadingRad}`);
  assert.ok(sim.leanAngleRad < -0.1, `Expected negative left lean angle, got ${sim.leanAngleRad}`);
  assert.ok(sim.worldZ < -0.5, `Expected travel toward -Z on left turn, got ${sim.worldZ}`);
});
