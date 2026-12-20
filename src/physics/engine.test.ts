import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSetup, SETUP_PRESETS } from '../data/parts';
import { getVehicleById } from '../data/vehicles';
import {
  computeSetupMetrics,
  createInitialSimState,
  kwToPs,
  msToKmh,
  psToKw,
  resolveSetupParams,
  stepSimulation,
} from './engine';

function buildPreset(vehicleId: string, presetId: string) {
  const vehicle = getVehicleById(vehicleId);
  const preset = SETUP_PRESETS.find((p) => p.id === presetId)!;
  return preset.apply(createDefaultSetup(vehicle), vehicle);
}

function simulateRun(vehicleId: string, presetId: string, durationS: number, leanBack = false) {
  const setup = buildPreset(vehicleId, presetId);
  const params = resolveSetupParams(setup);
  const metrics = computeSetupMetrics(setup);
  let state = createInitialSimState(params);
  const dt = 0.02;
  const steps = Math.round(durationS / dt);
  const rpmSamples: number[] = [];
  for (let i = 0; i < steps; i++) {
    state = stepSimulation(
      state,
      params,
      { throttle: 1, brake: 0, rearBrake: 0, clutch: 0, leanBack, steer: 0 },
      dt,
      true
    );
    rpmSamples.push(state.rpm);
  }
  return { state, metrics, params, rpmSamples };
}

test('PS <-> kW and m/s <-> km/h exact conversions', () => {
  const kw = psToKw(100);
  assert.ok(Math.abs(kw - 73.549875) < 0.001, `Expected 73.55 kW, got ${kw}`);
  assert.ok(Math.abs(kwToPs(kw) - 100) < 0.0001);
  assert.equal(msToKmh(10), 36);
});

test('Power and acceleration strictly increase across all 5 tuning tiers', () => {
  const tiers = ['stock_50', 'sport_50', 'sport_70', 'racing_70', 'racing_80', 'twofast_100'];
  const results = tiers.map((id) => ({
    id,
    ...simulateRun('yamaha-aerox-2008', id, 28),
  }));

  for (let i = 1; i < results.length; i++) {
    const prev = results[i - 1];
    const curr = results[i];
    assert.ok(
      curr.metrics.peakPs > prev.metrics.peakPs,
      `${curr.id} peakPs (${curr.metrics.peakPs.toFixed(1)}) should beat ${prev.id} (${prev.metrics.peakPs.toFixed(1)})`
    );
    assert.ok(
      curr.metrics.theoreticalTopSpeedKmh > prev.metrics.theoreticalTopSpeedKmh,
      `${curr.id} Vmax (${curr.metrics.theoreticalTopSpeedKmh.toFixed(1)}) should beat ${prev.id} (${prev.metrics.theoreticalTopSpeedKmh.toFixed(1)})`
    );
    assert.ok(
      (curr.state.quarterMileS ?? 99) < (prev.state.quarterMileS ?? 99),
      `${curr.id} 1/4-mile (${curr.state.quarterMileS?.toFixed(2)}s) should be faster than ${prev.id} (${prev.state.quarterMileS?.toFixed(2)}s)`
    );
  }
});

test('Simulated top speed matches calculated theoretical top speed (no 130 vs 70 km/h bug)', () => {
  for (const tier of ['stock_50', 'sport_50', 'racing_70', 'racing_80', 'twofast_100']) {
    const { state, metrics } = simulateRun('yamaha-aerox-2008', tier, 40);
    const drivenKmh = msToKmh(state.speedMs);
    const diff = Math.abs(drivenKmh - metrics.theoreticalTopSpeedKmh);
    assert.ok(
      diff <= 4.5,
      `${tier}: theoretical ${metrics.theoreticalTopSpeedKmh.toFixed(1)} km/h vs driven ${drivenKmh.toFixed(1)} km/h (diff ${diff.toFixed(1)})`
    );
  }

  // Explicitly verify 100cc TwoFast reaches high power & realistic high top speed
  const tf = simulateRun('yamaha-aerox-2008', 'twofast_100', 40);
  assert.ok(tf.metrics.peakPs >= 29, `Expected >= 29 PS on TwoFast, got ${tf.metrics.peakPs}`);
  assert.ok(msToKmh(tf.state.speedMs) >= 125, `Expected >= 125 km/h on TwoFast, got ${msToKmh(tf.state.speedMs)}`);
});

test('Manual moped simulates discrete gear shifts with RPM drop', () => {
  const { state, rpmSamples } = simulateRun('derbi-senda-drd-2009', 'racing_70', 12);
  assert.ok(state.gear >= 4, `Expected manual moped to reach gear 4+, got ${state.gear}`);

  let drops = 0;
  for (let i = 1; i < rpmSamples.length; i++) {
    if (rpmSamples[i] < rpmSamples[i - 1] - 300) {
      drops++;
    }
  }
  assert.ok(drops >= 2, `Expected multiple RPM drops during manual upshifts, saw ${drops}`);
});

test('Wheelie physics: original 50cc stays planted, 100cc TwoFast lifts cleanly with leanBack', () => {
  const stock = simulateRun('yamaha-aerox-2008', 'stock_50', 4, false);
  assert.ok(stock.state.peakWheelieDeg < 3, `Original 50cc should not auto-wheelie (${stock.state.peakWheelieDeg.toFixed(1)}°)`);

  const twoFast = simulateRun('yamaha-aerox-2008', 'twofast_100', 3.5, true);
  assert.ok(
    twoFast.state.peakWheelieDeg > stock.state.peakWheelieDeg + 10,
    `100cc TwoFast wheelie (${twoFast.state.peakWheelieDeg.toFixed(1)}°) should vastly exceed stock (${stock.state.peakWheelieDeg.toFixed(1)}°)`
  );
});

test('Wheelie risk/reward: clean landing banks cash with multiplier, holding too far crashes', () => {
  const setup = buildPreset('yamaha-aerox-2008', 'twofast_100');
  const params = resolveSetupParams(setup);

  // Clean wheelie into balance point (~45 deg) + drop nose via brake -> banks cash > 0
  let s = createInitialSimState(params);
  let totalBanked = 0;
  let sawMultiplier = 1;
  for (let i = 0; i < 90; i++) {
    s = stepSimulation(s, params, { throttle: 1, brake: 0, rearBrake: 0, clutch: 0, leanBack: true, steer: 0 }, 0.02, true);
    if (s.comboMultiplier > sawMultiplier) sawMultiplier = s.comboMultiplier;
    totalBanked += s.bankedCashDelta;
    if (s.wheelieAngleRad * 180 / Math.PI > 45) break;
  }
  for (let i = 0; i < 120; i++) {
    s = stepSimulation(s, params, { throttle: 0, brake: 0, rearBrake: 1, clutch: 0, leanBack: false, steer: 0 }, 0.02, true);
    totalBanked += s.bankedCashDelta;
  }
  assert.ok(s.crashed === false, 'Dropping front wheel cleanly should not crash');
  assert.ok(sawMultiplier >= 1.5, `Expected multiplier >= 1.5x, got ${sawMultiplier}`);
  assert.ok(totalBanked > 0, `Expected positive banked cash on clean landing, got ${totalBanked}`);

  // Holding full gas + leanBack relentlessly -> tips past 74 deg & crashes
  let c = createInitialSimState(params);
  for (let i = 0; i < 350; i++) {
    c = stepSimulation(c, params, { throttle: 1, brake: 0, rearBrake: 0, clutch: 0, leanBack: true, steer: 0 }, 0.02, true);
    if (c.crashed) break;
  }
  assert.equal(c.crashed, true, 'Holding full gas + leanBack past balance point must tip over and crash');
  assert.equal(c.pendingCash, 0, 'Crashing must clear unbanked combo cash');
});

test('Mod settings: PIN verification, wheelieControl anti-loop prevents crash, power & cash boosts apply', async () => {
  const { DEFAULT_MOD_SETTINGS, verifyModCode } = await import('../types/mods');
  assert.equal(verifyModCode('190708'), true);
  assert.equal(verifyModCode(' 190708 '), true);
  assert.equal(verifyModCode('000000'), false);

  const setup = buildPreset('yamaha-aerox-2008', 'twofast_100');
  const params = resolveSetupParams(setup);

  // Anti-loop enabled at 50 deg: holding full gas + leanBack relentlessly must NOT crash
  let controlled = createInitialSimState(params);
  for (let i = 0; i < 350; i++) {
    controlled = stepSimulation(
      controlled,
      params,
      { throttle: 1, brake: 0, rearBrake: 0, clutch: 0, leanBack: true, steer: 0 },
      0.02,
      true,
      { ...DEFAULT_MOD_SETTINGS, wheelieControl: true, wheelieTargetDeg: 50, cashBoostMult: 5 }
    );
  }
  assert.equal(controlled.crashed, false, 'wheelieControl must prevent tipping over');
  assert.ok(
    controlled.peakWheelieDeg <= 56 && controlled.peakWheelieDeg >= 30,
    `Expected controlled peak wheelie near 50°, got ${controlled.peakWheelieDeg.toFixed(1)}°`
  );

  // Power boost accelerates noticeably faster than default 1.0x
  let base = createInitialSimState(params);
  let boosted = createInitialSimState(params);
  for (let i = 0; i < 100; i++) {
    base = stepSimulation(base, params, { throttle: 1, brake: 0, rearBrake: 0, clutch: 0, leanBack: false, steer: 0 }, 0.02, true);
    boosted = stepSimulation(
      boosted,
      params,
      { throttle: 1, brake: 0, rearBrake: 0, clutch: 0, leanBack: false, steer: 0 },
      0.02,
      true,
      { ...DEFAULT_MOD_SETTINGS, powerBoostMult: 2.5 }
    );
  }
  assert.ok(
    boosted.speedMs > base.speedMs * 1.25,
    `Expected boosted speed (${msToKmh(boosted.speedMs).toFixed(1)}) > 1.25x base (${msToKmh(base.speedMs).toFixed(1)})`
  );
});

test('Dynamic suspension load transfer, rotor heating, and cornering slip', () => {
  const setup = buildPreset('yamaha-aerox-50-2008', 'racing_70');
  const params = resolveSetupParams(setup);
  let state = createInitialSimState(params);

  // 1. Hard acceleration compresses rear shock (shockSquatM > 0)
  for (let i = 0; i < 80; i++) {
    state = stepSimulation(
      state,
      params,
      { throttle: 1, brake: 0, rearBrake: 0, clutch: 0, leanBack: false, steer: 0 },
      0.02
    );
  }
  assert.ok(state.shockSquatM > 0.005, `Expected shock squat under launch, got ${state.shockSquatM}m`);
  assert.ok(state.forkCompressionM < 0.002, `Expected no fork compression under launch`);

  // 2. Hard braking from speed compresses front forks and heats the front brake rotor
  let peakForkComp = 0;
  let peakRotorHeat = 0;
  for (let i = 0; i < 40; i++) {
    state = stepSimulation(
      state,
      params,
      { throttle: 0, brake: 1, rearBrake: 0.5, clutch: 0, leanBack: false, steer: 0 },
      0.02
    );
    if (state.forkCompressionM > peakForkComp) peakForkComp = state.forkCompressionM;
    if (state.brakeRotorHeat > peakRotorHeat) peakRotorHeat = state.brakeRotorHeat;
  }
  assert.ok(peakForkComp > 0.01, `Expected peak fork compression under braking, got ${peakForkComp}m`);
  assert.ok(peakRotorHeat > 0.03, `Expected brake rotor heat under braking, got ${peakRotorHeat}`);

  // 3. High-speed cornering induces progressive lateral slip
  let cornerState = createInitialSimState(params);
  cornerState.speedMs = 20; // 72 km/h
  for (let i = 0; i < 30; i++) {
    cornerState = stepSimulation(
      cornerState,
      params,
      { throttle: 0.5, brake: 0, rearBrake: 0, clutch: 0, leanBack: false, steer: 0.8 },
      0.02,
      true,
      undefined,
      true // freeSteer
    );
  }
  assert.ok(Math.abs(cornerState.leanAngleRad) > 0.2, `Expected realistic lean angle in corners`);
  assert.ok(Math.abs(cornerState.slipAngleRad) > 0.01, `Expected subtle progressive tire slip angle in corners`);
});

