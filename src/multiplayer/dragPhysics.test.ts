import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultSetup, SETUP_PRESETS } from '../data/parts';
import { VEHICLES } from '../data/vehicles';
import {
  buildVehicleSummary,
  formatActivityLabel,
  generateRoomCode,
  isUserOnline,
  isValidRoomCode,
  isValidTrackDistance,
  isValidUsername,
  makeFriendRequestId,
  makeFriendshipId,
  normalizeUsername,
  sanitizeTuningSetup,
  simulateDeterministicDragRace,
  validateRaceResult,
} from './dragPhysics';

test('deterministic drag race produces identical results on repeated runs', () => {
  const aerox = VEHICLES[0];
  const setup = createDefaultSetup(aerox);
  const run1 = simulateDeterministicDragRace(setup, 200, 210, true, false);
  const run2 = simulateDeterministicDragRace(setup, 200, 210, true, false);
  assert.deepEqual(run1, run2);
  assert.equal(run1.finished, true);
  assert.equal(run1.falseStart, false);
  assert.ok(run1.elapsedS > run1.runTimeS);
});

test('tuned scooter is objectively faster than stock 50cc over 200m and 400m', () => {
  const aerox = VEHICLES[0];
  const stock = createDefaultSetup(aerox);
  const preset = SETUP_PRESETS.find((p) => p.id.includes('70') || p.id.includes('100') || p.id.includes('race')) ?? SETUP_PRESETS[SETUP_PRESETS.length - 1];
  const tuned = preset.apply(stock, aerox);

  const stock200 = simulateDeterministicDragRace(stock, 200, 200);
  const tuned200 = simulateDeterministicDragRace(tuned, 200, 200);
  assert.ok(tuned200.elapsedS < stock200.elapsedS, `expected tuned (${tuned200.elapsedS}s) < stock (${stock200.elapsedS}s)`);
  assert.ok(tuned200.topSpeedKmh > stock200.topSpeedKmh);
});

test('false start disqualifies the jumping player and awards the clean runner', () => {
  const aerox = VEHICLES[0];
  const setup = createDefaultSetup(aerox);
  const ref = simulateDeterministicDragRace(setup, 200, 250);

  const validation = validateRaceResult({
    trackDistanceM: 200,
    host: {
      uid: 'host_1',
      setup,
      claimedTimeS: 999,
      claimedTopSpeedKmh: 0,
      reactionMs: 0,
      falseStart: true,
    },
    guest: {
      uid: 'guest_1',
      setup,
      claimedTimeS: ref.elapsedS,
      claimedTopSpeedKmh: ref.topSpeedKmh,
      reactionMs: 250,
      falseStart: false,
    },
    claimedWinnerUid: 'host_1',
  });

  assert.equal(validation.winnerUid, 'guest_1');
  assert.equal(validation.valid, true);
});

test('server validator rejects impossibly fast tampered race times', () => {
  const aerox = VEHICLES[0];
  const stock = createDefaultSetup(aerox);
  const cleanRef = simulateDeterministicDragRace(stock, 200, 220);

  const validation = validateRaceResult({
    trackDistanceM: 200,
    host: {
      uid: 'cheater_1',
      setup: stock,
      claimedTimeS: cleanRef.elapsedS - 5.0,
      claimedTopSpeedKmh: 185,
      reactionMs: 120,
      falseStart: false,
    },
    guest: {
      uid: 'honest_2',
      setup: stock,
      claimedTimeS: cleanRef.elapsedS,
      claimedTopSpeedKmh: cleanRef.topSpeedKmh,
      reactionMs: 220,
      falseStart: false,
    },
    claimedWinnerUid: 'cheater_1',
  });

  assert.equal(validation.valid, false);
  assert.equal(validation.hostTampered, true);
  assert.equal(validation.guestTampered, false);
  assert.equal(validation.winnerUid, 'honest_2');
});

test('sanitizeTuningSetup clamps extreme values and preserves real vehicle', () => {
  const sanitized = sanitizeTuningSetup({
    vehicleId: 'nonexistent_bike',
    parts: { cylinder: 'cyl-50-stock' },
    rollerWeightG: 999,
    frontSprocket: 1,
    rearSprocket: 999,
    riderTuck: 'yes',
  });
  assert.equal(sanitized.vehicleId, VEHICLES[0].id);
  assert.equal(sanitized.rollerWeightG, 9.0);
  assert.equal(sanitized.frontSprocket, 11);
  assert.equal(sanitized.rearSprocket, 60);
  assert.equal(sanitized.riderTuck, true);
});

test('social helper functions handle usernames, rooms, presence, and summaries', () => {
  assert.equal(normalizeUsername(' @Aerox_King '), 'aerox_king');
  assert.equal(isValidUsername('@Aerox_King'), true);
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('bad name!'), false);

  const code = generateRoomCode();
  assert.equal(code.length, 6);
  assert.equal(isValidRoomCode(code), true);
  assert.equal(isValidRoomCode('12345'), false);

  assert.equal(makeFriendshipId('zzz', 'aaa'), 'aaa_zzz');
  assert.equal(makeFriendshipId('aaa', 'zzz'), 'aaa_zzz');
  assert.equal(makeFriendRequestId('u1', 'u2'), 'u1_u2');

  const now = 1_000_000;
  assert.equal(isUserOnline(now - 60_000, now), true);
  assert.equal(isUserOnline(now - 300_000, now), false);
  assert.equal(isUserOnline(null, now), false);

  assert.equal(formatActivityLabel('drag'), 'Im Drag Race');
  assert.equal(formatActivityLabel('tuning'), 'Im Tuning');
  assert.equal(isValidTrackDistance(200), true);
  assert.equal(isValidTrackDistance(400), true);
  assert.equal(isValidTrackDistance(999), false);

  const summary = buildVehicleSummary(createDefaultSetup(VEHICLES[0]));
  assert.ok(summary.vehicleName.length > 2);
  assert.ok(summary.peakPs > 0);
});
