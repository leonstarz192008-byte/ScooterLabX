import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  Timestamp,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  CompactSetupSummary,
  OPEN_WORLD_PLAYER_STALE_MS,
  OPEN_WORLD_SYNC_INTERVAL_MS,
  PRESENCE_HEARTBEAT_MS,
  SocialActivity,
  TrackDistanceM,
  buildVehicleSummary,
  generateRoomCode,
  isUserOnline,
  isValidRoomCode,
  isValidTrackDistance,
  isValidUsername,
  makeFriendRequestId,
  makeFriendshipId,
  normalizeUsername,
  sanitizeDisplayUsername,
  sanitizeTuningSetup,
  validateRaceResult,
} from '../multiplayer/dragPhysics';
import { SetupMetrics, TuningSetup, VehicleSpec } from '../types/scooter';

export interface SocialProfileDoc {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  avatarColor: string;
  photoUrl: string;
  status: 'online' | 'offline';
  activity: SocialActivity;
  vehicleName: string;
  peakPs: number;
  topSpeedKmh: number;
  lastSeenAtMs: number;
}

export interface FriendRequestDoc {
  id: string;
  fromUid: string;
  toUid: string;
  fromUsername: string;
  fromDisplayName: string;
  toUsername: string;
  toDisplayName: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAtMs: number;
}

export interface FriendshipDoc {
  id: string;
  friendUid: string;
  friendUsername: string;
  friendDisplayName: string;
  profile: SocialProfileDoc | null;
  online: boolean;
}

export interface RaceInviteDoc {
  id: string;
  roomCode: string;
  fromUid: string;
  fromUsername: string;
  fromName: string;
  fromVehicle: string;
  toUid: string;
  trackDistanceM: TrackDistanceM;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAtMs: number;
}

export interface RaceLaneTelemetry {
  distanceM: number;
  speedKmh: number;
  rpm: number;
  gear: number;
  reactionMs: number;
  falseStart: boolean;
  finished: boolean;
  elapsedS: number;
  topSpeedKmh: number;
}

export type RaceRoomStatus = 'waiting' | 'ready' | 'countdown' | 'racing' | 'finished' | 'cancelled';

export interface RaceRoomDoc {
  roomCode: string;
  participants: string[];
  hostUid: string;
  hostName: string;
  hostUsername: string;
  hostReady: boolean;
  hostSetup: TuningSetup;
  hostVehicleSummary: CompactSetupSummary;
  hostState: RaceLaneTelemetry;
  guestUid: string;
  guestName: string;
  guestUsername: string;
  guestReady: boolean;
  guestSetup: TuningSetup | null;
  guestVehicleSummary: CompactSetupSummary | null;
  guestState: RaceLaneTelemetry;
  trackDistanceM: TrackDistanceM;
  status: RaceRoomStatus;
  startAtMs: number;
  winnerUid: string;
  rematchRoomCode: string;
  verified: 'none' | 'physics' | 'server';
  verificationNote: string;
}

export interface RaceHistoryDoc {
  id: string;
  roomCode: string;
  participants: string[];
  hostUid: string;
  hostName: string;
  hostVehicle: string;
  hostPeakPs: number;
  hostTimeS: number;
  hostTopSpeedKmh: number;
  hostReactionMs: number;
  hostFalseStart: boolean;
  guestUid: string;
  guestName: string;
  guestVehicle: string;
  guestPeakPs: number;
  guestTimeS: number;
  guestTopSpeedKmh: number;
  guestReactionMs: number;
  guestFalseStart: boolean;
  winnerUid: string;
  trackDistanceM: TrackDistanceM;
  verified: 'none' | 'physics' | 'server';
  createdAtMs: number;
}

export interface SongSuggestionDoc {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromDisplayName: string;
  toUid: string;
  source: 'spotify' | 'local';
  trackId: string;
  trackUri: string;
  trackTitle: string;
  trackArtist: string;
  coverUrl: string;
  message: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAtMs: number;
}

export interface OpenWorldInviteDoc {
  id: string;
  worldCode: string;
  worldName: string;
  fromUid: string;
  fromUsername: string;
  fromName: string;
  fromVehicle: string;
  toUid: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAtMs: number;
}

export interface OpenWorldSessionDoc {
  worldCode: string;
  name: string;
  hostUid: string;
  hostUsername: string;
  hostName: string;
  isPrivate: boolean;
  allowedUids: string[];
  playerCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface OpenWorldPlayerDoc {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  vehicleName: string;
  peakPs: number;
  setup: TuningSetup;
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
  wheelieRad: number;
  leanRad: number;
  updatedAtMs: number;
}

export interface OpenWorldPoseInput {
  x: number;
  z: number;
  headingRad: number;
  speedMs: number;
  wheelieRad: number;
  leanRad: number;
}

const AVATAR_COLORS = ['#9333ea', '#7c3aed', '#a855f7', '#ec4899', '#06b6d4', '#f97316', '#10b981'];

function pickAvatarColor(uid: string): string {
  let sum = 0;
  for (let i = 0; i < uid.length; i++) sum += uid.charCodeAt(i);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

function emptyTelemetry(): RaceLaneTelemetry {
  return {
    distanceM: 0,
    speedKmh: 0,
    rpm: 0,
    gear: 1,
    reactionMs: 0,
    falseStart: false,
    finished: false,
    elapsedS: 0,
    topSpeedKmh: 0,
  };
}

function tsToMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function parseProfile(data: Record<string, unknown>): SocialProfileDoc {
  return {
    uid: String(data['uid'] || ''),
    username: String(data['username'] || ''),
    usernameLower: String(data['usernameLower'] || ''),
    displayName: String(data['displayName'] || 'Fahrer'),
    avatarColor: String(data['avatarColor'] || '#9333ea'),
    photoUrl: String(data['photoUrl'] || ''),
    status: data['status'] === 'online' ? 'online' : 'offline',
    activity: (['garage', 'tuning', 'dyno', 'drive', 'drag', 'openworld'].includes(String(data['activity']))
      ? data['activity']
      : 'garage') as SocialActivity,
    vehicleName: String(data['vehicleName'] || 'Scooter'),
    peakPs: Number(data['peakPs'] || 0),
    topSpeedKmh: Number(data['topSpeedKmh'] || 0),
    lastSeenAtMs: tsToMs(data['lastSeenAt']),
  };
}

function parseTelemetry(raw: unknown): RaceLaneTelemetry {
  if (!raw || typeof raw !== 'object') return emptyTelemetry();
  const d = raw as Record<string, unknown>;
  return {
    distanceM: Number(d['distanceM'] || 0),
    speedKmh: Number(d['speedKmh'] || 0),
    rpm: Number(d['rpm'] || 0),
    gear: Number(d['gear'] || 1),
    reactionMs: Number(d['reactionMs'] || 0),
    falseStart: Boolean(d['falseStart']),
    finished: Boolean(d['finished']),
    elapsedS: Number(d['elapsedS'] || 0),
    topSpeedKmh: Number(d['topSpeedKmh'] || 0),
  };
}

function parseRaceRoom(data: Record<string, unknown>): RaceRoomDoc {
  const guestUid = String(data['guestUid'] || '');
  return {
    roomCode: String(data['roomCode'] || ''),
    participants: Array.isArray(data['participants']) ? (data['participants'] as string[]) : [],
    hostUid: String(data['hostUid'] || ''),
    hostName: String(data['hostName'] || 'Host'),
    hostUsername: String(data['hostUsername'] || 'host'),
    hostReady: Boolean(data['hostReady']),
    hostSetup: sanitizeTuningSetup(data['hostSetup']),
    hostVehicleSummary: (data['hostVehicleSummary'] || {}) as CompactSetupSummary,
    hostState: parseTelemetry(data['hostState']),
    guestUid,
    guestName: String(data['guestName'] || ''),
    guestUsername: String(data['guestUsername'] || ''),
    guestReady: Boolean(data['guestReady']),
    guestSetup: guestUid ? sanitizeTuningSetup(data['guestSetup']) : null,
    guestVehicleSummary: guestUid ? ((data['guestVehicleSummary'] || {}) as CompactSetupSummary) : null,
    guestState: parseTelemetry(data['guestState']),
    trackDistanceM: isValidTrackDistance(data['trackDistanceM']) ? data['trackDistanceM'] : 200,
    status: (['waiting', 'ready', 'countdown', 'racing', 'finished', 'cancelled'].includes(
      String(data['status'])
    )
      ? data['status']
      : 'waiting') as RaceRoomStatus,
    startAtMs: Number(data['startAtMs'] || 0),
    winnerUid: String(data['winnerUid'] || ''),
    rematchRoomCode: String(data['rematchRoomCode'] || ''),
    verified: (['none', 'physics', 'server'].includes(String(data['verified']))
      ? data['verified']
      : 'none') as 'none' | 'physics' | 'server',
    verificationNote: String(data['verificationNote'] || ''),
  };
}

function translateAuthError(err: unknown): string {
  const code = (err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '');
  const msg = err instanceof Error ? err.message : String(err);
  const full = `${code} ${msg}`;

  if (full.includes('operation-not-allowed')) {
    return 'E-Mail/Passwort-Anmeldung ist in der Firebase Console noch nicht aktiviert (Authentication → Sign-in method → E-Mail/Passwort einschalten).';
  }
  if (full.includes('email-already-in-use')) {
    return 'Diese E-Mail-Adresse ist bereits registriert. Bitte melde dich einfach an.';
  }
  if (full.includes('invalid-credential') || full.includes('wrong-password') || full.includes('user-not-found')) {
    return 'E-Mail oder Passwort ist falsch.';
  }
  if (full.includes('weak-password')) {
    return 'Das Passwort muss mindestens 6 Zeichen lang sein.';
  }
  if (full.includes('invalid-email')) {
    return 'Bitte gib eine gültige E-Mail-Adresse ein.';
  }
  if (full.includes('too-many-requests')) {
    return 'Zu viele Versuche. Bitte warte kurz und versuche es erneut.';
  }
  if (full.includes('user-disabled')) {
    return 'Dieses Konto wurde deaktiviert.';
  }
  if (full.includes('network-request-failed')) {
    return 'Keine Netzwerkverbindung zu Firebase.';
  }
  return 'Anmeldung oder Online-Aktion fehlgeschlagen. Bitte erneut versuchen.';
}

export interface UseSocialMultiplayerOptions {
  activity: SocialActivity;
  vehicle: VehicleSpec;
  setup: TuningSetup;
  metrics: SetupMetrics;
}

export function useSocialMultiplayer({
  activity,
  vehicle,
  setup,
  metrics,
}: UseSocialMultiplayerOptions) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [profile, setProfile] = useState<SocialProfileDoc | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);

  const [rawFriendships, setRawFriendships] = useState<
    Array<{
      id: string;
      friendUid: string;
      friendUsername: string;
      friendDisplayName: string;
    }>
  >([]);
  const [friendProfiles, setFriendProfiles] = useState<Record<string, SocialProfileDoc>>({});
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestDoc[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestDoc[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<RaceInviteDoc[]>([]);
  const [outgoingInvites, setOutgoingInvites] = useState<RaceInviteDoc[]>([]);
  const [raceHistory, setRaceHistory] = useState<RaceHistoryDoc[]>([]);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<RaceRoomDoc | null>(null);
  const [searchResults, setSearchResults] = useState<SocialProfileDoc[]>([]);
  const [searching, setSearching] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // === Song Suggestions & Open World state ===
  const [incomingSongSuggestions, setIncomingSongSuggestions] = useState<SongSuggestionDoc[]>([]);
  const [outgoingSongSuggestions, setOutgoingSongSuggestions] = useState<SongSuggestionDoc[]>([]);
  const [incomingWorldInvites, setIncomingWorldInvites] = useState<OpenWorldInviteDoc[]>([]);
  const [publicOpenWorlds, setPublicOpenWorlds] = useState<OpenWorldSessionDoc[]>([]);
  const [activeWorldCode, setActiveWorldCode] = useState<string | null>(null);
  const [activeWorldSession, setActiveWorldSession] = useState<OpenWorldSessionDoc | null>(null);
  const [rawWorldPlayers, setRawWorldPlayers] = useState<OpenWorldPlayerDoc[]>([]);
  const [worldConnected, setWorldConnected] = useState(true);

  const vehicleNameRef = useRef(`${vehicle.brand} ${vehicle.model}`);
  const peakPsRef = useRef(metrics.peakPs);
  const topSpeedRef = useRef(metrics.theoreticalTopSpeedKmh);
  const activityRef = useRef(activity);
  const setupRef = useRef(setup);
  const hasProfileRef = useRef(Boolean(profile));
  const activeRoomCodeRef = useRef<string | null>(activeRoomCode);
  const activeWorldCodeRef = useRef<string | null>(activeWorldCode);
  const lastPresenceWriteRef = useRef(0);
  const lastPresenceKeyRef = useRef('');
  const lastWorldPoseWriteRef = useRef(0);

  vehicleNameRef.current = `${vehicle.brand} ${vehicle.model}`;
  peakPsRef.current = metrics.peakPs;
  topSpeedRef.current = metrics.theoreticalTopSpeedKmh;
  activityRef.current = activity;
  setupRef.current = setup;
  hasProfileRef.current = Boolean(profile);
  activeRoomCodeRef.current = activeRoomCode;
  activeWorldCodeRef.current = activeWorldCode;

  // Periodic local clock tick so online/offline badges expire accurately without extra reads
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setProfileLoaded(true);
        setRawFriendships([]);
        setFriendProfiles({});
        setIncomingRequests([]);
        setOutgoingRequests([]);
        setIncomingInvites([]);
        setOutgoingInvites([]);
        setRaceHistory([]);
        setActiveRoomCode(null);
        setActiveRoom(null);
        setIncomingSongSuggestions([]);
        setOutgoingSongSuggestions([]);
        setIncomingWorldInvites([]);
        setPublicOpenWorlds([]);
        setActiveWorldCode(null);
        setActiveWorldSession(null);
        setRawWorldPlayers([]);
      }
    });
    return unsub;
  }, []);

  const isAuthenticatedUser = Boolean(firebaseUser);
  const currentUid = isAuthenticatedUser ? firebaseUser!.uid : null;

  // Subscribe to own social profile
  useEffect(() => {
    if (!currentUid) return;
    setProfileLoaded(false);
    const ref = doc(db, 'socialProfiles', currentUid);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const next = parseProfile(snap.data() as Record<string, unknown>);
          setProfile((prev) => {
            if (
              prev &&
              prev.uid === next.uid &&
              prev.username === next.username &&
              prev.usernameLower === next.usernameLower &&
              prev.displayName === next.displayName &&
              prev.avatarColor === next.avatarColor &&
              prev.photoUrl === next.photoUrl &&
              prev.status === next.status &&
              prev.activity === next.activity &&
              prev.vehicleName === next.vehicleName &&
              prev.peakPs === next.peakPs &&
              prev.topSpeedKmh === next.topSpeedKmh &&
              prev.lastSeenAtMs === next.lastSeenAtMs
            ) {
              return prev;
            }
            return next;
          });
        } else {
          setProfile(null);
        }
        setProfileLoaded(true);
      },
      (err) => {
        console.warn('socialProfile listener error:', err.message);
        setProfileLoaded(true);
      }
    );
    return unsub;
  }, [currentUid]);

  // Write live presence heartbeat on activity change or every 90s (quota-friendly, stable ref)
  const writePresence = useCallback(
    async (status: 'online' | 'offline', force = false) => {
      if (!currentUid || !hasProfileRef.current) return;
      const now = Date.now();
      if (!force && now - lastPresenceWriteRef.current < PRESENCE_HEARTBEAT_MS) return;
      lastPresenceWriteRef.current = now;
      try {
        await updateDoc(doc(db, 'socialProfiles', currentUid), {
          status,
          activity: activeRoomCodeRef.current
            ? 'drag'
            : activeWorldCodeRef.current
              ? 'openworld'
              : activityRef.current,
          vehicleName: vehicleNameRef.current.slice(0, 64),
          peakPs: Number(Math.min(60, Math.max(0, peakPsRef.current)).toFixed(1)),
          topSpeedKmh: Number(Math.min(260, Math.max(0, topSpeedRef.current)).toFixed(0)),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Presence update skipped:', err instanceof Error ? err.message : String(err));
      }
    },
    [currentUid]
  );

  const profileUid = profile?.uid ?? null;

  useEffect(() => {
    if (!currentUid || !profileUid) {
      lastPresenceKeyRef.current = '';
      return;
    }
    const effectiveActivity = activeRoomCode ? 'drag' : activeWorldCode ? 'openworld' : activity;
    const nextKey = `${currentUid}:${profileUid}:${effectiveActivity}`;
    if (lastPresenceKeyRef.current !== nextKey) {
      lastPresenceKeyRef.current = nextKey;
      void writePresence('online', true);
    }
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void writePresence('online', true);
      }
    }, PRESENCE_HEARTBEAT_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void writePresence('online', false);
      }
    };
    const onPageHide = () => {
      void writePresence('offline', true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [currentUid, profileUid, activity, activeRoomCode, activeWorldCode, writePresence]);

  // Subscribe to friendships
  useEffect(() => {
    if (!currentUid) return;
    const q = query(
      collection(db, 'friendships'),
      where('participants', 'array-contains', currentUid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const userA = String(data['userA'] || '');
          const isA = userA === currentUid;
          return {
            id: d.id,
            friendUid: isA ? String(data['userB'] || '') : userA,
            friendUsername: isA ? String(data['userBUsername'] || '') : String(data['userAUsername'] || ''),
            friendDisplayName: isA ? String(data['userBName'] || '') : String(data['userAName'] || ''),
          };
        });
        setRawFriendships(list);
      },
      (err) => console.warn('friendships listener error:', err.message)
    );
    return unsub;
  }, [currentUid]);

  // Hydrate live presence profiles of friends
  useEffect(() => {
    if (!currentUid || rawFriendships.length === 0) {
      setFriendProfiles((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    const unsubs = rawFriendships.map((f) =>
      onSnapshot(
        doc(db, 'socialProfiles', f.friendUid),
        (snap) => {
          if (!snap.exists()) return;
          const prof = parseProfile(snap.data() as Record<string, unknown>);
          setFriendProfiles((prev) => ({ ...prev, [f.friendUid]: prof }));
        },
        () => {
          // Ignore individual friend profile read error
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [currentUid, rawFriendships]);

  // Subscribe to incoming & outgoing pending friend requests
  useEffect(() => {
    if (!currentUid) return;
    const inQ = query(
      collection(db, 'friendRequests'),
      where('toUid', '==', currentUid),
      limit(30)
    );
    const outQ = query(
      collection(db, 'friendRequests'),
      where('fromUid', '==', currentUid),
      limit(30)
    );
    const parseReq = (id: string, data: Record<string, unknown>): FriendRequestDoc => ({
      id,
      fromUid: String(data['fromUid'] || ''),
      toUid: String(data['toUid'] || ''),
      fromUsername: String(data['fromUsername'] || ''),
      fromDisplayName: String(data['fromDisplayName'] || ''),
      toUsername: String(data['toUsername'] || ''),
      toDisplayName: String(data['toDisplayName'] || ''),
      status: (['pending', 'accepted', 'declined'].includes(String(data['status']))
        ? data['status']
        : 'pending') as 'pending' | 'accepted' | 'declined',
      createdAtMs: tsToMs(data['createdAt']),
    });
    const unsubIn = onSnapshot(
      inQ,
      (snap) => {
        setIncomingRequests(
          snap.docs
            .map((d) => parseReq(d.id, d.data() as Record<string, unknown>))
            .filter((r) => r.status === 'pending')
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => console.warn('incoming friendRequests error:', err.message)
    );
    const unsubOut = onSnapshot(
      outQ,
      (snap) => {
        setOutgoingRequests(
          snap.docs
            .map((d) => parseReq(d.id, d.data() as Record<string, unknown>))
            .filter((r) => r.status === 'pending')
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => console.warn('outgoing friendRequests error:', err.message)
    );
    return () => {
      unsubIn();
      unsubOut();
    };
  }, [currentUid]);

  // Subscribe to race invites
  useEffect(() => {
    if (!currentUid) return;
    const inQ = query(collection(db, 'raceInvites'), where('toUid', '==', currentUid), limit(25));
    const outQ = query(collection(db, 'raceInvites'), where('fromUid', '==', currentUid), limit(25));
    const parseInvite = (id: string, data: Record<string, unknown>): RaceInviteDoc => ({
      id,
      roomCode: String(data['roomCode'] || ''),
      fromUid: String(data['fromUid'] || ''),
      fromUsername: String(data['fromUsername'] || ''),
      fromName: String(data['fromName'] || ''),
      fromVehicle: String(data['fromVehicle'] || ''),
      toUid: String(data['toUid'] || ''),
      trackDistanceM: isValidTrackDistance(data['trackDistanceM']) ? data['trackDistanceM'] : 200,
      status: (['pending', 'accepted', 'declined', 'cancelled'].includes(String(data['status']))
        ? data['status']
        : 'pending') as 'pending' | 'accepted' | 'declined' | 'cancelled',
      createdAtMs: tsToMs(data['createdAt']),
    });
    const unsubIn = onSnapshot(
      inQ,
      (snap) => {
        setIncomingInvites(
          snap.docs
            .map((d) => parseInvite(d.id, d.data() as Record<string, unknown>))
            .filter((i) => i.status === 'pending')
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => console.warn('incoming raceInvites error:', err.message)
    );
    const unsubOut = onSnapshot(
      outQ,
      (snap) => {
        setOutgoingInvites(
          snap.docs
            .map((d) => parseInvite(d.id, d.data() as Record<string, unknown>))
            .filter((i) => i.status === 'pending')
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => console.warn('outgoing raceInvites error:', err.message)
    );
    return () => {
      unsubIn();
      unsubOut();
    };
  }, [currentUid]);

  // Subscribe to race history
  useEffect(() => {
    if (!currentUid) return;
    const q = query(
      collection(db, 'raceHistory'),
      where('participants', 'array-contains', currentUid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              roomCode: String(data['roomCode'] || ''),
              participants: Array.isArray(data['participants']) ? (data['participants'] as string[]) : [],
              hostUid: String(data['hostUid'] || ''),
              hostName: String(data['hostName'] || ''),
              hostVehicle: String(data['hostVehicle'] || ''),
              hostPeakPs: Number(data['hostPeakPs'] || 0),
              hostTimeS: Number(data['hostTimeS'] || 0),
              hostTopSpeedKmh: Number(data['hostTopSpeedKmh'] || 0),
              hostReactionMs: Number(data['hostReactionMs'] || 0),
              hostFalseStart: Boolean(data['hostFalseStart']),
              guestUid: String(data['guestUid'] || ''),
              guestName: String(data['guestName'] || ''),
              guestVehicle: String(data['guestVehicle'] || ''),
              guestPeakPs: Number(data['guestPeakPs'] || 0),
              guestTimeS: Number(data['guestTimeS'] || 0),
              guestTopSpeedKmh: Number(data['guestTopSpeedKmh'] || 0),
              guestReactionMs: Number(data['guestReactionMs'] || 0),
              guestFalseStart: Boolean(data['guestFalseStart']),
              winnerUid: String(data['winnerUid'] || ''),
              trackDistanceM: isValidTrackDistance(data['trackDistanceM']) ? data['trackDistanceM'] : 200,
              verified: (['none', 'physics', 'server'].includes(String(data['verified']))
                ? data['verified']
                : 'none') as 'none' | 'physics' | 'server',
              createdAtMs: tsToMs(data['createdAt']),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setRaceHistory(list);
      },
      (err) => console.warn('raceHistory listener error:', err.message)
    );
    return unsub;
  }, [currentUid]);

  // Subscribe to active race room
  useEffect(() => {
    if (!currentUid || !activeRoomCode) {
      setActiveRoom(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'raceRooms', activeRoomCode),
      (snap) => {
        if (!snap.exists()) {
          setActiveRoom(null);
          return;
        }
        setActiveRoom(parseRaceRoom(snap.data() as Record<string, unknown>));
      },
      (err) => {
        console.warn('raceRoom listener error:', err.message);
        setError('Verbindung zum Rennraum verloren.');
      }
    );
    return unsub;
  }, [currentUid, activeRoomCode]);

  // Subscribe to song suggestions
  useEffect(() => {
    if (!currentUid) return;
    const parseSug = (id: string, data: Record<string, unknown>): SongSuggestionDoc => ({
      id,
      fromUid: String(data['fromUid'] || ''),
      fromUsername: String(data['fromUsername'] || ''),
      fromDisplayName: String(data['fromDisplayName'] || ''),
      toUid: String(data['toUid'] || ''),
      source: data['source'] === 'local' ? 'local' : 'spotify',
      trackId: String(data['trackId'] || ''),
      trackUri: String(data['trackUri'] || ''),
      trackTitle: String(data['trackTitle'] || ''),
      trackArtist: String(data['trackArtist'] || ''),
      coverUrl: String(data['coverUrl'] || ''),
      message: String(data['message'] || ''),
      status: (['pending', 'accepted', 'declined'].includes(String(data['status']))
        ? data['status']
        : 'pending') as 'pending' | 'accepted' | 'declined',
      createdAtMs: tsToMs(data['createdAt']),
    });
    const unsubIn = onSnapshot(
      query(collection(db, 'songSuggestions'), where('toUid', '==', currentUid), limit(25)),
      (snap) => {
        setIncomingSongSuggestions(
          snap.docs
            .map((d) => parseSug(d.id, d.data() as Record<string, unknown>))
            .filter((s) => s.status === 'pending')
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => console.warn('incoming songSuggestions error:', err.message)
    );
    const unsubOut = onSnapshot(
      query(collection(db, 'songSuggestions'), where('fromUid', '==', currentUid), limit(25)),
      (snap) => {
        setOutgoingSongSuggestions(
          snap.docs
            .map((d) => parseSug(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => console.warn('outgoing songSuggestions error:', err.message)
    );
    return () => {
      unsubIn();
      unsubOut();
    };
  }, [currentUid]);

  // Subscribe to Open World invites
  useEffect(() => {
    if (!currentUid) return;
    const unsub = onSnapshot(
      query(collection(db, 'openWorldInvites'), where('toUid', '==', currentUid), limit(25)),
      (snap) => {
        setIncomingWorldInvites(
          snap.docs
            .map((d) => {
              const data = d.data() as Record<string, unknown>;
              return {
                id: d.id,
                worldCode: String(data['worldCode'] || ''),
                worldName: String(data['worldName'] || 'SCOOTERLAB Open World'),
                fromUid: String(data['fromUid'] || ''),
                fromUsername: String(data['fromUsername'] || ''),
                fromName: String(data['fromName'] || ''),
                fromVehicle: String(data['fromVehicle'] || ''),
                toUid: String(data['toUid'] || ''),
                status: (['pending', 'accepted', 'declined', 'cancelled'].includes(String(data['status']))
                  ? data['status']
                  : 'pending') as 'pending' | 'accepted' | 'declined' | 'cancelled',
                createdAtMs: tsToMs(data['createdAt']),
              };
            })
            .filter((i) => i.status === 'pending')
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
      },
      (err) => console.warn('openWorldInvites listener error:', err.message)
    );
    return unsub;
  }, [currentUid]);

  // Subscribe to public active Open World sessions (strictly real Firestore documents, zero fakes!)
  useEffect(() => {
    if (!currentUid) return;
    const unsub = onSnapshot(
      query(collection(db, 'openWorldSessions'), where('isPrivate', '==', false), limit(20)),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              worldCode: String(data['worldCode'] || d.id),
              name: String(data['name'] || 'SCOOTERLAB Open World'),
              hostUid: String(data['hostUid'] || ''),
              hostUsername: String(data['hostUsername'] || ''),
              hostName: String(data['hostName'] || ''),
              isPrivate: Boolean(data['isPrivate']),
              allowedUids: Array.isArray(data['allowedUids']) ? (data['allowedUids'] as string[]) : [],
              playerCount: Number(data['playerCount'] || 0),
              createdAtMs: tsToMs(data['createdAt']),
              updatedAtMs: tsToMs(data['updatedAt']),
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setPublicOpenWorlds(list);
      },
      (err) => console.warn('publicOpenWorlds listener error:', err.message)
    );
    return unsub;
  }, [currentUid]);

  // Subscribe to active Open World session + live remote players
  useEffect(() => {
    if (!currentUid || !activeWorldCode) {
      setActiveWorldSession(null);
      setRawWorldPlayers([]);
      return;
    }
    const unsubSession = onSnapshot(
      doc(db, 'openWorldSessions', activeWorldCode),
      (snap) => {
        setWorldConnected(!snap.metadata.fromCache || navigator.onLine);
        if (!snap.exists()) {
          setActiveWorldSession(null);
          return;
        }
        const data = snap.data() as Record<string, unknown>;
        setActiveWorldSession({
          worldCode: String(data['worldCode'] || snap.id),
          name: String(data['name'] || 'SCOOTERLAB Open World'),
          hostUid: String(data['hostUid'] || ''),
          hostUsername: String(data['hostUsername'] || ''),
          hostName: String(data['hostName'] || ''),
          isPrivate: Boolean(data['isPrivate']),
          allowedUids: Array.isArray(data['allowedUids']) ? (data['allowedUids'] as string[]) : [],
          playerCount: Number(data['playerCount'] || 0),
          createdAtMs: tsToMs(data['createdAt']),
          updatedAtMs: tsToMs(data['updatedAt']),
        });
      },
      (err) => {
        console.warn('openWorldSession listener error:', err.message);
        setWorldConnected(false);
      }
    );
    const unsubPlayers = onSnapshot(
      query(collection(db, 'openWorldSessions', activeWorldCode, 'players'), limit(24)),
      (snap) => {
        setWorldConnected(!snap.metadata.fromCache || navigator.onLine);
        const players: OpenWorldPlayerDoc[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            uid: String(data['uid'] || d.id),
            username: String(data['username'] || 'Fahrer'),
            displayName: String(data['displayName'] || 'Fahrer'),
            avatarColor: String(data['avatarColor'] || '#9333ea'),
            vehicleName: String(data['vehicleName'] || 'Scooter'),
            peakPs: Number(data['peakPs'] || 0),
            setup: sanitizeTuningSetup(data['setup']),
            x: Number(data['x'] || 0),
            z: Number(data['z'] || 0),
            headingRad: Number(data['headingRad'] || 0),
            speedMs: Number(data['speedMs'] || 0),
            wheelieRad: Number(data['wheelieRad'] || 0),
            leanRad: Number(data['leanRad'] || 0),
            updatedAtMs: tsToMs(data['updatedAt']),
          };
        });
        setRawWorldPlayers(players);
      },
      (err) => {
        console.warn('openWorldPlayers listener error:', err.message);
        setWorldConnected(false);
      }
    );
    const onOnline = () => setWorldConnected(true);
    const onOffline = () => setWorldConnected(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsubSession();
      unsubPlayers();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [currentUid, activeWorldCode]);

  const activeWorldPlayers: OpenWorldPlayerDoc[] = useMemo(() => {
    const now = Date.now();
    return rawWorldPlayers.filter(
      (p) => p.uid === currentUid || p.updatedAtMs === 0 || now - p.updatedAtMs <= OPEN_WORLD_PLAYER_STALE_MS
    );
  }, [rawWorldPlayers, currentUid, nowTick]);

  const friends: FriendshipDoc[] = useMemo(() => {
    return rawFriendships
      .map((f) => {
        const prof = friendProfiles[f.friendUid] ?? null;
        const online = prof ? prof.status === 'online' && isUserOnline(prof.lastSeenAtMs, nowTick) : false;
        return {
          ...f,
          friendUsername: prof?.username || f.friendUsername,
          friendDisplayName: prof?.displayName || f.friendDisplayName,
          profile: prof,
          online,
        };
      })
      .sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1;
        return a.friendUsername.localeCompare(b.friendUsername);
      });
  }, [rawFriendships, friendProfiles, nowTick]);

  const pendingNotificationCount =
    incomingRequests.length +
    incomingInvites.length +
    incomingSongSuggestions.length +
    incomingWorldInvites.length;

  // === Actions ===

  const signInWithEmail = useCallback(async (rawEmail: string, password: string): Promise<boolean> => {
    setError(null);
    setNotice(null);
    const email = rawEmail.trim();
    if (!email || !email.includes('@')) {
      setError('Bitte gib eine gültige E-Mail-Adresse ein.');
      return false;
    }
    if (password.length < 6) {
      setError('Bitte gib dein Passwort ein (mindestens 6 Zeichen).');
      return false;
    }
    setAuthBusy(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const uid = cred.user.uid;
      try {
        const profRef = doc(db, 'socialProfiles', uid);
        const snap = await getDoc(profRef);
        if (!snap.exists()) {
          const autoName = `user_${uid.slice(0, 6)}`;
          const autoLower = autoName.toLowerCase();
          const displayName = cred.user.displayName || email.split('@')[0] || 'Fahrer';
          const batch = writeBatch(db);
          batch.set(doc(db, 'usernames', autoLower), {
            usernameLower: autoLower,
            username: autoName,
            uid,
            displayName,
            updatedAt: serverTimestamp(),
          });
          batch.set(profRef, {
            uid,
            username: autoName,
            usernameLower: autoLower,
            displayName,
            avatarColor: pickAvatarColor(uid),
            photoUrl: '',
            status: 'online',
            activity: 'garage',
            vehicleName: vehicleNameRef.current.slice(0, 64),
            peakPs: Number(Math.min(60, Math.max(0, peakPsRef.current)).toFixed(1)),
            topSpeedKmh: Number(Math.min(260, Math.max(0, topSpeedRef.current)).toFixed(0)),
            lastSeenAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
        }
      } catch {
        // Non-fatal fallback
      }
      setNotice('Erfolgreich angemeldet.');
      return true;
    } catch (err) {
      setError(translateAuthError(err));
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const registerWithEmail = useCallback(
    async (
      rawEmail: string,
      password: string,
      rawUsername?: string,
      rawDisplayName?: string
    ): Promise<boolean> => {
      setError(null);
      setNotice(null);
      const email = rawEmail.trim();
      if (!email || !email.includes('@')) {
        setError('Bitte gib eine gültige E-Mail-Adresse ein.');
        return false;
      }
      if (password.length < 6) {
        setError('Das Passwort muss mindestens 6 Zeichen lang sein.');
        return false;
      }

      const wantsUsername = Boolean(rawUsername && rawUsername.trim().length > 0);
      const cleanedUsername = wantsUsername ? sanitizeDisplayUsername(rawUsername!) : '';
      const lowerUsername = wantsUsername ? normalizeUsername(cleanedUsername) : '';
      if (wantsUsername && !isValidUsername(cleanedUsername)) {
        setError('Benutzername: 3–18 Zeichen (Buchstaben, Zahlen, Unterstrich).');
        return false;
      }

      const fallbackDisplay = email.split('@')[0]?.slice(0, 24) || 'Fahrer';
      const displayName = (rawDisplayName?.trim() || cleanedUsername || fallbackDisplay).slice(0, 28);

      setAuthBusy(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        const uid = cred.user.uid;
        try {
          await updateProfile(cred.user, { displayName });
        } catch {
          // Non-fatal display name sync
        }

        if (wantsUsername && lowerUsername) {
          try {
            const usernameRef = doc(db, 'usernames', lowerUsername);
            const existingSnap = await getDoc(usernameRef);
            if (existingSnap.exists() && existingSnap.data()['uid'] !== uid) {
              setNotice('Konto erstellt! Der Benutzername war schon vergeben – bitte wähle gleich einen anderen.');
              return true;
            }
            const batch = writeBatch(db);
            batch.set(usernameRef, {
              usernameLower: lowerUsername,
              username: cleanedUsername,
              uid,
              displayName,
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'socialProfiles', uid), {
              uid,
              username: cleanedUsername,
              usernameLower: lowerUsername,
              displayName,
              avatarColor: pickAvatarColor(uid),
              photoUrl: '',
              status: 'online',
              activity: activeRoomCodeRef.current ? 'drag' : activityRef.current,
              vehicleName: vehicleNameRef.current.slice(0, 64),
              peakPs: Number(Math.min(60, Math.max(0, peakPsRef.current)).toFixed(1)),
              topSpeedKmh: Number(Math.min(260, Math.max(0, topSpeedRef.current)).toFixed(0)),
              lastSeenAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
            setNotice(`Konto erstellt! Willkommen @${cleanedUsername}.`);
            return true;
          } catch (profileErr) {
            console.warn('Initial profile creation skipped:', profileErr);
            setNotice('Konto erstellt! Bitte lege jetzt deinen @Benutzernamen fest.');
            return true;
          }
        }

        // Fallback auto-profile creation if no username entered yet so user is never blocked
        try {
          const autoName = `user_${uid.slice(0, 6)}`;
          const autoLower = autoName.toLowerCase();
          const batch = writeBatch(db);
          batch.set(doc(db, 'usernames', autoLower), {
            usernameLower: autoLower,
            username: autoName,
            uid,
            displayName,
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'socialProfiles', uid), {
            uid,
            username: autoName,
            usernameLower: autoLower,
            displayName,
            avatarColor: pickAvatarColor(uid),
            photoUrl: '',
            status: 'online',
            activity: activeRoomCodeRef.current ? 'drag' : activityRef.current,
            vehicleName: vehicleNameRef.current.slice(0, 64),
            peakPs: Number(Math.min(60, Math.max(0, peakPsRef.current)).toFixed(1)),
            topSpeedKmh: Number(Math.min(260, Math.max(0, topSpeedRef.current)).toFixed(0)),
            lastSeenAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
        } catch {
          // Non-fatal
        }

        setNotice('Konto erfolgreich erstellt!');
        return true;
      } catch (err) {
        setError(translateAuthError(err));
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    []
  );

  const resetPassword = useCallback(async (rawEmail: string): Promise<boolean> => {
    setError(null);
    setNotice(null);
    const email = rawEmail.trim();
    if (!email || !email.includes('@')) {
      setError('Bitte gib die E-Mail-Adresse deines Kontos ein.');
      return false;
    }
    setAuthBusy(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setNotice('Link zum Zurücksetzen des Passworts wurde per E-Mail gesendet.');
      return true;
    } catch (err) {
      setError(translateAuthError(err));
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOutAccount = useCallback(async () => {
    setError(null);
    try {
      if (currentUid && hasProfileRef.current) {
        await writePresence('offline', true);
      }
      await signOut(auth);
      setNotice('Abgemeldet.');
    } catch (err) {
      setError(translateAuthError(err));
    }
  }, [currentUid, writePresence]);

  const claimUsername = useCallback(
    async (rawUsername: string, rawDisplayName?: string): Promise<boolean> => {
      if (!currentUid || !firebaseUser) {
        setError('Bitte zuerst mit E-Mail und Passwort anmelden.');
        return false;
      }
      setError(null);
      setNotice(null);
      const cleaned = sanitizeDisplayUsername(rawUsername);
      const lower = normalizeUsername(cleaned);
      if (!isValidUsername(cleaned)) {
        setError('Benutzername: 3–18 Zeichen (Buchstaben, Zahlen, Unterstrich).');
        return false;
      }
      const displayName = (rawDisplayName || firebaseUser.displayName || cleaned).trim().slice(0, 28);
      if (displayName.length < 2) {
        setError('Anzeigename muss mindestens 2 Zeichen haben.');
        return false;
      }

      try {
        // Check uniqueness
        const usernameRef = doc(db, 'usernames', lower);
        const existingSnap = await getDoc(usernameRef);
        if (existingSnap.exists() && existingSnap.data()['uid'] !== currentUid) {
          setError(`@${cleaned} ist bereits vergeben. Bitte wähle einen anderen.`);
          return false;
        }

        const batch = writeBatch(db);
        // Remove previous username reservation if renaming
        if (profile && profile.usernameLower && profile.usernameLower !== lower) {
          batch.delete(doc(db, 'usernames', profile.usernameLower));
        }

        batch.set(usernameRef, {
          usernameLower: lower,
          username: cleaned,
          uid: currentUid,
          displayName,
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'socialProfiles', currentUid), {
          uid: currentUid,
          username: cleaned,
          usernameLower: lower,
          displayName,
          avatarColor: profile?.avatarColor || pickAvatarColor(currentUid),
          photoUrl: (firebaseUser.photoURL || '').slice(0, 512),
          status: 'online',
          activity: activeRoomCode ? 'drag' : activityRef.current,
          vehicleName: vehicleNameRef.current.slice(0, 64),
          peakPs: Number(Math.min(60, Math.max(0, peakPsRef.current)).toFixed(1)),
          topSpeedKmh: Number(Math.min(260, Math.max(0, topSpeedRef.current)).toFixed(0)),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        setNotice(`Profil gespeichert: @${cleaned}`);
        return true;
      } catch (err) {
        console.error('claimUsername error:', err);
        setError('Benutzername konnte nicht gespeichert werden.');
        return false;
      }
    },
    [currentUid, firebaseUser, profile, activeRoomCode]
  );

  const searchUsersByUsername = useCallback(
    async (rawQuery: string) => {
      if (!currentUid) return;
      const qLower = normalizeUsername(rawQuery);
      if (qLower.length < 2) {
        setSearchResults([]);
        return;
      }
      setSearching(true);
      setError(null);
      try {
        const found = new Map<string, SocialProfileDoc>();
        // 1. Exact username lookup
        if (isValidUsername(qLower)) {
          const unameSnap = await getDoc(doc(db, 'usernames', qLower));
          if (unameSnap.exists()) {
            const targetUid = String(unameSnap.data()['uid'] || '');
            if (targetUid && targetUid !== currentUid) {
              const profSnap = await getDoc(doc(db, 'socialProfiles', targetUid));
              if (profSnap.exists()) {
                found.set(targetUid, parseProfile(profSnap.data() as Record<string, unknown>));
              }
            }
          }
        }
        // 2. Prefix query on socialProfiles (bounded limit 15)
        const prefixQ = query(
          collection(db, 'socialProfiles'),
          where('usernameLower', '>=', qLower),
          where('usernameLower', '<=', `${qLower}\uf8ff`),
          orderBy('usernameLower'),
          limit(15)
        );
        const snap = await getDocs(prefixQ);
        for (const d of snap.docs) {
          const p = parseProfile(d.data() as Record<string, unknown>);
          if (p.uid !== currentUid) found.set(p.uid, p);
        }
        setSearchResults(Array.from(found.values()));
      } catch (err) {
        console.warn('searchUsers error:', err);
        setError('Suche fehlgeschlagen. Bitte später erneut versuchen.');
      } finally {
        setSearching(false);
      }
    },
    [currentUid]
  );

  const sendFriendRequest = useCallback(
    async (target: SocialProfileDoc): Promise<boolean> => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst einen Benutzernamen festlegen.');
        return false;
      }
      if (target.uid === currentUid) return false;
      setError(null);
      try {
        const reqId = makeFriendRequestId(currentUid, target.uid);
        await setDoc(doc(db, 'friendRequests', reqId), {
          id: reqId,
          fromUid: currentUid,
          toUid: target.uid,
          fromUsername: profile.username,
          fromDisplayName: profile.displayName,
          toUsername: target.username,
          toDisplayName: target.displayName,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Freundschaftsanfrage an @${target.username} gesendet.`);
        return true;
      } catch (err) {
        console.warn('sendFriendRequest error:', err);
        setError('Anfrage konnte nicht gesendet werden (evtl. bereits offen).');
        return false;
      }
    },
    [currentUid, profile]
  );

  const acceptFriendRequest = useCallback(
    async (req: FriendRequestDoc) => {
      if (!currentUid) return;
      setError(null);
      try {
        const pairId = makeFriendshipId(req.fromUid, req.toUid);
        const isFromA = req.fromUid < req.toUid;
        const batch = writeBatch(db);
        batch.update(doc(db, 'friendRequests', req.id), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'friendships', pairId), {
          id: pairId,
          participants: isFromA ? [req.fromUid, req.toUid] : [req.toUid, req.fromUid],
          userA: isFromA ? req.fromUid : req.toUid,
          userAUsername: isFromA ? req.fromUsername : req.toUsername,
          userAName: isFromA ? req.fromDisplayName : req.toDisplayName,
          userB: isFromA ? req.toUid : req.fromUid,
          userBUsername: isFromA ? req.toUsername : req.fromUsername,
          userBName: isFromA ? req.toDisplayName : req.fromDisplayName,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        setNotice(`Du bist jetzt mit @${req.fromUsername} befreundet.`);
      } catch (err) {
        console.warn('acceptFriendRequest error:', err);
        setError('Anfrage konnte nicht angenommen werden.');
      }
    },
    [currentUid]
  );

  const declineFriendRequest = useCallback(
    async (req: FriendRequestDoc) => {
      if (!currentUid) return;
      setError(null);
      try {
        await updateDoc(doc(db, 'friendRequests', req.id), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('declineFriendRequest error:', err);
        setError('Anfrage konnte nicht abgelehnt werden.');
      }
    },
    [currentUid]
  );

  const removeFriend = useCallback(
    async (friendshipId: string) => {
      if (!currentUid) return;
      setError(null);
      try {
        await deleteDoc(doc(db, 'friendships', friendshipId));
        setNotice('Freund entfernt.');
      } catch (err) {
        console.warn('removeFriend error:', err);
        setError('Freund konnte nicht entfernt werden.');
      }
    },
    [currentUid]
  );

  // === Online Drag Race Rooms & Invites ===

  const createRaceRoom = useCallback(
    async (distanceM: TrackDistanceM = 200): Promise<string | null> => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst mit E-Mail anmelden und einen Benutzernamen wählen.');
        return null;
      }
      setError(null);
      const roomCode = generateRoomCode(6);
      const safeSetup = sanitizeTuningSetup(setupRef.current);
      const summary = buildVehicleSummary(safeSetup);
      try {
        await setDoc(doc(db, 'raceRooms', roomCode), {
          roomCode,
          participants: [currentUid],
          hostUid: currentUid,
          hostName: profile.displayName,
          hostUsername: profile.username,
          hostReady: false,
          hostSetup: safeSetup,
          hostVehicleSummary: summary,
          hostState: emptyTelemetry(),
          guestUid: '',
          guestName: '',
          guestUsername: '',
          guestReady: false,
          guestSetup: {},
          guestVehicleSummary: {},
          guestState: emptyTelemetry(),
          trackDistanceM: distanceM,
          status: 'waiting',
          startAtMs: 0,
          winnerUid: '',
          rematchRoomCode: '',
          verified: 'none',
          verificationNote: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveRoomCode(roomCode);
        setNotice(`Rennraum ${roomCode} erstellt!`);
        return roomCode;
      } catch (err) {
        console.error('createRaceRoom error:', err);
        setError('Rennraum konnte nicht erstellt werden.');
        return null;
      }
    },
    [currentUid, profile]
  );

  const joinRaceRoomByCode = useCallback(
    async (rawCode: string): Promise<boolean> => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst mit E-Mail anmelden und einen Benutzernamen wählen.');
        return false;
      }
      const code = rawCode.trim().toUpperCase();
      if (!isValidRoomCode(code)) {
        setError('Raumcode muss 6 Zeichen haben (z. B. SLX7K9).');
        return false;
      }
      setError(null);
      try {
        const roomRef = doc(db, 'raceRooms', code);
        const snap = await getDoc(roomRef);
        if (!snap.exists()) {
          setError(`Rennraum ${code} existiert nicht.`);
          return false;
        }
        const room = parseRaceRoom(snap.data() as Record<string, unknown>);
        if (room.hostUid === currentUid || room.guestUid === currentUid) {
          setActiveRoomCode(code);
          return true;
        }
        if (room.guestUid !== '' || room.status !== 'waiting') {
          setError(`Rennraum ${code} ist bereits voll oder läuft schon.`);
          return false;
        }
        const safeSetup = sanitizeTuningSetup(setupRef.current);
        const summary = buildVehicleSummary(safeSetup);
        await updateDoc(roomRef, {
          participants: [room.hostUid, currentUid],
          guestUid: currentUid,
          guestName: profile.displayName,
          guestUsername: profile.username,
          guestReady: false,
          guestSetup: safeSetup,
          guestVehicleSummary: summary,
          guestState: emptyTelemetry(),
          updatedAt: serverTimestamp(),
        });
        setActiveRoomCode(code);
        setNotice(`Raum ${code} beigetreten!`);
        return true;
      } catch (err) {
        console.error('joinRaceRoomByCode error:', err);
        setError('Beitritt zum Rennraum fehlgeschlagen.');
        return false;
      }
    },
    [currentUid, profile]
  );

  const sendRaceInvite = useCallback(
    async (friend: FriendshipDoc, distanceM: TrackDistanceM = 200) => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst Profil einrichten.');
        return null;
      }
      setError(null);
      let code = activeRoomCode;
      if (!code || (activeRoom && activeRoom.status !== 'waiting')) {
        code = await createRaceRoom(distanceM);
      }
      if (!code) return null;
      const inviteId = `${code}_${friend.friendUid}`;
      try {
        await setDoc(doc(db, 'raceInvites', inviteId), {
          id: inviteId,
          roomCode: code,
          fromUid: currentUid,
          fromUsername: profile.username,
          fromName: profile.displayName,
          fromVehicle: vehicleNameRef.current.slice(0, 64),
          toUid: friend.friendUid,
          trackDistanceM: activeRoom?.trackDistanceM ?? distanceM,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Einladung zu Raum ${code} an @${friend.friendUsername} gesendet!`);
        return code;
      } catch (err) {
        console.warn('sendRaceInvite error:', err);
        setError('Einladung konnte nicht gesendet werden.');
        return null;
      }
    },
    [currentUid, profile, activeRoomCode, activeRoom, createRaceRoom]
  );

  const acceptRaceInvite = useCallback(
    async (invite: RaceInviteDoc): Promise<boolean> => {
      if (!currentUid) return false;
      setError(null);
      const joined = await joinRaceRoomByCode(invite.roomCode);
      if (joined) {
        try {
          await updateDoc(doc(db, 'raceInvites', invite.id), {
            status: 'accepted',
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal
        }
      }
      return joined;
    },
    [currentUid, joinRaceRoomByCode]
  );

  const declineRaceInvite = useCallback(
    async (invite: RaceInviteDoc) => {
      if (!currentUid) return;
      try {
        await updateDoc(doc(db, 'raceInvites', invite.id), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('declineRaceInvite error:', err);
      }
    },
    [currentUid]
  );

  const syncMySetupToRoom = useCallback(async () => {
    if (!currentUid || !activeRoom || activeRoom.status !== 'waiting') return;
    const isHost = activeRoom.hostUid === currentUid;
    const safeSetup = sanitizeTuningSetup(setupRef.current);
    const summary = buildVehicleSummary(safeSetup);
    try {
      await updateDoc(doc(db, 'raceRooms', activeRoom.roomCode), {
        ...(isHost
          ? { hostSetup: safeSetup, hostVehicleSummary: summary }
          : { guestSetup: safeSetup, guestVehicleSummary: summary }),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore transient sync error
    }
  }, [currentUid, activeRoom]);

  const setRoomReady = useCallback(
    async (ready: boolean) => {
      if (!currentUid || !activeRoom) return;
      const isHost = activeRoom.hostUid === currentUid;
      const safeSetup = sanitizeTuningSetup(setupRef.current);
      const summary = buildVehicleSummary(safeSetup);
      try {
        await updateDoc(doc(db, 'raceRooms', activeRoom.roomCode), {
          ...(isHost
            ? {
                hostReady: ready,
                hostSetup: safeSetup,
                hostVehicleSummary: summary,
              }
            : {
                guestReady: ready,
                guestSetup: safeSetup,
                guestVehicleSummary: summary,
              }),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('setRoomReady error:', err);
        setError('Bereit-Status konnte nicht gespeichert werden.');
      }
    },
    [currentUid, activeRoom]
  );

  const setRoomDistance = useCallback(
    async (distanceM: TrackDistanceM) => {
      if (!currentUid || !activeRoom || activeRoom.hostUid !== currentUid) return;
      if (activeRoom.status !== 'waiting') return;
      try {
        await updateDoc(doc(db, 'raceRooms', activeRoom.roomCode), {
          trackDistanceM: distanceM,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('setRoomDistance error:', err);
      }
    },
    [currentUid, activeRoom]
  );

  const startRaceCountdown = useCallback(async () => {
    if (!currentUid || !activeRoom || activeRoom.hostUid !== currentUid) return;
    if (!activeRoom.guestUid || !activeRoom.hostReady || !activeRoom.guestReady) return;
    // Schedule green light 3.6s from now (Red 1 -> Red 2 -> Yellow -> Green!)
    const startAtMs = Date.now() + 3600;
    try {
      await updateDoc(doc(db, 'raceRooms', activeRoom.roomCode), {
        status: 'countdown',
        startAtMs,
        hostState: emptyTelemetry(),
        guestState: emptyTelemetry(),
        winnerUid: '',
        verified: 'none',
        verificationNote: '',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn('startRaceCountdown error:', err);
      setError('Start konnte nicht ausgelöst werden.');
    }
  }, [currentUid, activeRoom]);

  const publishRaceTelemetry = useCallback(
    async (telemetry: RaceLaneTelemetry, markRacing = false) => {
      if (!currentUid || !activeRoom) return;
      const isHost = activeRoom.hostUid === currentUid;
      try {
        await updateDoc(doc(db, 'raceRooms', activeRoom.roomCode), {
          ...(isHost ? { hostState: telemetry } : { guestState: telemetry }),
          ...(markRacing && isHost && activeRoom.status === 'countdown' ? { status: 'racing' } : {}),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Throttled live sync errors are non-fatal
      }
    },
    [currentUid, activeRoom]
  );

  const finalizeRace = useCallback(
    async (finalOwnTelemetry: RaceLaneTelemetry) => {
      if (!currentUid || !activeRoom || !activeRoom.guestUid || !activeRoom.guestSetup) return;
      const isHost = activeRoom.hostUid === currentUid;
      const hostTelemetry = isHost ? finalOwnTelemetry : activeRoom.hostState;
      const guestTelemetry = isHost ? activeRoom.guestState : finalOwnTelemetry;

      // Update own final state first
      await publishRaceTelemetry(finalOwnTelemetry, false);

      // Only finalize once both finished or someone jumped the start
      const bothDone =
        (hostTelemetry.finished || hostTelemetry.falseStart) &&
        (guestTelemetry.finished || guestTelemetry.falseStart);
      if (!bothDone) return;

      // Run local physics validation first, then try authoritative server validation endpoint
      let verified: 'none' | 'physics' | 'server' = 'physics';
      let winnerUid = '';
      let verificationNote = 'Physik-Check lokal durchgeführt';

      const payload = {
        trackDistanceM: activeRoom.trackDistanceM,
        host: {
          uid: activeRoom.hostUid,
          setup: activeRoom.hostSetup,
          claimedTimeS: hostTelemetry.elapsedS || 999,
          claimedTopSpeedKmh: hostTelemetry.topSpeedKmh || 0,
          reactionMs: hostTelemetry.reactionMs || 0,
          falseStart: hostTelemetry.falseStart,
        },
        guest: {
          uid: activeRoom.guestUid,
          setup: activeRoom.guestSetup,
          claimedTimeS: guestTelemetry.elapsedS || 999,
          claimedTopSpeedKmh: guestTelemetry.topSpeedKmh || 0,
          reactionMs: guestTelemetry.reactionMs || 0,
          falseStart: guestTelemetry.falseStart,
        },
        claimedWinnerUid:
          hostTelemetry.falseStart && !guestTelemetry.falseStart
            ? activeRoom.guestUid
            : guestTelemetry.falseStart && !hostTelemetry.falseStart
              ? activeRoom.hostUid
              : hostTelemetry.elapsedS < guestTelemetry.elapsedS
                ? activeRoom.hostUid
                : activeRoom.guestUid,
      };

      const localCheck = validateRaceResult(payload);
      winnerUid = localCheck.winnerUid || '';
      if (localCheck.reason) verificationNote = localCheck.reason;

      try {
        const resp = await fetch('/api/multiplayer/validate-race', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (resp.ok) {
          const serverRes = (await resp.json()) as {
            winnerUid: string | null;
            valid: boolean;
            reason?: string;
          };
          verified = 'server';
          winnerUid = serverRes.winnerUid || '';
          verificationNote = serverRes.reason || 'Server-Physik verifiziert';
        }
      } catch {
        // Offline / Capacitor APK without backend reachability falls back to deterministic local physics check
      }

      try {
        await updateDoc(doc(db, 'raceRooms', activeRoom.roomCode), {
          ...(isHost ? { hostState: finalOwnTelemetry } : { guestState: finalOwnTelemetry }),
          status: 'finished',
          winnerUid,
          verified,
          verificationNote: verificationNote.slice(0, 180),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('finalizeRace room update error:', err);
      }

      // Persist match record once using deterministic raceId = roomCode
      try {
        const histRef = doc(db, 'raceHistory', activeRoom.roomCode);
        const existingHist = await getDoc(histRef);
        if (!existingHist.exists()) {
          await setDoc(histRef, {
            id: activeRoom.roomCode,
            roomCode: activeRoom.roomCode,
            participants: [activeRoom.hostUid, activeRoom.guestUid],
            hostUid: activeRoom.hostUid,
            hostName: activeRoom.hostName,
            hostVehicle: (activeRoom.hostVehicleSummary?.vehicleName || 'Scooter').slice(0, 64),
            hostPeakPs: Number((activeRoom.hostVehicleSummary?.peakPs || 0).toFixed(1)),
            hostTimeS: Number(Math.min(999, Math.max(0, hostTelemetry.elapsedS || 0)).toFixed(3)),
            hostTopSpeedKmh: Number(Math.min(260, Math.max(0, hostTelemetry.topSpeedKmh || 0)).toFixed(1)),
            hostReactionMs: Math.round(Math.min(5000, Math.max(0, hostTelemetry.reactionMs || 0))),
            hostFalseStart: Boolean(hostTelemetry.falseStart),
            guestUid: activeRoom.guestUid,
            guestName: activeRoom.guestName,
            guestVehicle: (activeRoom.guestVehicleSummary?.vehicleName || 'Scooter').slice(0, 64),
            guestPeakPs: Number((activeRoom.guestVehicleSummary?.peakPs || 0).toFixed(1)),
            guestTimeS: Number(Math.min(999, Math.max(0, guestTelemetry.elapsedS || 0)).toFixed(3)),
            guestTopSpeedKmh: Number(Math.min(260, Math.max(0, guestTelemetry.topSpeedKmh || 0)).toFixed(1)),
            guestReactionMs: Math.round(Math.min(5000, Math.max(0, guestTelemetry.reactionMs || 0))),
            guestFalseStart: Boolean(guestTelemetry.falseStart),
            winnerUid,
            trackDistanceM: activeRoom.trackDistanceM,
            verified,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.warn('raceHistory create skipped:', err);
      }
    },
    [currentUid, activeRoom, publishRaceTelemetry]
  );

  const requestRematch = useCallback(async () => {
    if (!currentUid || !activeRoom || !profile) return;
    if (activeRoom.rematchRoomCode) {
      await joinRaceRoomByCode(activeRoom.rematchRoomCode);
      return;
    }
    const newCode = await createRaceRoom(activeRoom.trackDistanceM);
    if (!newCode) return;
    try {
      await updateDoc(doc(db, 'raceRooms', activeRoom.roomCode), {
        rematchRoomCode: newCode,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal
    }
    // Automatically invite opponent into the rematch room
    const opponentUid =
      activeRoom.hostUid === currentUid ? activeRoom.guestUid : activeRoom.hostUid;
    if (opponentUid) {
      try {
        const inviteId = `${newCode}_${opponentUid}`;
        await setDoc(doc(db, 'raceInvites', inviteId), {
          id: inviteId,
          roomCode: newCode,
          fromUid: currentUid,
          fromUsername: profile.username,
          fromName: profile.displayName,
          fromVehicle: vehicleNameRef.current.slice(0, 64),
          toUid: opponentUid,
          trackDistanceM: activeRoom.trackDistanceM,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal
      }
    }
  }, [currentUid, activeRoom, profile, createRaceRoom, joinRaceRoomByCode]);

  const leaveRaceRoom = useCallback(() => {
    setActiveRoomCode(null);
    setActiveRoom(null);
  }, []);

  // === Song Suggestions ===
  const sendSongSuggestion = useCallback(
    async (
      friend: { friendUid: string; friendUsername: string },
      payload: {
        source: 'spotify' | 'local';
        trackId: string;
        trackUri: string;
        trackTitle: string;
        trackArtist: string;
        coverUrl: string;
        message?: string;
      }
    ): Promise<boolean> => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst anmelden und Profil einrichten.');
        return false;
      }
      if (!payload.trackTitle.trim()) {
        setError('Kein Song ausgewählt.');
        return false;
      }
      setError(null);
      const id = `sug_${currentUid}_${friend.friendUid}_${Date.now().toString(36)}`;
      try {
        await setDoc(doc(db, 'songSuggestions', id), {
          id,
          fromUid: currentUid,
          fromUsername: profile.username,
          fromDisplayName: profile.displayName,
          toUid: friend.friendUid,
          source: payload.source,
          trackId: payload.trackId.slice(0, 128),
          trackUri: payload.trackUri.slice(0, 200),
          trackTitle: payload.trackTitle.trim().slice(0, 140),
          trackArtist: payload.trackArtist.trim().slice(0, 140),
          coverUrl: payload.coverUrl.slice(0, 400),
          message: (payload.message || '').trim().slice(0, 220),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Songvorschlag „${payload.trackTitle}“ an @${friend.friendUsername} gesendet!`);
        return true;
      } catch (err) {
        console.warn('sendSongSuggestion error:', err);
        setError('Songvorschlag konnte nicht gesendet werden.');
        return false;
      }
    },
    [currentUid, profile]
  );

  const acceptSongSuggestion = useCallback(
    async (suggestion: SongSuggestionDoc) => {
      if (!currentUid) return;
      try {
        await updateDoc(doc(db, 'songSuggestions', suggestion.id), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('acceptSongSuggestion error:', err);
      }
    },
    [currentUid]
  );

  const declineSongSuggestion = useCallback(
    async (suggestion: SongSuggestionDoc) => {
      if (!currentUid) return;
      try {
        await updateDoc(doc(db, 'songSuggestions', suggestion.id), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('declineSongSuggestion error:', err);
      }
    },
    [currentUid]
  );

  // === Online Open World ===
  const writeOwnWorldPlayer = useCallback(
    async (code: string, pose: OpenWorldPoseInput) => {
      if (!currentUid || !profile) return;
      const safeSetup = sanitizeTuningSetup(setupRef.current);
      await setDoc(doc(db, 'openWorldSessions', code, 'players', currentUid), {
        uid: currentUid,
        username: profile.username,
        displayName: profile.displayName.slice(0, 24),
        avatarColor: (profile.avatarColor || '#9333ea').slice(0, 16),
        x: Number(Math.min(180, Math.max(-180, pose.x)).toFixed(2)),
        z: Number(Math.min(180, Math.max(-180, pose.z)).toFixed(2)),
        headingRad: Number(Math.min(9.9, Math.max(-9.9, pose.headingRad)).toFixed(3)),
        speedMs: Number(Math.min(80, Math.max(-10, pose.speedMs)).toFixed(2)),
        wheelieRad: Number(Math.min(1.15, Math.max(-0.4, pose.wheelieRad)).toFixed(3)),
        leanRad: Number(Math.min(1.15, Math.max(-1.15, pose.leanRad)).toFixed(3)),
        vehicleId: safeSetup.vehicleId.slice(0, 64),
        vehicleName: vehicleNameRef.current.slice(0, 64),
        setup: safeSetup,
        peakPs: Number(Math.min(60, Math.max(0, peakPsRef.current)).toFixed(1)),
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    },
    [currentUid, profile]
  );

  const createOpenWorldSession = useCallback(
    async (rawName: string, isPrivate: boolean): Promise<string | null> => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst anmelden und Profil einrichten.');
        return null;
      }
      setError(null);
      const code = generateRoomCode();
      const rawTrimmed = rawName.trim().slice(0, 36);
      const name = (rawTrimmed || `${profile.displayName}s Welt`).slice(0, 40);
      try {
        await setDoc(doc(db, 'openWorldSessions', code), {
          worldCode: code,
          name,
          hostUid: currentUid,
          hostName: profile.displayName.slice(0, 24),
          hostUsername: profile.username,
          isPrivate,
          allowedUids: [currentUid],
          status: 'active',
          maxPlayers: 10,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await writeOwnWorldPlayer(code, {
          x: 12.5,
          z: 0,
          headingRad: Math.PI,
          speedMs: 0,
          wheelieRad: 0,
          leanRad: 0,
        });
        setActiveWorldCode(code);
        setNotice(`Open World ${code} erstellt!`);
        return code;
      } catch (err) {
        console.warn('createOpenWorldSession error:', err);
        setError('Open World konnte nicht erstellt werden.');
        return null;
      }
    },
    [currentUid, profile, writeOwnWorldPlayer]
  );

  const joinOpenWorldSession = useCallback(
    async (rawCode: string): Promise<boolean> => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst anmelden und Profil einrichten.');
        return false;
      }
      const code = rawCode.trim().toUpperCase();
      if (!isValidRoomCode(code)) {
        setError('Ungültiger Welt-Code (6 Zeichen).');
        return false;
      }
      setError(null);
      try {
        const snap = await getDoc(doc(db, 'openWorldSessions', code));
        if (!snap.exists()) {
          setError(`Open World ${code} existiert nicht.`);
          return false;
        }
        await writeOwnWorldPlayer(code, {
          x: -12.5,
          z: 0,
          headingRad: 0,
          speedMs: 0,
          wheelieRad: 0,
          leanRad: 0,
        });
        setActiveWorldCode(code);
        setNotice(`Open World ${code} beigetreten!`);
        return true;
      } catch (err) {
        console.warn('joinOpenWorldSession error:', err);
        setError('Beitritt zur Open World fehlgeschlagen (prüfe Einladung bei privater Welt).');
        return false;
      }
    },
    [currentUid, profile, writeOwnWorldPlayer]
  );

  const leaveOpenWorldSession = useCallback(async () => {
    const code = activeWorldCodeRef.current;
    setActiveWorldCode(null);
    setActiveWorldSession(null);
    setRawWorldPlayers([]);
    if (!currentUid || !code) return;
    try {
      await deleteDoc(doc(db, 'openWorldSessions', code, 'players', currentUid));
    } catch {
      // Ignore cleanup error if offline
    }
  }, [currentUid]);

  const sendOpenWorldInvite = useCallback(
    async (friend: FriendshipDoc, worldCodeOverride?: string): Promise<string | null> => {
      if (!currentUid || !profile) {
        setError('Bitte zuerst Profil einrichten.');
        return null;
      }
      setError(null);
      let code = worldCodeOverride || activeWorldCodeRef.current;
      let worldName = activeWorldSession?.name || `${profile.displayName}s Open World`;
      if (!code) {
        code = await createOpenWorldSession(worldName, false);
      }
      if (!code) return null;
      // Grant access if host invites a friend into a private Open World
      if (activeWorldSession && activeWorldSession.worldCode === code && activeWorldSession.isPrivate && activeWorldSession.hostUid === currentUid) {
        try {
          await updateDoc(doc(db, 'openWorldSessions', code), {
            allowedUids: arrayUnion(friend.friendUid),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal
        }
      }
      const inviteId = `ow_${code}_${friend.friendUid}`;
      try {
        await setDoc(doc(db, 'openWorldInvites', inviteId), {
          id: inviteId,
          worldCode: code,
          worldName: worldName.slice(0, 60),
          fromUid: currentUid,
          fromUsername: profile.username,
          fromName: profile.displayName,
          fromVehicle: vehicleNameRef.current.slice(0, 64),
          toUid: friend.friendUid,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Open-World-Einladung (${code}) an @${friend.friendUsername} gesendet!`);
        return code;
      } catch (err) {
        console.warn('sendOpenWorldInvite error:', err);
        setError('Open-World-Einladung konnte nicht gesendet werden.');
        return null;
      }
    },
    [currentUid, profile, activeWorldSession, createOpenWorldSession]
  );

  const acceptOpenWorldInvite = useCallback(
    async (invite: OpenWorldInviteDoc): Promise<boolean> => {
      if (!currentUid) return false;
      const ok = await joinOpenWorldSession(invite.worldCode);
      if (ok) {
        try {
          await updateDoc(doc(db, 'openWorldInvites', invite.id), {
            status: 'accepted',
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal
        }
      }
      return ok;
    },
    [currentUid, joinOpenWorldSession]
  );

  const declineOpenWorldInvite = useCallback(
    async (invite: OpenWorldInviteDoc) => {
      if (!currentUid) return;
      try {
        await updateDoc(doc(db, 'openWorldInvites', invite.id), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('declineOpenWorldInvite error:', err);
      }
    },
    [currentUid]
  );

  const publishOpenWorldPose = useCallback(
    (pose: OpenWorldPoseInput, force = false) => {
      const code = activeWorldCodeRef.current;
      if (!currentUid || !code || !hasProfileRef.current) return;
      const now = Date.now();
      if (!force && now - lastWorldPoseWriteRef.current < OPEN_WORLD_SYNC_INTERVAL_MS) return;
      lastWorldPoseWriteRef.current = now;
      void writeOwnWorldPlayer(code, pose).catch(() => {
        setWorldConnected(false);
      });
    },
    [currentUid, writeOwnWorldPlayer]
  );

  const startDragRaceFromOpenWorld = useCallback(
    async (target: { uid: string; username: string }, distanceM: TrackDistanceM = 200): Promise<string | null> => {
      if (!currentUid || !profile) return null;
      const code = await createRaceRoom(distanceM);
      if (!code) return null;
      const inviteId = `${code}_${target.uid}`;
      try {
        await setDoc(doc(db, 'raceInvites', inviteId), {
          id: inviteId,
          roomCode: code,
          fromUid: currentUid,
          fromUsername: profile.username,
          fromName: profile.displayName,
          fromVehicle: vehicleNameRef.current.slice(0, 64),
          toUid: target.uid,
          trackDistanceM: distanceM,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Drag-Race-Challenge (${distanceM}m) an @${target.username} gesendet!`);
      } catch {
        // Non-fatal
      }
      await leaveOpenWorldSession();
      return code;
    },
    [currentUid, profile, createRaceRoom, leaveOpenWorldSession]
  );

  const clearError = useCallback(() => setError(null), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  return {
    authReady,
    firebaseUser,
    isAuthenticatedUser,
    authBusy,
    error,
    notice,
    clearError,
    clearNotice,
    profile,
    profileLoaded,
    friends,
    incomingRequests,
    outgoingRequests,
    incomingInvites,
    outgoingInvites,
    incomingSongSuggestions,
    outgoingSongSuggestions,
    incomingWorldInvites,
    publicOpenWorlds,
    activeWorldCode,
    activeWorldSession,
    activeWorldPlayers,
    worldConnected,
    pendingNotificationCount,
    raceHistory,
    activeRoomCode,
    activeRoom,
    searchResults,
    searching,
    signInWithEmail,
    registerWithEmail,
    resetPassword,
    signOutAccount,
    claimUsername,
    searchUsersByUsername,
    sendFriendRequest,
    acceptFriendRequest,
    declineFriendRequest,
    removeFriend,
    createRaceRoom,
    joinRaceRoomByCode,
    sendRaceInvite,
    acceptRaceInvite,
    declineRaceInvite,
    syncMySetupToRoom,
    setRoomReady,
    setRoomDistance,
    startRaceCountdown,
    publishRaceTelemetry,
    finalizeRace,
    requestRematch,
    leaveRaceRoom,
    sendSongSuggestion,
    acceptSongSuggestion,
    declineSongSuggestion,
    createOpenWorldSession,
    joinOpenWorldSession,
    leaveOpenWorldSession,
    sendOpenWorldInvite,
    acceptOpenWorldInvite,
    declineOpenWorldInvite,
    publishOpenWorldPose,
    startDragRaceFromOpenWorld,
  };
}

export type SocialMultiplayerApi = ReturnType<typeof useSocialMultiplayer>;
