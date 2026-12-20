import assert from 'node:assert/strict';
import test from 'node:test';

/**
 * Unit specification verifying the Dirty Dozen invariants mirrored by firestore.rules.
 * NOTE: Full live emulator rule execution requires @firebase/rules-unit-testing + Java emulator.
 */

const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const ROOM_CODE_RE = /^[A-Z0-9]{6}$/;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,18}$/;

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

function canCreateFriendRequest(
  callerUid: string,
  verified: boolean,
  reqId: string,
  incoming: { fromUid: string; toUid: string; status: string; fromUsername: string; toUsername: string; createdAt: string; updatedAt: string },
  nowToken: string
): boolean {
  if (!verified) return false;
  if (incoming.fromUid !== callerUid) return false;
  if (incoming.fromUid === incoming.toUid) return false;
  if (reqId !== `${incoming.fromUid}_${incoming.toUid}`) return false;
  if (incoming.status !== 'pending') return false;
  if (!USERNAME_RE.test(incoming.fromUsername) || !USERNAME_RE.test(incoming.toUsername)) return false;
  if (incoming.createdAt !== nowToken || incoming.updatedAt !== nowToken) return false;
  return true;
}

function canUpdateFriendRequest(
  callerUid: string,
  verified: boolean,
  existing: { fromUid: string; toUid: string; status: string },
  nextStatus: string
): boolean {
  if (!verified) return false;
  if (existing.status !== 'pending') return false;
  if (callerUid === existing.toUid) return nextStatus === 'accepted' || nextStatus === 'declined';
  if (callerUid === existing.fromUid) return nextStatus === 'declined';
  return false;
}

function canJoinRaceRoom(
  callerUid: string,
  verified: boolean,
  roomCode: string,
  existing: { hostUid: string; guestUid: string; status: string; participants: string[] },
  incomingGuestUid: string,
  incomingParticipants: string[]
): boolean {
  if (!verified || !ROOM_CODE_RE.test(roomCode)) return false;
  if (existing.guestUid !== '' || existing.status !== 'waiting') return false;
  if (callerUid === existing.hostUid || incomingGuestUid !== callerUid) return false;
  return incomingParticipants.length === 2 && incomingParticipants.includes(existing.hostUid) && incomingParticipants.includes(callerUid);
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
  assert.equal(canUpdateStats('global', existing, { totalUsers: 105, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, true), false);
  assert.equal(canUpdateStats('global', existing, { totalUsers: 4, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, true), false);
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, false), false);
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'prev-device-11', updatedAt: now }, now, true, true), false);
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: now, admin: true }, now, false, true), false);
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: '2020-01-01T00:00:00Z' }, now, false, true), false);
  assert.equal(canUpdateStats('fake', existing, { totalUsers: 6, lastDeviceId: 'new-device-22', updatedAt: now }, now, false, true), false);
  assert.equal(canUpdateStats('global', existing, { totalUsers: 6, lastDeviceId: 'a'.repeat(1500), updatedAt: now }, now, false, true), false);
  assert.equal(canCreateDevice('new-device-22', { id: 'new-device-22', createdAt: now, extra: true }, now, false, { totalUsers: 6, lastDeviceId: 'new-device-22' }, existing), false);
  assert.equal(canCreateDevice('new-device-22', { id: 'other-device-99', createdAt: now }, now, false, { totalUsers: 6, lastDeviceId: 'new-device-22' }, existing), false);
});

test('enforces social friend request invariants (no self-request, no sender self-accept, terminal state lock)', () => {
  const now = 'SERVER_TIME';
  const req = {
    fromUid: 'alice123',
    toUid: 'bob456',
    status: 'pending',
    fromUsername: 'Alice_99',
    toUsername: 'Bob_SLX',
    createdAt: now,
    updatedAt: now,
  };
  assert.equal(canCreateFriendRequest('alice123', true, 'alice123_bob456', req, now), true);
  assert.equal(canCreateFriendRequest('alice123', false, 'alice123_bob456', req, now), false);
  assert.equal(canCreateFriendRequest('mallory', true, 'alice123_bob456', req, now), false);
  assert.equal(canCreateFriendRequest('alice123', true, 'alice123_alice123', { ...req, toUid: 'alice123' }, now), false);
  assert.equal(canCreateFriendRequest('alice123', true, 'alice123_bob456', { ...req, status: 'accepted' }, now), false);

  assert.equal(canUpdateFriendRequest('bob456', true, req, 'accepted'), true);
  assert.equal(canUpdateFriendRequest('alice123', true, req, 'accepted'), false);
  assert.equal(canUpdateFriendRequest('alice123', true, req, 'declined'), true);
  assert.equal(canUpdateFriendRequest('mallory', true, req, 'accepted'), false);
  assert.equal(canUpdateFriendRequest('bob456', true, { ...req, status: 'accepted' }, 'declined'), false);
});

test('enforces drag race room join invariants (6-char code, open slot, no host self-join)', () => {
  const room = { hostUid: 'host1', guestUid: '', status: 'waiting', participants: ['host1'] };
  assert.equal(canJoinRaceRoom('guest2', true, 'SLX7K9', room, 'guest2', ['host1', 'guest2']), true);
  assert.equal(canJoinRaceRoom('host1', true, 'SLX7K9', room, 'host1', ['host1', 'host1']), false);
  assert.equal(canJoinRaceRoom('guest2', false, 'SLX7K9', room, 'guest2', ['host1', 'guest2']), false);
  assert.equal(canJoinRaceRoom('guest2', true, 'BAD', room, 'guest2', ['host1', 'guest2']), false);
  assert.equal(canJoinRaceRoom('guest3', true, 'SLX7K9', { ...room, guestUid: 'guest2', participants: ['host1', 'guest2'] }, 'guest3', ['host1', 'guest3']), false);
  assert.equal(canJoinRaceRoom('guest2', true, 'SLX7K9', { ...room, status: 'racing' }, 'guest2', ['host1', 'guest2']), false);
});
