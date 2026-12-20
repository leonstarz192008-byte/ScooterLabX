import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  LocalProgressionState,
  computeSetupScore,
  loadLocalProgression,
  normalizeProgression,
  saveLocalProgression,
  summarizeSetupParts,
} from '../data/economy';
import { TUNING_PARTS } from '../data/parts';
import { VEHICLES } from '../data/vehicles';
import {
  FriendLink,
  LeaderboardEntry,
  SetupMetrics,
  TuningSetup,
  VehicleSpec,
} from '../types/scooter';

const FRIEND_CODE_RE = /^[A-Z0-9]{8}$/;
const ACCOUNT_STORAGE_KEY = 'scooterlab_account_v1';
const ACCOUNT_UID_MAP_KEY = 'scooterlab_account_uids_v1';
const FRIENDS_STORAGE_PREFIX = 'scooterlab_friends_v1_';

export interface LocalAccount {
  uid: string;
  email: string;
  displayName: string;
  friendCode: string;
}

function generateOpaqueUid(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let suffix = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 16; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `slx_${suffix}`;
}

function deriveFriendCode(uid: string): string {
  const cleaned = uid.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  const base36 = hash.toString(36).toUpperCase().padStart(4, '0').slice(-4);
  const combined = (cleaned.slice(-4) + base36).padEnd(8, 'X').slice(0, 8);
  return FRIEND_CODE_RE.test(combined) ? combined : `SLX${base36}9`.slice(0, 8);
}

function sanitizeDisplayName(raw: string): string {
  const trimmed = raw.trim().slice(0, 20);
  if (trimmed.length >= 2) return trimmed;
  return 'Fahrer';
}

function loadStoredAccount(): LocalAccount | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalAccount>;
    if (
      typeof parsed.uid === 'string' &&
      parsed.uid.length >= 4 &&
      typeof parsed.email === 'string' &&
      parsed.email.length > 0 &&
      typeof parsed.displayName === 'string' &&
      typeof parsed.friendCode === 'string' &&
      FRIEND_CODE_RE.test(parsed.friendCode)
    ) {
      return {
        uid: parsed.uid,
        email: parsed.email.slice(0, 80),
        displayName: sanitizeDisplayName(parsed.displayName),
        friendCode: parsed.friendCode,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveStoredAccount(account: LocalAccount | null): void {
  try {
    if (!account) {
      localStorage.removeItem(ACCOUNT_STORAGE_KEY);
    } else {
      localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(account));
    }
  } catch {
    // Ignore storage errors
  }
}

function getOrCreateUidForEmail(email: string): { uid: string; friendCode: string } {
  const key = email.trim().toLowerCase();
  try {
    const rawMap = localStorage.getItem(ACCOUNT_UID_MAP_KEY);
    const map = rawMap ? (JSON.parse(rawMap) as Record<string, string>) : {};
    const existing = map[key];
    if (typeof existing === 'string' && existing.length >= 8) {
      return { uid: existing, friendCode: deriveFriendCode(existing) };
    }
    const uid = generateOpaqueUid();
    map[key] = uid;
    localStorage.setItem(ACCOUNT_UID_MAP_KEY, JSON.stringify(map));
    return { uid, friendCode: deriveFriendCode(uid) };
  } catch {
    const uid = generateOpaqueUid();
    return { uid, friendCode: deriveFriendCode(uid) };
  }
}

function loadLocalFriends(uid: string): FriendLink[] {
  try {
    const raw = localStorage.getItem(FRIENDS_STORAGE_PREFIX + uid);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is FriendLink =>
        Boolean(f) &&
        typeof f.friendUid === 'string' &&
        typeof f.friendCode === 'string' &&
        typeof f.displayName === 'string'
    );
  } catch {
    return [];
  }
}

function saveLocalFriends(uid: string, list: FriendLink[]): void {
  try {
    localStorage.setItem(FRIENDS_STORAGE_PREFIX + uid, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export interface UseAccountResult {
  authReady: boolean;
  user: LocalAccount | null;
  displayName: string;
  friendCode: string | null;
  progression: LocalProgressionState;
  leaderboard: LeaderboardEntry[];
  friends: FriendLink[];
  friendEntries: LeaderboardEntry[];
  busy: boolean;
  message: string | null;
  error: string | null;
  clearFeedback: () => void;
  signInWithEmail: (email: string, name: string) => Promise<boolean>;
  signOutAccount: () => Promise<void>;
  updateDisplayName: (name: string) => Promise<void>;
  earnCash: (amount: number) => void;
  recordDriveStats: (speedKmh: number, wheelieSec: number, wheelieDeg: number) => void;
  unlockVehicle: (vehicleId: string, price: number) => boolean;
  unlockPart: (partId: string, price: number) => boolean;
  unlockAll: () => void;
  refreshLeaderboard: () => Promise<void>;
  publishSetupToLeaderboard: (vehicle: VehicleSpec, setup: TuningSetup, metrics: SetupMetrics) => Promise<void>;
  addFriendByCode: (code: string) => Promise<void>;
  addFriendFromLeaderboard: (entry: LeaderboardEntry) => Promise<void>;
  removeFriend: (friendUid: string) => Promise<void>;
}

export function useAccount(): UseAccountResult {
  const [authReady] = useState(true);
  const [user, setUser] = useState<LocalAccount | null>(() => loadStoredAccount());
  const [displayName, setDisplayName] = useState<string>(() => loadStoredAccount()?.displayName ?? 'Fahrer');
  const [friendCode, setFriendCode] = useState<string | null>(() => loadStoredAccount()?.friendCode ?? null);
  const [progression, setProgression] = useState<LocalProgressionState>(() => loadLocalProgression());
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [friends, setFriends] = useState<FriendLink[]>(() => {
    const stored = loadStoredAccount();
    return stored ? loadLocalFriends(stored.uid) : [];
  });
  const [friendEntries, setFriendEntries] = useState<LeaderboardEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const progressionRef = useRef(progression);
  const userRef = useRef<LocalAccount | null>(user);
  const displayNameRef = useRef(displayName);
  const friendCodeRef = useRef<string | null>(friendCode);

  progressionRef.current = progression;
  userRef.current = user;
  displayNameRef.current = displayName;
  friendCodeRef.current = friendCode;

  const clearFeedback = useCallback(() => {
    setMessage(null);
    setError(null);
  }, []);

  // Persist progression immediately in localStorage
  const commitProgression = useCallback((next: LocalProgressionState) => {
    const normalized = normalizeProgression(next);
    progressionRef.current = normalized;
    setProgression(normalized);
    saveLocalProgression(normalized);
  }, []);

  const earnCash = useCallback(
    (amount: number) => {
      const delta = Math.round(amount);
      if (delta <= 0) return;
      const cur = progressionRef.current;
      commitProgression({
        ...cur,
        cash: Math.min(100_000_000, cur.cash + delta),
        totalEarned: Math.min(100_000_000, cur.totalEarned + delta),
      });
    },
    [commitProgression]
  );

  const recordDriveStats = useCallback(
    (speedKmh: number, wheelieSec: number, wheelieDeg: number) => {
      const cur = progressionRef.current;
      const nextSpeed = Math.max(cur.bestTopSpeedKmh, speedKmh);
      const nextSec = Math.max(cur.bestWheelieSec, wheelieSec);
      const nextDeg = Math.max(cur.bestWheelieDeg, wheelieDeg);
      if (
        nextSpeed - cur.bestTopSpeedKmh >= 1 ||
        nextSec - cur.bestWheelieSec >= 0.25 ||
        nextDeg - cur.bestWheelieDeg >= 2
      ) {
        commitProgression({
          ...cur,
          bestTopSpeedKmh: Math.round(nextSpeed * 10) / 10,
          bestWheelieSec: Math.round(nextSec * 100) / 100,
          bestWheelieDeg: Math.round(nextDeg * 10) / 10,
        });
      }
    },
    [commitProgression]
  );

  const unlockVehicle = useCallback(
    (vehicleId: string, price: number): boolean => {
      const cur = progressionRef.current;
      if (cur.unlockedVehicles.includes(vehicleId)) return true;
      if (cur.cash < price) return false;
      commitProgression({
        ...cur,
        cash: cur.cash - price,
        unlockedVehicles: [...cur.unlockedVehicles, vehicleId],
      });
      return true;
    },
    [commitProgression]
  );

  const unlockPart = useCallback(
    (partId: string, price: number): boolean => {
      const cur = progressionRef.current;
      if (cur.unlockedParts.includes(partId)) return true;
      if (cur.cash < price) return false;
      commitProgression({
        ...cur,
        cash: cur.cash - price,
        unlockedParts: [...cur.unlockedParts, partId],
      });
      return true;
    },
    [commitProgression]
  );

  const unlockAll = useCallback(() => {
    const cur = progressionRef.current;
    commitProgression({
      ...cur,
      unlockedVehicles: VEHICLES.map((v) => v.id),
      unlockedParts: TUNING_PARTS.map((p) => p.id),
    });
  }, [commitProgression]);

  const hydrateFriendEntries = useCallback(async (links: FriendLink[]) => {
    const entries: LeaderboardEntry[] = [];
    for (const link of links.slice(0, 25)) {
      try {
        const lbSnap = await getDoc(doc(db, 'leaderboard', link.friendUid));
        if (lbSnap.exists()) {
          entries.push(lbSnap.data() as LeaderboardEntry);
        }
      } catch {
        // Friend hasn't posted a setup yet or offline
      }
    }
    entries.sort((a, b) => b.setupScore - a.setupScore);
    setFriendEntries(entries);
  }, []);

  const refreshLeaderboard = useCallback(async () => {
    const path = 'leaderboard';
    try {
      const snap = await getDocs(
        query(
          collection(db, 'leaderboard'),
          where('setupScore', '>=', 0),
          orderBy('setupScore', 'desc'),
          limit(50)
        )
      );
      const rows = snap.docs.map((d) => d.data() as LeaderboardEntry);
      setLeaderboard(rows);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Keep previous cached rows if offline
      }
    }
  }, []);

  // Load initial public leaderboard and hydrate stored friends once on mount
  useEffect(() => {
    void refreshLeaderboard();
    if (userRef.current) {
      const storedFriends = loadLocalFriends(userRef.current.uid);
      if (storedFriends.length > 0) {
        void hydrateFriendEntries(storedFriends);
      }
    }
  }, [refreshLeaderboard, hydrateFriendEntries]);

  const ensureFriendCodeDoc = useCallback(async (acct: LocalAccount) => {
    const fcRef = doc(db, 'friendCodes', acct.friendCode);
    try {
      const fcSnap = await getDoc(fcRef);
      if (!fcSnap.exists()) {
        await setDoc(fcRef, {
          code: acct.friendCode,
          uid: acct.uid,
          displayName: sanitizeDisplayName(acct.displayName),
          updatedAt: serverTimestamp(),
        });
      } else if (fcSnap.data()?.uid === acct.uid && fcSnap.data()?.displayName !== acct.displayName) {
        await updateDoc(fcRef, {
          displayName: sanitizeDisplayName(acct.displayName),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-blocking best-effort registration
    }
  }, []);

  const signInWithEmail = useCallback(
    async (rawEmail: string, rawName: string): Promise<boolean> => {
      clearFeedback();
      const email = rawEmail.trim().slice(0, 80);
      const name = rawName.trim().slice(0, 20);
      if (!email) {
        setError('Bitte gib eine E-Mail ein.');
        return false;
      }
      if (name.length < 2) {
        setError('Name muss mindestens 2 Zeichen lang sein.');
        return false;
      }

      setBusy(true);
      try {
        const { uid, friendCode: code } = getOrCreateUidForEmail(email);
        const acct: LocalAccount = {
          uid,
          email,
          displayName: name,
          friendCode: code,
        };
        saveStoredAccount(acct);
        setUser(acct);
        userRef.current = acct;
        setDisplayName(name);
        displayNameRef.current = name;
        setFriendCode(code);
        friendCodeRef.current = code;

        const storedFriends = loadLocalFriends(uid);
        setFriends(storedFriends);
        void hydrateFriendEntries(storedFriends);
        void ensureFriendCodeDoc(acct);

        setMessage(`Angemeldet als ${name}!`);
        return true;
      } finally {
        setBusy(false);
      }
    },
    [clearFeedback, ensureFriendCodeDoc, hydrateFriendEntries]
  );

  const signOutAccount = useCallback(async () => {
    clearFeedback();
    saveStoredAccount(null);
    setUser(null);
    userRef.current = null;
    setFriendCode(null);
    friendCodeRef.current = null;
    setFriends([]);
    setFriendEntries([]);
    setMessage('Abgemeldet.');
  }, [clearFeedback]);

  const updateDisplayName = useCallback(
    async (rawName: string) => {
      clearFeedback();
      const cleaned = rawName.trim().slice(0, 20);
      if (cleaned.length < 2) {
        setError('Name muss mindestens 2 Zeichen lang sein.');
        return;
      }
      const activeUser = userRef.current;
      setDisplayName(cleaned);
      displayNameRef.current = cleaned;
      if (!activeUser) {
        setMessage('Name lokal gespeichert.');
        return;
      }
      const updatedAccount: LocalAccount = { ...activeUser, displayName: cleaned };
      saveStoredAccount(updatedAccount);
      setUser(updatedAccount);
      userRef.current = updatedAccount;

      setBusy(true);
      try {
        await ensureFriendCodeDoc(updatedAccount);
        const lbRef = doc(db, 'leaderboard', activeUser.uid);
        const lbSnap = await getDoc(lbRef);
        if (lbSnap.exists() && lbSnap.data()?.uid === activeUser.uid) {
          await updateDoc(lbRef, {
            displayName: cleaned,
            updatedAt: serverTimestamp(),
          });
          await refreshLeaderboard();
        }
        setMessage('Spielername gespeichert.');
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `leaderboard/${activeUser.uid}`);
        } catch {
          setMessage('Name lokal gespeichert.');
        }
      } finally {
        setBusy(false);
      }
    },
    [clearFeedback, ensureFriendCodeDoc, refreshLeaderboard]
  );

  const publishSetupToLeaderboard = useCallback(
    async (vehicle: VehicleSpec, setup: TuningSetup, metrics: SetupMetrics) => {
      clearFeedback();
      const activeUser = userRef.current;
      const code = friendCodeRef.current;
      if (!activeUser || !code) {
        setError('Bitte melde dich zuerst an, um auf der Rangliste zu erscheinen.');
        return;
      }
      setBusy(true);
      const lbPath = `leaderboard/${activeUser.uid}`;
      try {
        await ensureFriendCodeDoc(activeUser);
        const cur = progressionRef.current;
        const bestTop = Math.max(cur.bestTopSpeedKmh, metrics.theoreticalTopSpeedKmh);
        const bestSec = cur.bestWheelieSec;
        const bestDeg = cur.bestWheelieDeg;
        const score = computeSetupScore(metrics.peakPs, bestTop, bestSec);
        const payload = {
          uid: activeUser.uid,
          displayName: sanitizeDisplayName(displayNameRef.current),
          friendCode: code,
          vehicleId: vehicle.id.slice(0, 64),
          vehicleName: `${vehicle.brand} ${vehicle.model}`.slice(0, 60),
          tierLabel: metrics.tierLabel.slice(0, 40),
          setupSummary: summarizeSetupParts(setup, metrics),
          peakPs: Math.min(60, Math.round(metrics.peakPs * 10) / 10),
          topSpeedKmh: Math.min(250, Math.round(bestTop * 10) / 10),
          bestWheelieSec: Math.min(3600, Math.round(bestSec * 100) / 100),
          bestWheelieDeg: Math.min(90, Math.round(bestDeg * 10) / 10),
          setupScore: score,
          updatedAt: serverTimestamp(),
        };
        const lbRef = doc(db, 'leaderboard', activeUser.uid);
        const existingSnap = await getDoc(lbRef);
        if (existingSnap.exists()) {
          const { uid: _u, friendCode: _f, ...updateFields } = payload;
          void _u;
          void _f;
          await updateDoc(lbRef, updateFields);
        } else {
          await setDoc(lbRef, payload);
        }
        await refreshLeaderboard();
        setMessage('Setup auf der Rangliste veröffentlicht!');
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, lbPath);
        } catch {
          setError('Rangliste konnte nicht aktualisiert werden.');
        }
      } finally {
        setBusy(false);
      }
    },
    [clearFeedback, ensureFriendCodeDoc, refreshLeaderboard]
  );

  const addFriendByCode = useCallback(
    async (rawCode: string) => {
      clearFeedback();
      const activeUser = userRef.current;
      if (!activeUser) {
        setError('Bitte melde dich an, um Freunde hinzuzufügen.');
        return;
      }
      const code = rawCode.trim().toUpperCase();
      if (!FRIEND_CODE_RE.test(code)) {
        setError('Freundescode muss 8 Buchstaben/Zahlen haben.');
        return;
      }
      if (code === friendCodeRef.current) {
        setError('Das ist dein eigener Freundescode.');
        return;
      }
      setBusy(true);
      try {
        const snap = await getDoc(doc(db, 'friendCodes', code));
        if (!snap.exists()) {
          setError('Kein Spieler mit diesem Code gefunden.');
          return;
        }
        const target = snap.data();
        const friendUid = String(target.uid);
        if (friendUid === activeUser.uid) {
          setError('Du kannst dich nicht selbst hinzufügen.');
          return;
        }
        const nextLink: FriendLink = {
          friendUid,
          friendCode: code,
          displayName: sanitizeDisplayName(String(target.displayName || 'Fahrer')),
        };
        const current = loadLocalFriends(activeUser.uid).filter((f) => f.friendUid !== friendUid);
        const updated = [nextLink, ...current];
        saveLocalFriends(activeUser.uid, updated);
        setFriends(updated);
        await hydrateFriendEntries(updated);
        setMessage(`${nextLink.displayName} als Freund hinzugefügt!`);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, `friendCodes/${code}`);
        } catch {
          setError('Freund konnte nicht hinzugefügt werden.');
        }
      } finally {
        setBusy(false);
      }
    },
    [clearFeedback, hydrateFriendEntries]
  );

  const addFriendFromLeaderboard = useCallback(
    async (entry: LeaderboardEntry) => {
      clearFeedback();
      const activeUser = userRef.current;
      if (!activeUser) {
        setError('Bitte melde dich an, um Freunde hinzuzufügen.');
        return;
      }
      if (entry.uid === activeUser.uid) return;
      const nextLink: FriendLink = {
        friendUid: entry.uid,
        friendCode: entry.friendCode,
        displayName: sanitizeDisplayName(entry.displayName),
      };
      const current = loadLocalFriends(activeUser.uid).filter((f) => f.friendUid !== entry.uid);
      const updated = [nextLink, ...current];
      saveLocalFriends(activeUser.uid, updated);
      setFriends(updated);
      await hydrateFriendEntries(updated);
      setMessage(`${nextLink.displayName} hinzugefügt!`);
    },
    [clearFeedback, hydrateFriendEntries]
  );

  const removeFriend = useCallback(
    async (friendUid: string) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const updated = loadLocalFriends(activeUser.uid).filter((f) => f.friendUid !== friendUid);
      saveLocalFriends(activeUser.uid, updated);
      setFriends(updated);
      await hydrateFriendEntries(updated);
    },
    [hydrateFriendEntries]
  );

  return {
    authReady,
    user,
    displayName,
    friendCode,
    progression,
    leaderboard,
    friends,
    friendEntries,
    busy,
    message,
    error,
    clearFeedback,
    signInWithEmail,
    signOutAccount,
    updateDisplayName,
    earnCash,
    recordDriveStats,
    unlockVehicle,
    unlockPart,
    unlockAll,
    refreshLeaderboard,
    publishSetupToLeaderboard,
    addFriendByCode,
    addFriendFromLeaderboard,
    removeFriend,
  };
}
