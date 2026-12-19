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
