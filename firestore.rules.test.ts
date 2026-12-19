import assert from 'node:assert/strict';
import test from 'node:test';

/**
 * Unit specification verifying the Dirty Dozen invariants mirrored by firestore.rules.
 * NOTE: Full live emulator rule execution requires @firebase/rules-unit-testing + Java emulator.
 */

const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

interface GlobalStatsPayload {
  totalUsers: unknown;
  lastDeviceId: unknown;
  updatedAt: unknown;
  [extra: string]: unknown;
}

interface DevicePayload {
  id: unknown;
  createdAt: unknown;
  [extra: string]: unknown;
}

function canUpdateStats(
  statId: string,
  existing: { totalUsers: number; lastDeviceId: string; updatedAt: string },
  incoming: GlobalStatsPayload,
  nowToken: string,
  deviceExistsBefore: boolean,
  deviceExistsAfter: boolean
): boolean {
  if (statId !== 'global') return false;
  const keys = Object.keys(incoming);
  if (!keys.every((k) => ['totalUsers', 'lastDeviceId', 'updatedAt'].includes(k))) return false;
  if (!['totalUsers', 'lastDeviceId', 'updatedAt'].every((k) => k in incoming)) return false;
  if (typeof incoming.totalUsers !== 'number' || !Number.isInteger(incoming.totalUsers)) return false;
  if (incoming.totalUsers < 1 || incoming.totalUsers > 100_000_000) return false;
  if (typeof incoming.lastDeviceId !== 'string' || !DEVICE_ID_RE.test(incoming.lastDeviceId)) return false;
  if (incoming.updatedAt !== nowToken) return false;
  if (incoming.totalUsers !== existing.totalUsers + 1) return false;
  if (deviceExistsBefore || !deviceExistsAfter) return false;
  return true;
}

function canCreateDevice(
  deviceId: string,
  incoming: DevicePayload,
  nowToken: string,
  deviceExistsBefore: boolean,
  statsAfter: { totalUsers: number; lastDeviceId: string } | null,
  statsBefore: { totalUsers: number } | null
): boolean {
  if (!DEVICE_ID_RE.test(deviceId)) return false;
  const keys = Object.keys(incoming);
  if (keys.length !== 2 || !('id' in incoming) || !('createdAt' in incoming)) return false;
  if (incoming.id !== deviceId || incoming.createdAt !== nowToken) return false;
  if (deviceExistsBefore || !statsAfter || statsAfter.lastDeviceId !== deviceId) return false;
  if (!statsBefore) return statsAfter.totalUsers === 1;
  return statsAfter.totalUsers === statsBefore.totalUsers + 1;
}

test('accepts valid atomic +1 increment with new device sentinel', () => {
  const now = 'SERVER_TIME';
  const existing = { totalUsers: 5, lastDeviceId: 'prev-device-11', updatedAt: 'OLD' };
  const incoming = { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: now };
  assert.equal(canUpdateStats('global', existing, incoming, now, false, true), true);
  assert.equal(canCreateDevice('new-device-22', { id: 'new-device-22', createdAt: now }, now, false, incoming, existing), true);
});

test('rejects Dirty Dozen adversarial payloads', () => {
  const now = 'SERVER_TIME';
  const existing = { totalUsers: 5, lastDeviceId: 'prev-device-11', updatedAt: 'OLD' };
  // 1. +100 jump
  assert.equal(canUpdateStats('global', existing, { totalUsers: 105, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, true), false);
  // 2. Decrement
  assert.equal(canUpdateStats('global', existing, { totalUsers: 4, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, true), false);
  // 3. Missing atomic device sentinel
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, false), false);
  // 4. Replay existing deviceId
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'prev-device-11', updatedAt: now }, now, true, true), false);
  // 5. Shadow field
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: now, admin: true }, now, false, true), false);
  // 6. Spoofed timestamp
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: '2020-01-01T00:00:00Z' }, now, false, true), false);
  // 7. Arbitrary statId
  assert.equal(canUpdateStats('fake', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, true), false);
  // 8. Oversized lastDeviceId (value poisoning)
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'a'.repeat(1500), updatedAt: now }, now, false, true), false);
  // 9. Extra field on device create
  assert.equal(canCreateDevice('new-device-22', { id: 'new-device-22', createdAt: now, extra: true }, now, false, { totalUsers: 6, lastDeviceId: 'new-device-22' }, existing), false);
  // 10. Device id mismatch
  assert.equal(canCreateDevice('new-device-22', { id: 'other-device-99', createdAt: now }, now, false, { totalUsers: 6, lastDeviceId: 'new-device-22' }, existing), false);
});
