import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUNDLED_EXHAUST_AUDIO,
  computeSampleDynamics,
  computeSamplePlaybackRate,
  evaluatePreviewEnvelope,
  EXHAUST_SOUND_PROFILES,
  getExhaustSoundProfile,
} from './engineSound';
import { analyzeAudioSamples } from './customSoundStore';

test('Tecnigas Next R and Stage6 Pro Replica deliver wide-band 2-stroke punch without tinny choking', () => {
  const s6 = getExhaustSoundProfile('ex-stage6-pro');
  const stock = getExhaustSoundProfile('ex-stock');
  const nextR = getExhaustSoundProfile('ex-tecnigas-nextr');

  assert.equal(s6.pulseSharpness > 0.8, true);
  assert.equal(nextR.subGain > s6.subGain, true);
  assert.ok(nextR.bodyQ <= 1.05 && s6.bodyQ <= 1.05);

  const highBody = s6.bodyBaseHz + s6.bodySweepHz;
  const highRing = s6.ringBaseHz + s6.ringSweepHz;
  const highStinger = s6.stingerBaseHz + s6.stingerSweepHz;

  assert.ok(highBody >= 1250 && highBody <= 1450, `Expected MK2 body peak ~1365Hz, got ${highBody}`);
  assert.ok(highRing >= 2250 && highRing <= 2550, `Expected MK2 ring peak ~2420Hz, got ${highRing}`);
  assert.ok(highStinger >= 3450 && highStinger <= 3800, `Expected MK2 stinger peak ~3580Hz, got ${highStinger}`);
  assert.ok(s6.mufflerCutoffHz + s6.mufflerSweepHz >= 5000);
  assert.ok(s6.overrunPop > stock.overrunPop);
});

test('Yasuni R, Yasuni C21, and 2Fast profiles match measured spectral characters', () => {
  const ids = Object.keys(EXHAUST_SOUND_PROFILES);
  assert.deepEqual(ids, [
    'ex-stock',
    'ex-tecnigas-nextr',
    'ex-stage6-pro',
    'ex-yasuni-r',
    'ex-yasuni-c21',
    'ex-roost-2fast',
  ]);

  const yasuniR = EXHAUST_SOUND_PROFILES['ex-yasuni-r'];
  const c21 = EXHAUST_SOUND_PROFILES['ex-yasuni-c21'];
  const twoFast = EXHAUST_SOUND_PROFILES['ex-roost-2fast'];
  const stage6 = EXHAUST_SOUND_PROFILES['ex-stage6-pro'];

  // Yasuni R: deepest, warmest sub & mid brap with rounded muffler cutoff
  assert.ok(yasuniR.bodyBaseHz < stage6.bodyBaseHz);
  assert.ok(yasuniR.subGain > stage6.subGain);
  assert.ok(yasuniR.mufflerCutoffHz + yasuniR.mufflerSweepHz < stage6.mufflerCutoffHz);

  // Yasuni C21: piercing ~2.65 kHz stinger resonance & focused top rolloff
  const c21StingerPeak = c21.stingerBaseHz + c21.stingerSweepHz;
  assert.ok(c21StingerPeak >= 2450 && c21StingerPeak <= 2800, `Expected C21 ping ~2650Hz, got ${c21StingerPeak}`);
  assert.ok(c21.stingerQ >= 4.8);

  // 2Fast: widest upper opening (>7kHz sweep) + highest drive & overrun crackle
  assert.ok(twoFast.mufflerCutoffHz + twoFast.mufflerSweepHz > c21.mufflerCutoffHz + c21.mufflerSweepHz);
  assert.ok(twoFast.drive > c21.drive);
  assert.ok(twoFast.overrunPop > yasuniR.overrunPop);
});

test('evaluatePreviewEnvelope sweeps smoothly from idle to peak RPM and chops throttle cleanly', () => {
  const idle = evaluatePreviewEnvelope(0, 1750, 10500);
  const peak = evaluatePreviewEnvelope(0.35, 1750, 10500);
  const drop = evaluatePreviewEnvelope(0.7, 1750, 10500);
  const end = evaluatePreviewEnvelope(1, 1750, 10500);

  assert.equal(idle.rpm, 1750);
  assert.equal(idle.throttle, 1);
  assert.ok(peak.rpm > 9500);
  assert.equal(drop.throttle, 0);
  assert.ok(drop.rpm < peak.rpm);
  assert.equal(end.rpm, 1750);
  assert.equal(end.throttle, 0);
});

test('Clean direct-video exhausts (Stage6 Pro Replica, Yasuni R, Yasuni C21, 2Fast) bundle real MP3 loop and preview clips on disk', () => {
  const expectedIds = [
    'ex-stage6-pro',
    'ex-yasuni-r',
    'ex-yasuni-c21',
    'ex-roost-2fast',
  ];
  assert.deepEqual(Object.keys(BUNDLED_EXHAUST_AUDIO), expectedIds);

  const publicDir = path.resolve(process.cwd(), 'public');
  for (const id of expectedIds) {
    const entry = BUNDLED_EXHAUST_AUDIO[id];
    const loopPath = path.join(publicDir, entry.loopUrl.replace(/^\//, ''));
    const previewPath = path.join(publicDir, entry.previewUrl.replace(/^\//, ''));
    assert.ok(fs.existsSync(loopPath), `Missing loop MP3 for ${id}: ${loopPath}`);
    assert.ok(fs.existsSync(previewPath), `Missing preview MP3 for ${id}: ${previewPath}`);
    assert.ok(fs.statSync(loopPath).size > 15000, `Loop MP3 too small for ${id}`);
    assert.ok(fs.statSync(previewPath).size > 30000, `Preview MP3 too small for ${id}`);
  }
});

test('computeSamplePlaybackRate and computeSampleDynamics deliver unmistakable idle-to-WOT aggressiveness without high-pitch screech', () => {
  const idleRate = computeSamplePlaybackRate(0, 0, 0.96);
  const cruiseRate = computeSamplePlaybackRate(0.5, 0.5, 0.96);
  const topRate = computeSamplePlaybackRate(1, 1, 0.96);

  assert.ok(idleRate >= 0.88 && idleRate <= 0.96, `Expected 1:1 calm idle rate, got ${idleRate}`);
  assert.ok(cruiseRate > idleRate && topRate > cruiseRate);
  assert.ok(topRate <= 2.45);

  const stage6Top = computeSampleDynamics(1, 1, 1, 0.9, 1.62, 6200);
  assert.ok(stage6Top.playbackRate <= 1.62);
  assert.ok(stage6Top.lowpassHz <= 6200);

  const idleDyn = computeSampleDynamics(0, 0, 0, 0.96);
  const halfDyn = computeSampleDynamics(0.45, 0.5, 0.4, 0.96);
  const wotDyn = computeSampleDynamics(1, 1, 1, 0.96);

  assert.ok(wotDyn.driveGain > halfDyn.driveGain * 1.25 && halfDyn.driveGain > idleDyn.driveGain);
  assert.ok(wotDyn.barkGainDb >= 8 && idleDyn.barkGainDb === 0);
  assert.ok(wotDyn.lowpassHz > idleDyn.lowpassHz * 4);
  assert.ok(wotDyn.engineLevel > idleDyn.engineLevel * 2);
  assert.ok(wotDyn.intakeNoiseLevel > idleDyn.intakeNoiseLevel * 5);
});

test('analyzeAudioSamples detects low-idle vs high-rev uploaded recordings and scales idleRateAnchor automatically', () => {
  const sr = 24000;
  const len = Math.round(sr * 0.4);
  const lowPulse = new Float32Array(len);
  const highRev = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    lowPulse[i] = Math.sin(2 * Math.PI * 42 * t) * 0.8;
    highRev[i] = Math.sin(2 * Math.PI * 124 * t) * 0.8;
  }

  const lowMeta = analyzeAudioSamples(lowPulse, sr);
  const highMeta = analyzeAudioSamples(highRev, sr);

  assert.ok(lowMeta.estimatedBaseHz >= 38 && lowMeta.estimatedBaseHz <= 50, `Expected ~42Hz, got ${lowMeta.estimatedBaseHz}`);
  assert.ok(highMeta.estimatedBaseHz >= 110 && highMeta.estimatedBaseHz <= 145, `Expected ~124Hz, got ${highMeta.estimatedBaseHz}`);
  assert.ok(lowMeta.idleRateAnchor > highMeta.idleRateAnchor);
  assert.ok(highMeta.idleRateAnchor >= 0.76 && highMeta.idleRateAnchor <= 0.98);
});
