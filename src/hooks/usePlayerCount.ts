import { useEffect, useState } from 'react';
import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

const DEVICE_ID_KEY = 'slx_device_id_v1';
const DEVICE_REGISTERED_KEY = 'slx_device_registered_v1';
const DEVICE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const STATS_PATH = 'stats/global';

let inFlightRegistration: Promise<void> | null = null;

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 12);
  const ts = Date.now().toString(36);
  return `slx-${ts}-${rand}`.slice(0, 64);
}

function getOrCreateDeviceId(): string | null {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && DEVICE_ID_PATTERN.test(existing)) {
      return existing;
    }
    const fresh = generateDeviceId();
    if (!DEVICE_ID_PATTERN.test(fresh)) return null;
    window.localStorage.setItem(DEVICE_ID_KEY, fresh);
    return fresh;
  } catch {
    return null;
  }
}

function isDeviceRegistered(): boolean {
  try {
    return window.localStorage.getItem(DEVICE_REGISTERED_KEY) === '1';
  } catch {
    return false;
  }
}

function markDeviceRegistered(): void {
  try {
    window.localStorage.setItem(DEVICE_REGISTERED_KEY, '1');
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

async function registerDeviceOnce(): Promise<void> {
  if (isDeviceRegistered()) return;
  const deviceId = getOrCreateDeviceId();
  if (!deviceId) return;

  const statsRef = doc(db, 'stats', 'global');
  const deviceRef = doc(db, 'devices', deviceId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(statsRef);
      const nextTotal = snap.exists()
        ? Math.min(100_000_000, Math.max(1, Number(snap.data().totalUsers) || 0) + 1)
        : 1;

      tx.set(deviceRef, {
        id: deviceId,
        createdAt: serverTimestamp(),
      });

      if (snap.exists()) {
        tx.update(statsRef, {
          totalUsers: nextTotal,
          lastDeviceId: deviceId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(statsRef, {
          totalUsers: 1,
          lastDeviceId: deviceId,
          updatedAt: serverTimestamp(),
        });
      }
    });
    markDeviceRegistered();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('offline') || msg.includes('Failed to fetch')) {
      // Offline client: retry automatically on next app launch
      return;
    }
    try {
      handleFirestoreError(error, OperationType.WRITE, STATS_PATH);
    } catch {
      // Keep the app playable even if quota or permissions temporarily fail
    }
  }
}

export function usePlayerCount(): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;

    if (!isDeviceRegistered()) {
      if (!inFlightRegistration) {
        inFlightRegistration = registerDeviceOnce().finally(() => {
          inFlightRegistration = null;
        });
      }
    }

    const statsRef = doc(db, 'stats', 'global');
    const unsubscribe = onSnapshot(
      statsRef,
      (snap) => {
        if (!active) return;
        if (!snap.exists()) {
          setCount(null);
          return;
        }
        const value = snap.data().totalUsers;
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
          setCount(value);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, STATS_PATH);
        } catch {
          // Gracefully degrade when offline or quota exceeded
        }
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return count;
}
