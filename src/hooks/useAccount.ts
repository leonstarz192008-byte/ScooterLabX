import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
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
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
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

function deriveFriendCode(uid: string): string {
  const cleaned = uid.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  const base36 = hash.toString(36).toUpperCase().padStart(4, '0').slice(-4);
  const combined = (cleaned.slice(0, 4) + base36).padEnd(8, 'X').slice(0, 8);
  return FRIEND_CODE_RE.test(combined) ? combined : `SLX${base36}9`.slice(0, 8);
}

function sanitizeDisplayName(raw: string): string {
  const trimmed = raw.trim().slice(0, 20);
  if (trimmed.length >= 2) return trimmed;
  return 'Fahrer';
}

export interface UseAccountResult {
  authReady: boolean;
  user: User | null;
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
  signInGoogle: () => Promise<void>;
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
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [displayName, setDisplayName] = useState<string>('Fahrer');
  const [friendCode, setFriendCode] = useState<string | null>(null);
  const [progression, setProgression] = useState<LocalProgressionState>(() => loadLocalProgression());
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [friends, setFriends] = useState<FriendLink[]>([]);
  const [friendEntries, setFriendEntries] = useState<LeaderboardEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const progressionRef = useRef(progression);
  const userRef = useRef<User | null>(user);
  const displayNameRef = useRef(displayName);
  const friendCodeRef = useRef<string | null>(friendCode);
  const saveTimerRef = useRef<number | null>(null);

  progressionRef.current = progression;
  userRef.current = user;
  displayNameRef.current = displayName;
  friendCodeRef.current = friendCode;

  const clearFeedback = useCallback(() => {
    setMessage(null);
    setError(null);
  }, []);

  // Persist locally immediately whenever progression changes, and debounce cloud sync
  const commitProgression = useCallback((next: LocalProgressionState) => {
    const normalized = normalizeProgression(next);
    progressionRef.current = normalized;
    setProgression(normalized);
    saveLocalProgression(normalized);

    const activeUser = userRef.current;
    const code = friendCodeRef.current;
    if (!activeUser || !code) return;

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(async () => {
      saveTimerRef.current = null;
      const path = `users/${activeUser.uid}`;
      try {
        await updateDoc(doc(db, 'users', activeUser.uid), {
          displayName: sanitizeDisplayName(displayNameRef.current),
          cash: Math.round(progressionRef.current.cash),
          totalEarned: Math.round(progressionRef.current.totalEarned),
          bestWheelieSec: Math.round(progressionRef.current.bestWheelieSec * 100) / 100,
          bestWheelieDeg: Math.round(progressionRef.current.bestWheelieDeg * 10) / 10,
          bestTopSpeedKmh: Math.round(progressionRef.current.bestTopSpeedKmh * 10) / 10,
          unlockedVehicles: progressionRef.current.unlockedVehicles,
          unlockedParts: progressionRef.current.unlockedParts,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, path);
        } catch {
          // Ignore transient offline save failures
        }
      }
    }, 1500);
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

  const loadFriendsList = useCallback(async (uid: string) => {
    const friendsPath = `users/${uid}/friends`;
    try {
      const snap = await getDocs(query(collection(db, 'users', uid, 'friends'), limit(50)));
      const links: FriendLink[] = snap.docs.map((d) => d.data() as FriendLink);
      setFriends(links);

      const entries: LeaderboardEntry[] = [];
      for (const link of links.slice(0, 25)) {
        try {
          const lbSnap = await getDoc(doc(db, 'leaderboard', link.friendUid));
          if (lbSnap.exists()) {
            entries.push(lbSnap.data() as LeaderboardEntry);
          }
        } catch {
          // Friend hasn't posted a setup yet
        }
      }
      entries.sort((a, b) => b.setupScore - a.setupScore);
      setFriendEntries(entries);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, friendsPath);
      } catch {
        // Ignore offline errors
      }
    }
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

  // Load initial public leaderboard once on mount
  useEffect(() => {
    void refreshLeaderboard();
  }, [refreshLeaderboard]);

  // Listen to Firebase Auth state & sync private profile
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      userRef.current = nextUser;
      if (!nextUser) {
        setFriendCode(null);
        friendCodeRef.current = null;
        setFriends([]);
        setFriendEntries([]);
        setAuthReady(true);
        return;
      }

      const code = deriveFriendCode(nextUser.uid);
      const fallbackName = sanitizeDisplayName(
        nextUser.displayName?.split(' ')[0] || 'Fahrer'
      );
      const userPath = `users/${nextUser.uid}`;

      try {
        const userRefDoc = doc(db, 'users', nextUser.uid);
        const snap = await getDoc(userRefDoc);
        const local = loadLocalProgression();

        if (snap.exists()) {
          const data = snap.data();
          const cloudProg = normalizeProgression({
            cash: Math.max(Number(data.cash) || 0, local.cash),
            totalEarned: Math.max(Number(data.totalEarned) || 0, local.totalEarned),
            bestWheelieSec: Math.max(Number(data.bestWheelieSec) || 0, local.bestWheelieSec),
            bestWheelieDeg: Math.max(Number(data.bestWheelieDeg) || 0, local.bestWheelieDeg),
            bestTopSpeedKmh: Math.max(Number(data.bestTopSpeedKmh) || 0, local.bestTopSpeedKmh),
            unlockedVehicles: [
              ...(Array.isArray(data.unlockedVehicles) ? data.unlockedVehicles : []),
              ...local.unlockedVehicles,
            ],
            unlockedParts: [
              ...(Array.isArray(data.unlockedParts) ? data.unlockedParts : []),
              ...local.unlockedParts,
            ],
          });
          const resolvedName = sanitizeDisplayName(String(data.displayName || fallbackName));
          const resolvedCode =
            typeof data.friendCode === 'string' && FRIEND_CODE_RE.test(data.friendCode)
              ? data.friendCode
              : code;
          setDisplayName(resolvedName);
          displayNameRef.current = resolvedName;
          setFriendCode(resolvedCode);
          friendCodeRef.current = resolvedCode;
          setProgression(cloudProg);
          progressionRef.current = cloudProg;
          saveLocalProgression(cloudProg);

          // Ensure lookup doc exists for friend-adding
          const fcRef = doc(db, 'friendCodes', resolvedCode);
          const fcSnap = await getDoc(fcRef);
          if (!fcSnap.exists()) {
            await setDoc(fcRef, {
              code: resolvedCode,
              uid: nextUser.uid,
              displayName: resolvedName,
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          const initial = normalizeProgression(local);
          await setDoc(userRefDoc, {
            uid: nextUser.uid,
            displayName: fallbackName,
            friendCode: code,
            cash: initial.cash,
            totalEarned: initial.totalEarned,
            bestWheelieSec: initial.bestWheelieSec,
            bestWheelieDeg: initial.bestWheelieDeg,
            bestTopSpeedKmh: initial.bestTopSpeedKmh,
            unlockedVehicles: initial.unlockedVehicles,
            unlockedParts: initial.unlockedParts,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await setDoc(doc(db, 'friendCodes', code), {
            code,
            uid: nextUser.uid,
            displayName: fallbackName,
            updatedAt: serverTimestamp(),
          });
          setDisplayName(fallbackName);
          displayNameRef.current = fallbackName;
          setFriendCode(code);
          friendCodeRef.current = code;
          setProgression(initial);
          progressionRef.current = initial;
        }

        await loadFriendsList(nextUser.uid);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, userPath);
        } catch {
          setError('Profil konnte gerade nicht geladen werden.');
        }
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubscribe();
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [loadFriendsList]);

  const signInGoogle = useCallback(async () => {
    clearFeedback();
    setBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      setMessage('Erfolgreich angemeldet!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        setError('Anmeldung fehlgeschlagen. Bitte erneut versuchen.');
      }
    } finally {
      setBusy(false);
    }
  }, [clearFeedback]);

  const signOutAccount = useCallback(async () => {
    clearFeedback();
    try {
      await signOut(auth);
      setMessage('Abgemeldet.');
    } catch {
      setError('Abmeldung fehlgeschlagen.');
    }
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
      const code = friendCodeRef.current;
      setDisplayName(cleaned);
      displayNameRef.current = cleaned;
      if (!activeUser || !code) {
        setMessage('Name lokal gespeichert.');
        return;
      }
      setBusy(true);
      try {
        await updateDoc(doc(db, 'users', activeUser.uid), {
          displayName: cleaned,
          updatedAt: serverTimestamp(),
        });
        await setDoc(
          doc(db, 'friendCodes', code),
          {
            code,
            uid: activeUser.uid,
            displayName: cleaned,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        const lbRef = doc(db, 'leaderboard', activeUser.uid);
        const lbSnap = await getDoc(lbRef);
        if (lbSnap.exists()) {
          await updateDoc(lbRef, {
            displayName: cleaned,
            updatedAt: serverTimestamp(),
          });
        }
        await refreshLeaderboard();
        setMessage('Spielername gespeichert.');
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `users/${activeUser.uid}`);
        } catch {
          setError('Name konnte nicht gespeichert werden.');
        }
      } finally {
        setBusy(false);
      }
    },
    [clearFeedback, refreshLeaderboard]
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
    [clearFeedback, refreshLeaderboard]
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
        await setDoc(doc(db, 'users', activeUser.uid, 'friends', friendUid), {
          friendUid,
          friendCode: code,
          displayName: sanitizeDisplayName(String(target.displayName || 'Fahrer')),
          addedAt: serverTimestamp(),
        });
        await loadFriendsList(activeUser.uid);
        setMessage(`${target.displayName} als Freund hinzugefügt!`);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, `users/${activeUser.uid}/friends`);
        } catch {
          setError('Freund konnte nicht hinzugefügt werden.');
        }
      } finally {
        setBusy(false);
      }
    },
    [clearFeedback, loadFriendsList]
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
      setBusy(true);
      try {
        await setDoc(doc(db, 'users', activeUser.uid, 'friends', entry.uid), {
          friendUid: entry.uid,
          friendCode: entry.friendCode,
          displayName: sanitizeDisplayName(entry.displayName),
          addedAt: serverTimestamp(),
        });
        await loadFriendsList(activeUser.uid);
        setMessage(`${entry.displayName} hinzugefügt!`);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, `users/${activeUser.uid}/friends/${entry.uid}`);
        } catch {
          setError('Freund konnte nicht hinzugefügt werden.');
        }
      } finally {
        setBusy(false);
      }
    },
    [clearFeedback, loadFriendsList]
  );

  const removeFriend = useCallback(
    async (friendUid: string) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      setBusy(true);
      try {
        await deleteDoc(doc(db, 'users', activeUser.uid, 'friends', friendUid));
        await loadFriendsList(activeUser.uid);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, `users/${activeUser.uid}/friends/${friendUid}`);
        } catch {
          setError('Freund konnte nicht entfernt werden.');
        }
      } finally {
        setBusy(false);
      }
    },
    [loadFriendsList]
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
    signInGoogle,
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
