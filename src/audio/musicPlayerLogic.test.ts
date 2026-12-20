import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSeekSeconds,
  formatTimeMMSS,
  getNextTrackIndex,
  parseAudioFileName,
} from './musicPlayerLogic';

test('formatTimeMMSS formats minutes and padded seconds cleanly', () => {
  assert.equal(formatTimeMMSS(0), '0:00');
  assert.equal(formatTimeMMSS(-5), '0:00');
  assert.equal(formatTimeMMSS(9.8), '0:09');
  assert.equal(formatTimeMMSS(65), '1:05');
  assert.equal(formatTimeMMSS(218), '3:38');
});

test('clampSeekSeconds clamps seek positions to valid track range', () => {
  assert.equal(clampSeekSeconds(-10, 180), 0);
  assert.equal(clampSeekSeconds(75.5, 180), 75.5);
  assert.equal(clampSeekSeconds(240, 180), 180);
  assert.equal(clampSeekSeconds(30, 0), 0);
});

test('parseAudioFileName extracts artist and title when dash separator exists', () => {
  assert.deepEqual(parseAudioFileName('Bonez MC - 187_Scooter_Mix.mp3'), {
    artist: 'Bonez MC',
    title: '187 Scooter Mix',
  });
  assert.deepEqual(parseAudioFileName('Night_Ride_Beat.wav'), {
    artist: 'Eigene MP3',
    title: 'Night Ride Beat',
  });
});

test('getNextTrackIndex wraps forward and backward safely', () => {
  assert.equal(getNextTrackIndex(0, 3, 1), 1);
  assert.equal(getNextTrackIndex(2, 3, 1), 0);
  assert.equal(getNextTrackIndex(0, 3, -1), 2);
  assert.equal(getNextTrackIndex(0, 0, 1), -1);
});
