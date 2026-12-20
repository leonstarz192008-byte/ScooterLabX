import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Music, Trophy, User, Users, Volume2, VolumeX, Flag } from 'lucide-react';
import { engineSound } from './audio/engineSound';
import { MusicPlayerState, musicPlayer } from './audio/musicPlayer';
import { CommunityModal } from './components/CommunityModal';
import { ControlDock } from './components/ControlDock';
import { DriveHud } from './components/DriveHud';
import { ModMenuModal } from './components/ModMenuModal';
import { MultiplayerHub, MultiplayerTab } from './components/MultiplayerHub';
import { MusicMiniBar, MusicPanel } from './components/MusicPanel';
import { OpenWorldHud } from './components/OpenWorldHud';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SocialToasts } from './components/SocialToasts';
import { SongSuggestModal } from './components/SongSuggestModal';
import { SoundPopover } from './components/SoundPopover';
import { formatEur } from './data/economy';
import { useAccount } from './hooks/useAccount';
import { usePlayerCount } from './hooks/usePlayerCount';
import { FriendshipDoc, useSocialMultiplayer } from './hooks/useSocialMultiplayer';
import { DEFAULT_MOD_SETTINGS, ModSettings } from './types/mods';
import {
  createDefaultSetup,
  SETUP_PRESETS,
} from './data/parts';
import { getVehicleById, VEHICLES } from './data/vehicles';
import {
  computeSetupMetrics,
  createInitialSimState,
  evaluateEngineAtRpm,
  msToKmh,
  requestManualShift,
  resolveSetupParams,
  stepSimulation,
} from './physics/engine';
import { resolveCityCollision } from './physics/chase';
import { resolveOpenWorldCollision } from './physics/openWorld';
import {
  CustomModelKind,
  CustomModelMeta,
  deleteCustomModel,
  fetchModelBytesFromUrl,
  loadAllCustomModelMeta,
  makeModelSlotKey,
  saveCustomModel,
} from './storage/customModelStore';
import {
  deleteSavedBuild,
  loadSavedBuilds,
  saveBuildToStorage,
} from './storage/savedBuilds';
import { parseGlbFromBytes } from './three/customModelLoader';
import {
  OnlineRaceVisualState,
  OpenWorldVisualState,
  ScooterViewport,
} from './three/ScooterViewport';
import {
  AudioStatusInfo,
  CameraPreset,
  DEFAULT_PLATE_CONFIG,
  DriveMode,
  DynoRunState,
  PartCategory,
  PlateConfig,
  SavedBuild,
  SimInputs,
  SimState,
  TuningSetup,
  ViewMode,
  XrayMode,
} from './types/scooter';

const NAV_TABS: Array<{ id: ViewMode; label: string }> = [
  { id: 'garage', label: 'Garage' },
  { id: 'tuning', label: 'Tuning' },
  { id: 'dyno', label: 'Prüfstand' },
  { id: 'drive', label: 'Testfahrt' },
];

const PLATE_STORAGE_KEY = 'scooterlab_plate_v1';

function loadPlateConfig(): PlateConfig {
  try {
    const raw = localStorage.getItem(PLATE_STORAGE_KEY);
    if (!raw) return DEFAULT_PLATE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<PlateConfig>;
    return {
      style: parsed.style === 'off' || parsed.style === 'schleifer' ? parsed.style : 'normal',
      textTop: typeof parsed.textTop === 'string' ? parsed.textTop.slice(0, 4) : DEFAULT_PLATE_CONFIG.textTop,
      textBottom: typeof parsed.textBottom === 'string' ? parsed.textBottom.slice(0, 4) : DEFAULT_PLATE_CONFIG.textBottom,
      yearColor:
        parsed.yearColor === 'green' || parsed.yearColor === 'black' ? parsed.yearColor : 'blue',
    };
  } catch {
    return DEFAULT_PLATE_CONFIG;
  }
}

export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('garage');
  const [driveMode, setDriveMode] = useState<DriveMode>('drag');
  const [plateConfig, setPlateConfig] = useState<PlateConfig>(() => loadPlateConfig());
  const [customModels, setCustomModels] = useState<CustomModelMeta[]>([]);
  const [customModelsVersion, setCustomModelsVersion] = useState(0);
  const [xrayMode, setXrayMode] = useState<XrayMode>('solid');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('hero');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [soundOpen, setSoundOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [musicState, setMusicState] = useState<MusicPlayerState>(() => musicPlayer.getState());
  const [autoShift, setAutoShift] = useState(true);
  const [gasLocked, setGasLocked] = useState(false);
  const [savedBuilds, setSavedBuilds] = useState<SavedBuild[]>(() => loadSavedBuilds());
  const playerCount = usePlayerCount();
  const account = useAccount();
  const [communityOpen, setCommunityOpen] = useState(false);
  const [communityTab, setCommunityTab] = useState<'leaderboard' | 'friends' | 'account'>('leaderboard');
  const [multiplayerOpen, setMultiplayerOpen] = useState(false);
  const [multiplayerTab, setMultiplayerTab] = useState<MultiplayerTab>('openworld');
  const [openWorldActive, setOpenWorldActive] = useState(false);
  const [openWorldCruise, setOpenWorldCruise] = useState(false);
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [suggestFriend, setSuggestFriend] = useState<FriendshipDoc | null>(null);
  const [modOpen, setModOpen] = useState(false);
  const [modUnlocked, setModUnlocked] = useState(false);
  const [modSettings, setModSettings] = useState<ModSettings>(DEFAULT_MOD_SETTINGS);
  const logoTapRef = useRef<{ count: number; lastTs: number }>({ count: 0, lastTs: 0 });

  // Initialize with Yamaha Aerox R 50 in stock configuration (user can switch to any of 20 models!)
  const [setup, setSetup] = useState<TuningSetup>(() => createDefaultSetup(VEHICLES[0]));

  const vehicle = useMemo(() => getVehicleById(setup.vehicleId), [setup.vehicleId]);
  const params = useMemo(() => resolveSetupParams(setup), [setup]);
  const metrics = useMemo(() => computeSetupMetrics(setup), [setup]);

  // Real Firebase Auth + Firestore Social, Friends, Open World & Online Drag Race Multiplayer
  const socialActivity = openWorldActive ? 'openworld' : multiplayerOpen ? 'drag' : viewMode;
  const social = useSocialMultiplayer({
    activity: socialActivity,
    vehicle,
    setup,
    metrics,
  });

  const openWorldRef = useRef<OpenWorldVisualState | null>(null);
  const openWorldActiveRef = useRef(openWorldActive);
  openWorldActiveRef.current = openWorldActive;
  const openWorldCruiseRef = useRef(openWorldCruise);
  openWorldCruiseRef.current = openWorldCruise;
  const openWorldControlsRef = useRef({
    throttle: false,
    brake: false,
    wheelie: false,
    steerLeft: false,
    steerRight: false,
    shiftUp: false,
    shiftDown: false,
    cruise: false,
  });
  const publishOpenWorldPoseRef = useRef(social.publishOpenWorldPose);
  publishOpenWorldPoseRef.current = social.publishOpenWorldPose;

  // Keep live remote players synced into ref for 60 FPS Three.js rendering (no React re-render per frame!)
  useEffect(() => {
    if (!openWorldActive || !social.activeWorldCode) {
      openWorldRef.current = null;
      return;
    }
    const myUid = social.profile?.uid || '';
    openWorldRef.current = {
      active: true,
      players: social.activeWorldPlayers
        .filter((p) => p.uid !== myUid)
        .map((p) => ({
          uid: p.uid,
          username: p.username,
          vehicleLabel: p.vehicleName,
          powerHp: p.peakPs,
          setup: p.setup,
          x: p.x,
          z: p.z,
          headingRad: p.headingRad,
          speedMs: p.speedMs,
          wheelieRad: p.wheelieRad,
          leanRad: p.leanRad,
        })),
    };
  }, [openWorldActive, social.activeWorldCode, social.activeWorldPlayers, social.profile?.uid]);

  // Keyboard driving controls for Open World
  useEffect(() => {
    if (!openWorldActive) return;
    const onKey = (down: boolean) => (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const c = openWorldControlsRef.current;
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          c.throttle = down;
          break;
        case 'KeyS':
        case 'ArrowDown':
          c.brake = down;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          c.steerLeft = down;
          break;
        case 'KeyD':
        case 'ArrowRight':
          c.steerRight = down;
          break;
        case 'Space':
          c.wheelie = down;
          break;
        case 'KeyE':
          if (down) c.shiftUp = true;
          break;
        case 'KeyQ':
          if (down) c.shiftDown = true;
          break;
      }
    };
    const kd = onKey(true);
    const ku = onKey(false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, [openWorldActive]);

  const onlineRaceRef = useRef<OnlineRaceVisualState | null>(null);
  const onlineRaceActive = Boolean(
    multiplayerOpen &&
      social.isAuthenticatedUser &&
      social.profile &&
      social.activeRoom &&
      (social.activeRoom.status === 'countdown' ||
        social.activeRoom.status === 'racing' ||
        social.activeRoom.status === 'finished')
  );
  useEffect(() => {
    if (!onlineRaceActive) {
      onlineRaceRef.current = null;
    }
  }, [onlineRaceActive]);

  // Audio state synced truthfully with AudioContext
  const [audioStatus, setAudioStatus] = useState<AudioStatusInfo>(() => engineSound.getStatusInfo());
  const [previewingExhaustId, setPreviewingExhaustId] = useState<string | null>(null);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => engineSound.subscribe(setAudioStatus), []);
  useEffect(() => musicPlayer.subscribe(setMusicState), []);
  useEffect(() => {
    engineSound.setProfileFromSetup(params, setup.parts.exhaust);
  }, [params, setup.parts.exhaust]);
  useEffect(() => {
    return () => {
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
    };
  }, []);

  useEffect(() => {
    void loadAllCustomModelMeta().then(setCustomModels);
  }, []);

  // Refs for high-frequency 60Hz physics & rendering without React re-render overhead
  const paramsRef = useRef(params);
  const metricsRef = useRef(metrics);
  const viewModeRef = useRef(viewMode);
  const driveModeRef = useRef(driveMode);
  const autoShiftRef = useRef(autoShift);
  const gasLockedRef = useRef(gasLocked);
  const modSettingsRef = useRef(modSettings);
  const earnCashRef = useRef(account.earnCash);
  const recordDriveStatsRef = useRef(account.recordDriveStats);
  paramsRef.current = params;
  metricsRef.current = metrics;
  viewModeRef.current = viewMode;
  driveModeRef.current = driveMode;
  autoShiftRef.current = autoShift;
  gasLockedRef.current = gasLocked;
  modSettingsRef.current = modSettings;
  earnCashRef.current = account.earnCash;
  recordDriveStatsRef.current = account.recordDriveStats;

  const inputsRef = useRef<SimInputs>({
    throttle: 0,
    brake: 0,
    rearBrake: 0,
    clutch: 0,
    leanBack: false,
    steer: 0,
  });

  const simStateRef = useRef<SimState>(createInitialSimState(params));
  const [hudSim, setHudSim] = useState<SimState>(() => createInitialSimState(params));

  // Dyno sweep state
  const dynoActiveRef = useRef(false);
  const dynoRpmRef = useRef(params.idleRpm);
  const dynoSpeedMsRef = useRef(0);
  const dynoProgressRef = useRef(0);
  const [dynoState, setDynoState] = useState<DynoRunState>(() => ({
    active: false,
    finished: false,
    progress: 0,
    currentRpm: params.idleRpm,
    currentKmh: 0,
    currentPs: 0,
    currentKw: 0,
    currentNm: 0,
    peakPs: 0,
    peakNm: 0,
    samples: [],
  }));

  // Reset simulation cleanly when switching vehicles or setup changes while parked
  const resetDriveState = useCallback(() => {
    setGasLocked(false);
    gasLockedRef.current = false;
    inputsRef.current = {
      throttle: 0,
      brake: 0,
      rearBrake: 0,
      clutch: 0,
      leanBack: false,
      steer: 0,
    };
    const fresh = createInitialSimState(paramsRef.current);
    simStateRef.current = fresh;
    setHudSim(fresh);
  }, []);

  // Re-initialize dyno curve preview whenever setup changes
  useEffect(() => {
    dynoActiveRef.current = false;
    dynoProgressRef.current = 0;
    dynoRpmRef.current = params.idleRpm;
    dynoSpeedMsRef.current = 0;
    setDynoState({
      active: false,
      finished: false,
      progress: 0,
      currentRpm: params.idleRpm,
      currentKmh: 0,
      currentPs: 0,
      currentKw: 0,
      currentNm: 0,
      peakPs: 0,
      peakNm: 0,
      samples: [],
    });
    if (viewModeRef.current !== 'drive') {
      resetDriveState();
    }
  }, [params, resetDriveState]);

  // Unified physics + audio loop (runs smoothly in Testfahrt and Dyno, idles gently in Garage/Tuning)
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let lastHudPush = 0;
    let lastGear = 1;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const mode = viewModeRef.current;
      const p = paramsRef.current;
      const m = metricsRef.current;

      if (onlineRaceRef.current?.active) {
        const raceSim = simStateRef.current;
        engineSound.update({
          rpm: raceSim.rpm,
          idleRpm: p.idleRpm,
          revLimitRpm: p.revLimitRpm,
          throttle: raceSim.throttleSmooth,
          load: raceSim.load,
          displacementCc: p.displacementCc,
          exhaustResonance: p.exhaustResonance,
          soundTimbre: p.soundTimbre,
        });
      } else if (openWorldActiveRef.current) {
        const c = openWorldControlsRef.current;
        if (c.shiftUp) {
          c.shiftUp = false;
          const shifted = requestManualShift(simStateRef.current, p, 1);
          if (shifted.gear !== simStateRef.current.gear) {
            engineSound.playShiftCut();
            simStateRef.current = shifted;
          }
        }
        if (c.shiftDown) {
          c.shiftDown = false;
          simStateRef.current = requestManualShift(simStateRef.current, p, -1);
        }
        const effectiveInputs: SimInputs = {
          throttle: c.throttle || (openWorldCruiseRef.current && !c.brake) ? 1 : 0,
          brake: c.brake ? 1 : 0,
          rearBrake: 0,
          clutch: 0,
          leanBack: c.wheelie,
          steer: (c.steerRight ? 1 : 0) - (c.steerLeft ? 1 : 0),
        };
        let next = stepSimulation(
          simStateRef.current,
          p,
          effectiveInputs,
          dt,
          autoShiftRef.current,
          modSettingsRef.current,
          true
        );
        const col = resolveOpenWorldCollision(next.worldX, next.worldZ, 0.85);
        if (col.hit) {
          next = {
            ...next,
            worldX: col.x,
            worldZ: col.z,
            speedMs: next.speedMs * 0.45,
          };
        }
        if (next.gear !== lastGear && next.gear > lastGear && p.vehicle.drivetrain === 'manual') {
          engineSound.playShiftCut();
        }
        lastGear = next.gear;
        simStateRef.current = next;

        publishOpenWorldPoseRef.current({
          x: next.worldX,
          z: next.worldZ,
          headingRad: next.worldHeadingRad,
          speedMs: next.speedMs,
          wheelieRad: next.wheelieAngleRad,
          leanRad: next.leanAngleRad,
        });

        engineSound.update({
          rpm: next.rpm,
          idleRpm: p.idleRpm,
          revLimitRpm: p.revLimitRpm,
          throttle: next.throttleSmooth,
          load: next.load,
          displacementCc: p.displacementCc,
          exhaustResonance: p.exhaustResonance,
          soundTimbre: p.soundTimbre,
        });

        if (now - lastHudPush >= 75) {
          lastHudPush = now;
          setHudSim(next);
        }
      } else if (mode === 'drive') {
        const isChase = driveModeRef.current === 'chase';
        const rawInputs = inputsRef.current;
        const effectiveInputs: SimInputs =
          gasLockedRef.current && rawInputs.brake < 0.1
            ? { ...rawInputs, throttle: 1 }
            : rawInputs;
        let next = stepSimulation(
          simStateRef.current,
          p,
          effectiveInputs,
          dt,
          autoShiftRef.current,
          modSettingsRef.current,
          isChase
        );
        if (isChase) {
          const col = resolveCityCollision(next.worldX, next.worldZ, 0.85);
          if (col.hit) {
            next = {
              ...next,
              worldX: col.x,
              worldZ: col.z,
              speedMs: next.speedMs * 0.45,
            };
          }
        }
        if (next.crashed && gasLockedRef.current) {
          gasLockedRef.current = false;
          setGasLocked(false);
        }
        if (next.bankedCashDelta > 0) {
          earnCashRef.current(next.bankedCashDelta);
          recordDriveStatsRef.current(next.peakRecordedKmh, next.bestRunWheelieS, next.peakWheelieDeg);
        }
        if (next.gear !== lastGear && next.gear > lastGear && p.vehicle.drivetrain === 'manual') {
          engineSound.playShiftCut();
        }
        lastGear = next.gear;
        simStateRef.current = next;

        engineSound.update({
          rpm: next.rpm,
          idleRpm: p.idleRpm,
          revLimitRpm: p.revLimitRpm,
          throttle: next.throttleSmooth,
          load: next.load,
          displacementCc: p.displacementCc,
          exhaustResonance: p.exhaustResonance,
          soundTimbre: p.soundTimbre,
        });

        if (now - lastHudPush >= 75) {
          lastHudPush = now;
          setHudSim(next);
        }
      } else if (mode === 'dyno' && dynoActiveRef.current) {
        dynoProgressRef.current = Math.min(1, dynoProgressRef.current + dt / 5.2);
        const prog = dynoProgressRef.current;
        const startRpm = Math.max(2500, Math.round((p.idleRpm * 1.4) / 100) * 100);
        const rpm = startRpm + (p.revLimitRpm - startRpm) * prog;
        const out = evaluateEngineAtRpm(p, rpm);
        const speedKmh = m.theoreticalTopSpeedKmh * (0.28 + 0.72 * prog);
        const speedMs = speedKmh / 3.6;
        dynoRpmRef.current = rpm;
        dynoSpeedMsRef.current = speedMs;

        engineSound.update({
          rpm,
          idleRpm: p.idleRpm,
          revLimitRpm: p.revLimitRpm,
          throttle: prog < 0.98 ? 1.0 : 0.0,
          load: 0.95,
          displacementCc: p.displacementCc,
          exhaustResonance: p.exhaustResonance,
          soundTimbre: p.soundTimbre,
        });

        if (now - lastHudPush >= 65 || prog >= 1) {
          lastHudPush = now;
          const upTo = m.curve.filter((pt) => pt.rpm <= rpm);
          let pkPs = 0;
          let pkNm = 0;
          for (const pt of upTo) {
            if (pt.ps > pkPs) pkPs = pt.ps;
            if (pt.nm > pkNm) pkNm = pt.nm;
          }
          const done = prog >= 1;
          if (done) {
            dynoActiveRef.current = false;
            dynoSpeedMsRef.current = 0;
          }
          setDynoState({
            active: !done,
            finished: done,
            progress: prog,
            currentRpm: rpm,
            currentKmh: speedKmh,
            currentPs: out.ps,
            currentKw: out.kw,
            currentNm: out.nm,
            peakPs: pkPs,
            peakNm: pkNm,
            samples: done ? m.curve : upTo,
          });
        }
      } else {
        // Gentle live idle soundtrack when engine sound is enabled in Garage/Tuning/Dyno
        engineSound.update({
          rpm: p.idleRpm,
          idleRpm: p.idleRpm,
          revLimitRpm: p.revLimitRpm,
          throttle: 0,
          load: 0.05,
          displacementCc: p.displacementCc,
          exhaustResonance: p.exhaustResonance,
          soundTimbre: p.soundTimbre,
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Keyboard controls for driving, shifting, wheelie, reset & dock toggle
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;

      if (code === 'F9') {
        e.preventDefault();
        setModOpen((prev) => !prev);
        return;
      }

      if (code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
        return;
      }

      if (onlineRaceRef.current?.active || viewModeRef.current !== 'drive') return;

      if (code === 'KeyW' || code === 'ArrowUp') {
        e.preventDefault();
        inputsRef.current = { ...inputsRef.current, throttle: 1 };
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        e.preventDefault();
        inputsRef.current = { ...inputsRef.current, brake: 1, rearBrake: 0.6 };
      } else if (code === 'Space') {
        e.preventDefault();
        inputsRef.current = { ...inputsRef.current, leanBack: true };
      } else if (code === 'KeyA' || code === 'ArrowLeft') {
        inputsRef.current = { ...inputsRef.current, steer: -1 };
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        inputsRef.current = { ...inputsRef.current, steer: 1 };
      } else if (code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight') {
        const next = requestManualShift(simStateRef.current, paramsRef.current, 1);
        if (next.gear !== simStateRef.current.gear) {
          engineSound.playShiftCut();
          simStateRef.current = next;
          setHudSim(next);
        }
      } else if (code === 'KeyQ') {
        const next = requestManualShift(simStateRef.current, paramsRef.current, -1);
        if (next.gear !== simStateRef.current.gear) {
          simStateRef.current = next;
          setHudSim(next);
        }
      } else if (code === 'KeyR') {
        resetDriveState();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') {
        if (!gasLockedRef.current) {
          inputsRef.current = { ...inputsRef.current, throttle: 0 };
        }
      } else if (code === 'KeyS' || code === 'ArrowDown') {
        inputsRef.current = { ...inputsRef.current, brake: 0, rearBrake: 0 };
      } else if (code === 'Space') {
        inputsRef.current = { ...inputsRef.current, leanBack: false };
      } else if (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyD' || code === 'ArrowRight') {
        inputsRef.current = { ...inputsRef.current, steer: 0 };
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [resetDriveState]);

  // Handlers
  const handleSelectVehicle = useCallback((vehicleId: string) => {
    const nextVehicle = getVehicleById(vehicleId);
    setSetup((prev) => ({
      ...createDefaultSetup(nextVehicle),
      parts: {
        ...prev.parts,
        // Preserve compatible motor/exhaust setup when browsing models so comparing feels effortless!
        fairingColor: 'paint-oem',
      },
      frontSprocket: nextVehicle.defaultFrontSprocket ?? 13,
      rearSprocket: nextVehicle.defaultRearSprocket ?? 52,
    }));
  }, []);

  const handleSelectPart = useCallback((category: PartCategory, partId: string) => {
    setSetup((prev) => ({
      ...prev,
      parts: {
        ...prev.parts,
        [category]: partId,
      },
    }));
  }, []);

  const handleApplyPreset = useCallback(
    (presetId: string) => {
      const preset = SETUP_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const ownedSet = new Set(account.progression.unlockedParts);
      setSetup((prev) => {
        const target = preset.apply(prev, getVehicleById(prev.vehicleId));
        const filteredParts = { ...prev.parts };
        (Object.keys(target.parts) as PartCategory[]).forEach((cat) => {
          const partId = target.parts[cat];
          if (ownedSet.has(partId)) {
            filteredParts[cat] = partId;
          }
        });
        return {
          ...target,
          parts: filteredParts,
        };
      });
    },
    [account.progression.unlockedParts]
  );

  const handleStartDyno = useCallback(() => {
    dynoProgressRef.current = 0;
    dynoActiveRef.current = true;
    dynoRpmRef.current = Math.max(2500, paramsRef.current.idleRpm * 1.4);
    dynoSpeedMsRef.current = 2.0;
    setDynoState({
      active: true,
      finished: false,
      progress: 0,
      currentRpm: dynoRpmRef.current,
      currentKmh: msToKmh(2.0),
      currentPs: 0,
      currentKw: 0,
      currentNm: 0,
      peakPs: 0,
      peakNm: 0,
      samples: [],
    });
  }, []);

  const handleSetInput = useCallback((patch: Partial<SimInputs>) => {
    inputsRef.current = { ...inputsRef.current, ...patch };
  }, []);

  const handleManualShift = useCallback((dir: 1 | -1) => {
    const next = requestManualShift(simStateRef.current, paramsRef.current, dir);
    if (next.gear !== simStateRef.current.gear) {
      if (dir === 1) engineSound.playShiftCut();
      simStateRef.current = next;
      setHudSim(next);
    }
  }, []);

  const handleSaveBuild = useCallback(
    (name: string) => {
      const updated = saveBuildToStorage(name, setup, metrics.peakPs, metrics.theoreticalTopSpeedKmh);
      setSavedBuilds(updated);
    },
    [setup, metrics]
  );

  const handleLoadBuild = useCallback((build: SavedBuild) => {
    setSetup(build.setup);
  }, []);

  const handleDeleteBuild = useCallback((id: string) => {
    setSavedBuilds(deleteSavedBuild(id));
  }, []);

  const handlePreviewExhaust = useCallback((exhaustId: string) => {
    if (previewTimerRef.current) {
      clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    setPreviewingExhaustId(exhaustId);
    const p = paramsRef.current;
    void engineSound
      .previewExhaust(exhaustId, p.displacementCc, p.revLimitRpm, p.idleRpm)
      .then((durationMs) => {
        if (previewTimerRef.current) {
          clearTimeout(previewTimerRef.current);
        }
        const waitMs = Math.max(850, durationMs || 850);
        previewTimerRef.current = setTimeout(() => {
          setPreviewingExhaustId((prev) => (prev === exhaustId ? null : prev));
          previewTimerRef.current = null;
        }, waitMs);
      });
  }, []);

  const handleUpdatePlate = useCallback((patch: Partial<PlateConfig>) => {
    setPlateConfig((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PLATE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage limits
      }
      return next;
    });
  }, []);

  const handleChangeDriveMode = useCallback(
    (nextMode: DriveMode) => {
      setDriveMode(nextMode);
      driveModeRef.current = nextMode;
      resetDriveState();
    },
    [resetDriveState]
  );

  const handleLoadCustomModelUrl = useCallback(
    async (kind: CustomModelKind, targetId: string, url: string) => {
      try {
        const fetched = await fetchModelBytesFromUrl(url);
        await parseGlbFromBytes(fetched.bytes);
        await saveCustomModel({
          slotKey: makeModelSlotKey(kind, targetId),
          kind,
          targetId,
          sourceLabel: fetched.label,
          sourceUrl: fetched.normalizedUrl,
          bytes: fetched.bytes,
          updatedAt: Date.now(),
        });
        setCustomModels(await loadAllCustomModelMeta());
        setCustomModelsVersion((v) => v + 1);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : '3D-Modell konnte nicht geladen werden.',
        };
      }
    },
    []
  );

  const handleUploadCustomModelFile = useCallback(
    async (kind: CustomModelKind, targetId: string, file: File) => {
      try {
        const bytes = await file.arrayBuffer();
        await parseGlbFromBytes(bytes);
        await saveCustomModel({
          slotKey: makeModelSlotKey(kind, targetId),
          kind,
          targetId,
          sourceLabel: file.name,
          bytes,
          updatedAt: Date.now(),
        });
        setCustomModels(await loadAllCustomModelMeta());
        setCustomModelsVersion((v) => v + 1);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Ungültige .glb/.gltf Datei.',
        };
      }
    },
    []
  );

  const handleDeleteCustomModel = useCallback(async (kind: CustomModelKind, targetId: string) => {
    await deleteCustomModel(makeModelSlotKey(kind, targetId));
    setCustomModels(await loadAllCustomModelMeta());
    setCustomModelsVersion((v) => v + 1);
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0F1115] text-[#F1F5F9]">
      {/* Persistent full-viewport 3D WebGL scene */}
      <ScooterViewport
        setup={setup}
        viewMode={viewMode}
        driveMode={driveMode}
        xrayMode={xrayMode}
        cameraPreset={cameraPreset}
        plateConfig={plateConfig}
        customModelsVersion={customModelsVersion}
        simStateRef={simStateRef}
        dynoActive={dynoState.active}
        dynoActiveRef={dynoActiveRef}
        dynoRpmRef={dynoRpmRef}
        dynoSpeedMsRef={dynoSpeedMsRef}
        onlineRaceActive={onlineRaceActive}
        onlineRaceRef={onlineRaceRef}
        openWorldActive={openWorldActive}
        openWorldRef={openWorldRef}
      />

      {/* Top 3-zone header bar (clean, single-line, zero subtitle clutter) */}
      {!onlineRaceActive && !openWorldActive && (
      <header className="safe-header fixed top-0 left-0 right-0 z-30 min-h-12 sm:h-13 px-3 sm:px-6 pb-1.5 sm:pb-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1 sm:gap-8 bg-[#0c0e13]/88 border-b border-white/[0.06]">
        {/* Zone 1: Brand wordmark (5x tap opens Mod Menu key dialog) + compact live player count */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <span
            onClick={() => {
              const now = Date.now();
              const prev = logoTapRef.current;
              const nextCount = now - prev.lastTs < 1200 ? prev.count + 1 : 1;
              if (nextCount >= 5) {
                logoTapRef.current = { count: 0, lastTs: 0 };
                setModOpen(true);
              } else {
                logoTapRef.current = { count: nextCount, lastTs: now };
              }
            }}
            className="font-display font-bold text-base sm:text-lg tracking-wide text-white whitespace-nowrap shrink-0 select-none cursor-default"
          >
            SCOOTERLAB X
          </span>
          {playerCount !== null && (
            <span
              title={`${playerCount.toLocaleString('de-DE')} Nutzer insgesamt`}
              aria-label={`${playerCount.toLocaleString('de-DE')} Nutzer insgesamt`}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.07] border border-white/10 text-[11px] font-mono-num text-slate-200 whitespace-nowrap shrink-0"
            >
              <Users className="w-3 h-3 text-purple-400 shrink-0" />
              {playerCount.toLocaleString('de-DE')}
            </span>
          )}
        </div>

        {/* Zone 2: Concise single-line navigation tabs (second full-width row on mobile portrait) */}
        <nav aria-label="Hauptnavigation" className="order-3 sm:order-2 w-full sm:w-auto flex items-center justify-between sm:justify-center gap-1 sm:gap-5 border-t border-white/[0.06] sm:border-t-0 pt-1 sm:pt-0">
          {NAV_TABS.map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setViewMode(tab.id);
                  if (tab.id === 'drive') resetDriveState();
                  if (tab.id === 'tuning') setDockCollapsed(false);
                }}
                className={`px-2 py-1 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  active
                    ? 'text-white border-orange-500'
                    : 'text-slate-400 hover:text-slate-100 border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Cash + Leaderboard/Friends + Account + PWA + Audio */}
        <div className="order-2 sm:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setCommunityTab('account');
              setCommunityOpen(true);
            }}
            aria-label="Guthaben und Konto"
            className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 font-mono-num text-[11px] font-semibold whitespace-nowrap shrink-0"
          >
            {formatEur(account.progression.cash)}
          </button>
          <button
            type="button"
            data-testid="open-multiplayer-btn"
            onClick={() => {
              setMultiplayerTab(social.pendingNotificationCount > 0 ? 'invites' : 'race');
              setMultiplayerOpen(true);
              setCommunityOpen(false);
              setSoundOpen(false);
              setMusicOpen(false);
            }}
            aria-label="Online Drag Race und Freunde öffnen"
            className="relative flex items-center gap-1 px-2 py-1.5 rounded-lg bg-purple-600/25 hover:bg-purple-600/40 border border-purple-400/50 text-purple-100 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Flag className="w-3.5 h-3.5 text-purple-300" />
            <span className="hidden md:inline">Online</span>
            {social.pendingNotificationCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-purple-500 text-white text-[9px] font-bold flex items-center justify-center shadow-[0_0_8px_#a855f7]">
                {social.pendingNotificationCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setCommunityTab('leaderboard');
              setCommunityOpen(true);
            }}
            aria-label="Rangliste und Freunde"
            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 hover:text-orange-400 transition-colors shrink-0"
          >
            <Trophy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCommunityTab('account');
              setCommunityOpen(true);
            }}
            aria-label={account.user ? `Profil: ${account.displayName}` : 'Anmelden'}
            className={`relative p-1.5 rounded-lg border transition-colors shrink-0 ${
              account.user
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 text-slate-200'
            }`}
          >
            <User className="w-3.5 h-3.5" />
          </button>
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => {
              setMusicOpen((prev) => !prev);
              setSoundOpen(false);
            }}
            aria-expanded={musicOpen}
            aria-label="Musik und Spotify öffnen"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              musicState.isPlaying
                ? 'bg-[#1DB954] text-slate-950 hover:bg-[#1ed760]'
                : 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.14] border border-white/12'
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Musik</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSoundOpen((prev) => !prev);
              setMusicOpen(false);
            }}
            aria-expanded={soundOpen}
            aria-label="Audio-Steuerung öffnen"
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              audioStatus.status === 'running'
                ? 'bg-orange-500 text-slate-950 hover:bg-orange-400'
                : 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.14] border border-white/12'
            }`}
          >
            {audioStatus.status === 'running' ? (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Ton aktiv</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Ton aus</span>
              </>
            )}
          </button>
        </div>
      </header>
      )}

      {/* Sound control popover */}
      <SoundPopover
        open={soundOpen}
        onClose={() => setSoundOpen(false)}
        audioStatus={audioStatus}
        onToggle={() => {
          void engineSound.toggle();
        }}
        onVolumeChange={(v) => engineSound.setVolume(v)}
        onStartEngine={() => {
          void engineSound.playStartBurst();
        }}
        onTestRev={() => {
          void engineSound.playRevBlip();
        }}
        onUploadSample={(file, targetExhaustId) => engineSound.setCustomSampleFromFile(file, targetExhaustId)}
        onClearSample={(targetExhaustId) => engineSound.clearCustomSampleForExhaust(targetExhaustId)}
      />

      {/* Spotify & Background MP3 Music Panel + Mini Scrubber Bar */}
      <MusicPanel
        open={musicOpen}
        onClose={() => setMusicOpen(false)}
        onOpen={() => setMusicOpen(true)}
        viewMode={viewMode}
        musicState={musicState}
        onSuggestSong={() => {
          setSuggestFriend(null);
          setSuggestModalOpen(true);
        }}
      />
      <MusicMiniBar
        viewMode={viewMode}
        musicState={musicState}
        panelOpen={musicOpen || multiplayerOpen || onlineRaceActive || openWorldActive}
        onOpenPanel={() => setMusicOpen(true)}
      />

      {/* Minimal 2-line showroom badge (Garage, Tuning, Dyno only) */}
      {!onlineRaceActive && !openWorldActive && viewMode !== 'drive' && (
        <div className="safe-top-overlay fixed left-4 sm:left-6 z-10 pointer-events-none max-w-[360px] drop-shadow-[0_2px_8px_rgba(0,0,0,0.92)]">
          <h1 className="font-display font-bold text-lg sm:text-xl text-white leading-tight">
            {vehicle.brand} {vehicle.model}
          </h1>
          <div className="text-xs text-slate-200 mt-0.5 font-mono-num">
            {metrics.peakPs.toFixed(1)} PS · {metrics.peakNm.toFixed(1)} Nm · ~{metrics.theoreticalTopSpeedKmh.toFixed(0)} km/h
            <span className="text-slate-300 font-sans"> · {vehicle.drivetrain === 'manual' ? '6-Gang' : 'Automatik'}</span>
          </div>
        </div>
      )}

      {/* Collapsible bottom dock (Garage / Tuning / Prüfstand) */}
      {!onlineRaceActive && !openWorldActive && (
      <ControlDock
        viewMode={viewMode}
        vehicle={vehicle}
        setup={setup}
        metrics={metrics}
        xrayMode={xrayMode}
        cameraPreset={cameraPreset}
        dynoState={dynoState}
        savedBuilds={savedBuilds}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((prev) => !prev)}
        onSelectVehicle={handleSelectVehicle}
        onSelectPart={handleSelectPart}
        onUpdateSetup={(patch) => setSetup((prev) => ({ ...prev, ...patch }))}
        onApplyPreset={handleApplyPreset}
        onSetXrayMode={setXrayMode}
        onSetCameraPreset={setCameraPreset}
        onStartDyno={handleStartDyno}
        onSaveBuild={handleSaveBuild}
        onLoadBuild={handleLoadBuild}
        onDeleteBuild={handleDeleteBuild}
        onGoToDrive={() => {
          resetDriveState();
          setViewMode('drive');
        }}
        cash={account.progression.cash}
        unlockedVehicles={account.progression.unlockedVehicles}
        unlockedParts={account.progression.unlockedParts}
        onUnlockVehicle={account.unlockVehicle}
        onUnlockPart={account.unlockPart}
        previewingExhaustId={previewingExhaustId}
        onPreviewExhaust={handlePreviewExhaust}
        plateConfig={plateConfig}
        onUpdatePlate={handleUpdatePlate}
        customModels={customModels}
        onLoadCustomModelUrl={handleLoadCustomModelUrl}
        onUploadCustomModelFile={handleUploadCustomModelFile}
        onDeleteCustomModel={handleDeleteCustomModel}
      />
      )}

      <CommunityModal
        open={communityOpen}
        initialTab={communityTab}
        onClose={() => setCommunityOpen(false)}
        account={account}
        vehicle={vehicle}
        setup={setup}
        metrics={metrics}
        onOpenModMenu={() => setModOpen(true)}
      />

      <MultiplayerHub
        open={multiplayerOpen}
        initialTab={multiplayerTab}
        onClose={() => setMultiplayerOpen(false)}
        social={social}
        onlineRaceRef={onlineRaceRef}
        simStateRef={simStateRef}
        onEnterOpenWorld={() => {
          resetDriveState();
          setOpenWorldCruise(false);
          setMultiplayerOpen(false);
          setOpenWorldActive(true);
        }}
        onSuggestSongToFriend={(friend) => {
          setSuggestFriend(friend);
          setSuggestModalOpen(true);
        }}
      />

      <SongSuggestModal
        open={suggestModalOpen}
        onClose={() => setSuggestModalOpen(false)}
        social={social}
        initialFriend={suggestFriend}
      />

      <SocialToasts
        social={social}
        onEnterOpenWorld={() => {
          resetDriveState();
          setOpenWorldCruise(false);
          setMultiplayerOpen(false);
          setOpenWorldActive(true);
        }}
        onEnterDragRace={() => {
          setOpenWorldActive(false);
          setMultiplayerTab('race');
          setMultiplayerOpen(true);
        }}
      />

      {openWorldActive && social.activeWorldCode && (
        <OpenWorldHud
          social={social}
          vehicle={vehicle}
          sim={hudSim}
          controlsRef={openWorldControlsRef}
          cruiseEnabled={openWorldCruise}
          onToggleCruise={() => setOpenWorldCruise((v) => !v)}
          onLeave={() => {
            setOpenWorldCruise(false);
            setOpenWorldActive(false);
            void social.leaveOpenWorldSession();
          }}
          onStartRaceWithPlayer={(target) => {
            void social.startDragRaceFromOpenWorld(target, 200).then((code) => {
              if (code) {
                setOpenWorldActive(false);
                setOpenWorldCruise(false);
                setMultiplayerTab('race');
                setMultiplayerOpen(true);
              }
            });
          }}
          onOpenInviteDragLobby={() => {
            void social.leaveOpenWorldSession();
            setOpenWorldActive(false);
            setOpenWorldCruise(false);
            setMultiplayerTab('race');
            setMultiplayerOpen(true);
          }}
        />
      )}

      <ModMenuModal
        open={modOpen}
        unlocked={modUnlocked}
        settings={modSettings}
        cash={account.progression.cash}
        onClose={() => setModOpen(false)}
        onUnlockSuccess={() => setModUnlocked(true)}
        onLock={() => setModUnlocked(false)}
        onUpdateSettings={(patch) => setModSettings((prev) => ({ ...prev, ...patch }))}
        onResetSettings={() => setModSettings(DEFAULT_MOD_SETTINGS)}
        onAddCash={account.earnCash}
        onUnlockAll={account.unlockAll}
      />

      {/* Live Driving Simulation HUD & Galaxy S22 Touch Controls */}
      {!onlineRaceActive && !openWorldActive && viewMode === 'drive' && (
        <DriveHud
          vehicle={vehicle}
          metrics={metrics}
          sim={hudSim}
          driveMode={driveMode}
          onChangeDriveMode={handleChangeDriveMode}
          autoShift={autoShift}
          gasLocked={gasLocked}
          onToggleGasLock={() => {
            setGasLocked((prev) => {
              const next = !prev;
              gasLockedRef.current = next;
              inputsRef.current = { ...inputsRef.current, throttle: next ? 1 : 0 };
              return next;
            });
          }}
          onToggleAutoShift={() => setAutoShift((prev) => !prev)}
          onSetInput={handleSetInput}
          onManualShift={handleManualShift}
          onReset={resetDriveState}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
