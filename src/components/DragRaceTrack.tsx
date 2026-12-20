import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Flag,
  Gauge,
  RotateCcw,
  ShieldCheck,
  Trophy,
  Zap,
} from 'lucide-react';
import { engineSound } from '../audio/engineSound';
import { RaceLaneTelemetry, RaceRoomDoc } from '../hooks/useSocialMultiplayer';
import { RACE_TELEMETRY_INTERVAL_MS } from '../multiplayer/dragPhysics';
import {
  createInitialSimState,
  msToKmh,
  requestManualShift,
  resolveSetupParams,
  stepSimulation,
} from '../physics/engine';
import { OnlineRaceCameraMode, OnlineRaceVisualState } from '../three/ScooterViewport';
import { SimInputs, SimState } from '../types/scooter';

interface DragRaceTrackProps {
  room: RaceRoomDoc;
  currentUid: string;
  onlineRaceRef: React.MutableRefObject<OnlineRaceVisualState | null>;
  simStateRef: React.MutableRefObject<SimState>;
  onPublishTelemetry: (telemetry: RaceLaneTelemetry, markRacing?: boolean) => Promise<void>;
  onFinalizeRace: (finalOwnTelemetry: RaceLaneTelemetry) => Promise<void>;
  onRequestRematch: () => Promise<void>;
  onLeave: () => void;
}

export const DragRaceTrack: React.FC<DragRaceTrackProps> = ({
  room,
  currentUid,
  onlineRaceRef,
  simStateRef,
  onPublishTelemetry,
  onFinalizeRace,
  onRequestRematch,
  onLeave,
}) => {
  const isHost = room.hostUid === currentUid;
  const ownSetup = isHost ? room.hostSetup : room.guestSetup || room.hostSetup;
  const oppSetup = isHost ? room.guestSetup || null : room.hostSetup || null;
  const ownParams = useMemo(() => resolveSetupParams(ownSetup), [ownSetup]);
  const ownSummary = isHost ? room.hostVehicleSummary : room.guestVehicleSummary;
  const oppSummary = isHost ? room.guestVehicleSummary : room.hostVehicleSummary;
  const ownName = isHost ? room.hostName : room.guestName || 'Du';
  const oppName = isHost ? room.guestName || 'Gegner' : room.hostName;
  const oppRemoteState = isHost ? room.guestState : room.hostState;

  const [autoShift, setAutoShift] = useState(true);
  const [cameraMode, setCameraMode] = useState<OnlineRaceCameraMode>('behind');
  const [treeStage, setTreeStage] = useState<'wait' | 'red1' | 'red2' | 'yellow' | 'green'>('wait');
  const [countdownText, setCountdownText] = useState('');
  const [ownSim, setOwnSim] = useState<SimState>(() => createInitialSimState(ownParams));
  const [ownMeta, setOwnMeta] = useState<{
    reactionMs: number;
    falseStart: boolean;
    finished: boolean;
    elapsedS: number;
    topSpeedKmh: number;
  }>({
    reactionMs: 0,
    falseStart: false,
    finished: false,
    elapsedS: 0,
    topSpeedKmh: 0,
  });
  const [throttleHeld, setThrottleHeld] = useState(false);

  const simRef = useRef<SimState>(createInitialSimState(ownParams));
  const throttleRef = useRef(false);
  const autoShiftRef = useRef(autoShift);
  const falseStartRef = useRef(false);
  const finishedRef = useRef(false);
  const finalizedRef = useRef(false);
  const reactionMsRef = useRef<number | null>(null);
  const lastPublishRef = useRef(0);
  const paramsRef = useRef(ownParams);
  const oppDistDisplayRef = useRef(oppRemoteState.distanceM || 0);
  const [oppDisplayDist, setOppDisplayDist] = useState(oppRemoteState.distanceM || 0);

  autoShiftRef.current = autoShift;
  paramsRef.current = ownParams;

  const publishRef = useRef(onPublishTelemetry);
  const finalizeRef = useRef(onFinalizeRace);
  const oppRemoteRef = useRef(oppRemoteState);
  const oppSetupRef = useRef(oppSetup);
  const cameraModeRef = useRef<OnlineRaceCameraMode>(cameraMode);
  const ownMetaRef = useRef(ownMeta);
  publishRef.current = onPublishTelemetry;
  finalizeRef.current = onFinalizeRace;
  oppRemoteRef.current = oppRemoteState;
  oppSetupRef.current = oppSetup;
  cameraModeRef.current = cameraMode;
  ownMetaRef.current = ownMeta;

  // Ensure 3D online race state is cleared cleanly when leaving the race
  useEffect(() => {
    return () => {
      onlineRaceRef.current = null;
    };
  }, [onlineRaceRef]);

  // Reset local simulation when a new countdown begins
  useEffect(() => {
    const fresh = createInitialSimState(paramsRef.current);
    simRef.current = fresh;
    setOwnSim(fresh);
    falseStartRef.current = false;
    finishedRef.current = false;
    finalizedRef.current = false;
    reactionMsRef.current = null;
    lastPublishRef.current = 0;
    oppDistDisplayRef.current = 0;
    setOppDisplayDist(0);
    setOwnMeta({
      reactionMs: 0,
      falseStart: false,
      finished: false,
      elapsedS: 0,
      topSpeedKmh: 0,
    });
  }, [room.startAtMs, room.roomCode]);

  const triggerFalseStart = useCallback(() => {
    if (falseStartRef.current || finishedRef.current) return;
    falseStartRef.current = true;
    const tel: RaceLaneTelemetry = {
      distanceM: 0,
      speedKmh: 0,
      rpm: paramsRef.current.idleRpm,
      gear: 1,
      reactionMs: 0,
      falseStart: true,
      finished: false,
      elapsedS: 999,
      topSpeedKmh: 0,
    };
    setOwnMeta({
      reactionMs: 0,
      falseStart: true,
      finished: false,
      elapsedS: 999,
      topSpeedKmh: 0,
    });
    void finalizeRef.current(tel);
  }, []);

  const setThrottle = useCallback(
    (active: boolean) => {
      throttleRef.current = active;
      setThrottleHeld(active);
      if (active && room.status !== 'finished') {
        const msToGreen = room.startAtMs - Date.now();
        // Pressed gas strictly before Green light (with 40ms human grace tolerance)
        if (room.startAtMs > 0 && msToGreen > 40 && !falseStartRef.current && !finishedRef.current) {
          triggerFalseStart();
        } else if (room.startAtMs > 0 && msToGreen <= 40 && reactionMsRef.current === null && !falseStartRef.current) {
          reactionMsRef.current = Math.max(0, Math.round(Date.now() - room.startAtMs));
        }
      }
    },
    [room.startAtMs, room.status, triggerFalseStart]
  );

  const handleManualShift = useCallback(() => {
    const next = requestManualShift(simRef.current, paramsRef.current, 1);
    if (next.gear !== simRef.current.gear) {
      engineSound.playShiftCut();
    }
    simRef.current = next;
    simStateRef.current = next;
    setOwnSim(next);
  }, [simStateRef]);

  // Keyboard support (W / ArrowUp = gas, E / Shift = upshift)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') {
        e.preventDefault();
        setThrottle(true);
      } else if (e.code === 'KeyE' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        handleManualShift();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') {
        setThrottle(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [setThrottle, handleManualShift]);

  // 60 FPS synchronized physics + start tree + throttled Firestore telemetry
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiTs = 0;
    let remoteTargetDist = oppRemoteState.distanceM || 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const oppState = oppRemoteRef.current;

      const wallNow = Date.now();
      const msToGreen = room.startAtMs > 0 ? room.startAtMs - wallNow : 99999;

      let stageNow: 'wait' | 'red1' | 'red2' | 'yellow' | 'green' = 'wait';
      if (room.status === 'finished') {
        stageNow = 'green';
        setTreeStage('green');
        setCountdownText('ZIEL');
      } else if (msToGreen > 2400) {
        stageNow = 'red1';
        setTreeStage('red1');
        setCountdownText('BEREIT');
      } else if (msToGreen > 1400) {
        stageNow = 'red2';
        setTreeStage('red2');
        setCountdownText('3');
      } else if (msToGreen > 500) {
        stageNow = 'yellow';
        setTreeStage('yellow');
        setCountdownText('ACHTUNG');
      } else if (msToGreen > 0) {
        stageNow = 'yellow';
        setTreeStage('yellow');
        setCountdownText('1');
      } else {
        stageNow = 'green';
        setTreeStage('green');
        setCountdownText('GRÜN!');
      }

      // Smoothly interpolate opponent distance between 350ms Firestore updates
      remoteTargetDist = oppState.distanceM || remoteTargetDist;
      oppDistDisplayRef.current += (remoteTargetDist - oppDistDisplayRef.current) * Math.min(1, dt * 8);

      // Step player's real engine physics once Green light hits
      if (
        room.status !== 'finished' &&
        room.startAtMs > 0 &&
        msToGreen <= 0 &&
        !falseStartRef.current &&
        !finishedRef.current
      ) {
        const inputs: SimInputs = {
          throttle: throttleRef.current ? 1 : 0,
          brake: 0,
          rearBrake: 0,
          clutch: 0,
          leanBack: false,
          steer: 0,
        };
        const prevGear = simRef.current.gear;
        const next = stepSimulation(
          simRef.current,
          paramsRef.current,
          inputs,
          dt,
          autoShiftRef.current,
          undefined,
          false
        );
        if (next.gear > prevGear && paramsRef.current.vehicle.drivetrain === 'manual') {
          engineSound.playShiftCut();
        }
        simRef.current = next;

        const elapsedSinceGreenS = Math.max(0, (wallNow - room.startAtMs) / 1000);
        const speedKmh = msToKmh(next.speedMs);
        const reactionMs = reactionMsRef.current ?? Math.min(5000, Math.round(elapsedSinceGreenS * 1000));

        if (next.distanceM >= room.trackDistanceM) {
          finishedRef.current = true;
          const finalTel: RaceLaneTelemetry = {
            distanceM: room.trackDistanceM,
            speedKmh: Number(speedKmh.toFixed(1)),
            rpm: Math.round(next.rpm),
            gear: next.gear,
            reactionMs,
            falseStart: false,
            finished: true,
            elapsedS: Number(elapsedSinceGreenS.toFixed(3)),
            topSpeedKmh: Number(Math.max(next.peakRecordedKmh, speedKmh).toFixed(1)),
          };
          setOwnSim(next);
          setOwnMeta({
            reactionMs,
            falseStart: false,
            finished: true,
            elapsedS: finalTel.elapsedS,
            topSpeedKmh: finalTel.topSpeedKmh,
          });
          void finalizeRef.current(finalTel);
        } else if (now - lastPublishRef.current >= RACE_TELEMETRY_INTERVAL_MS) {
          lastPublishRef.current = now;
          const tel: RaceLaneTelemetry = {
            distanceM: Number(next.distanceM.toFixed(1)),
            speedKmh: Number(speedKmh.toFixed(1)),
            rpm: Math.round(next.rpm),
            gear: next.gear,
            reactionMs: reactionMsRef.current ?? 0,
            falseStart: false,
            finished: false,
            elapsedS: Number(elapsedSinceGreenS.toFixed(2)),
            topSpeedKmh: Number(next.peakRecordedKmh.toFixed(1)),
          };
          void publishRef.current(tel, true);
        }
      }

      // If opponent finished/false-started and we're already done, finalize once
      if (
        room.status !== 'finished' &&
        (finishedRef.current || falseStartRef.current) &&
        (oppState.finished || oppState.falseStart) &&
        !finalizedRef.current
      ) {
        finalizedRef.current = true;
        const meta = ownMetaRef.current;
        const ownFinal: RaceLaneTelemetry = falseStartRef.current
          ? {
              distanceM: 0,
              speedKmh: 0,
              rpm: paramsRef.current.idleRpm,
              gear: 1,
              reactionMs: 0,
              falseStart: true,
              finished: false,
              elapsedS: 999,
              topSpeedKmh: 0,
            }
          : {
              distanceM: room.trackDistanceM,
              speedKmh: Number(msToKmh(simRef.current.speedMs).toFixed(1)),
              rpm: Math.round(simRef.current.rpm),
              gear: simRef.current.gear,
              reactionMs: meta.reactionMs || reactionMsRef.current || 0,
              falseStart: false,
              finished: true,
              elapsedS: meta.elapsedS,
              topSpeedKmh: meta.topSpeedKmh,
            };
        void finalizeRef.current(ownFinal);
      }

      // Feed the real 3D dragstrip scene & audio loop at 60 FPS with zero React re-renders
      simStateRef.current = simRef.current;
      const oppSpeedMs = oppState.finished || oppState.falseStart ? 0 : (oppState.speedKmh || 0) / 3.6;
      const oppWheelieRad =
        oppSpeedMs > 1.5 && oppSpeedMs < 18 && !oppState.falseStart
          ? Math.min(0.16, (oppSpeedMs / 18) * 0.14)
          : 0;
      onlineRaceRef.current = {
        active: true,
        opponentSetup: oppSetupRef.current,
        ownDistanceM: simRef.current.distanceM,
        opponentDistanceM: oppDistDisplayRef.current,
        opponentSpeedMs: oppSpeedMs,
        opponentWheelieRad: oppWheelieRad,
        trackDistanceM: room.trackDistanceM,
        treeStage: stageNow,
        status:
          room.status === 'finished'
            ? 'finished'
            : room.status === 'racing' || msToGreen <= 0
              ? 'racing'
              : 'countdown',
        ownFalseStart: falseStartRef.current,
        opponentFalseStart: Boolean(oppState.falseStart),
        cameraMode: cameraModeRef.current,
      };

      if (now - lastUiTs >= 45) {
        lastUiTs = now;
        setOwnSim(simRef.current);
        setOppDisplayDist(oppDistDisplayRef.current);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [room.startAtMs, room.status, room.trackDistanceM, onlineRaceRef, simStateRef]);

  const ownPct = Math.min(100, Math.max(0, (ownSim.distanceM / room.trackDistanceM) * 100));
  const oppPct = Math.min(100, Math.max(0, (oppDisplayDist / room.trackDistanceM) * 100));
  const ownSpeedKmh = msToKmh(ownSim.speedMs);
  const won = room.status === 'finished' && room.winnerUid === currentUid;
  const draw = room.status === 'finished' && room.winnerUid === '';

  const ownFinalState = isHost ? room.hostState : room.guestState;
  const oppFinalState = isHost ? room.guestState : room.hostState;

  return (
    <div
      data-testid="online-3d-race-hud"
      className="fixed inset-0 z-40 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4 select-none"
    >
      {/* TOP TRANSPARENT HUD (leaves the 3D dragstrip wide open) */}
      <div className="w-full max-w-4xl mx-auto space-y-2 pointer-events-auto">
        <div className="flex items-center justify-between gap-2 bg-black/55 backdrop-blur-md border border-purple-500/35 rounded-xl px-2.5 sm:px-3.5 py-2 shadow-lg">
          {/* Room & Distance */}
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono-num text-[11px] font-bold text-purple-300 bg-purple-500/20 border border-purple-500/40 px-1.5 sm:px-2 py-0.5 rounded-md shrink-0">
              {room.roomCode}
            </span>
            <span className="text-[11px] sm:text-xs font-semibold text-white whitespace-nowrap hidden xs:inline">
              {room.trackDistanceM} m 3D
            </span>
          </div>

          {/* Compact Live Christmas Tree Status */}
          <div className="flex items-center gap-2 bg-black/70 border border-white/15 px-2.5 py-1 rounded-lg">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full ${
                  treeStage === 'red1' || treeStage === 'red2'
                    ? 'bg-rose-500 shadow-[0_0_10px_#f43f5e]'
                    : 'bg-rose-950/80'
                }`}
              />
              <span
                className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full ${
                  treeStage === 'red2'
                    ? 'bg-rose-500 shadow-[0_0_10px_#f43f5e]'
                    : 'bg-rose-950/80'
                }`}
              />
              <span
                className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full ${
                  treeStage === 'yellow'
                    ? 'bg-amber-400 shadow-[0_0_10px_#fbbf24]'
                    : 'bg-amber-950/80'
                }`}
              />
              <span
                className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full ${
                  treeStage === 'green'
                    ? 'bg-emerald-400 shadow-[0_0_12px_#34d399]'
                    : 'bg-emerald-950/80'
                }`}
              />
            </div>
            <span
              className={`font-display text-xs sm:text-sm font-bold tracking-wide ${
                ownMeta.falseStart
                  ? 'text-rose-400'
                  : treeStage === 'green'
                    ? 'text-emerald-400'
                    : treeStage === 'yellow'
                      ? 'text-amber-300'
                      : 'text-purple-200'
              }`}
            >
              {ownMeta.falseStart ? 'FRÜHSTART!' : countdownText || 'BEREIT'}
            </span>
          </div>

          {/* Camera Toggle + Leave */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setCameraMode((m) => (m === 'behind' ? 'side' : 'behind'))}
              title="3D-Kameraperspektive wechseln"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-[11px] font-semibold text-slate-100 transition-colors"
            >
              <Camera className="w-3.5 h-3.5 text-purple-300" />
              <span className="hidden sm:inline">{cameraMode === 'behind' ? 'Hinten' : 'Seite'}</span>
            </button>
            <button
              type="button"
              onClick={onLeave}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-[11px] text-slate-200 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Lobby</span>
            </button>
          </div>
        </div>

        {/* Slim Live Distance Mini-Bars (Player vs Opponent) */}
        <div className="bg-black/45 backdrop-blur-sm border border-white/10 rounded-xl px-3 py-1.5 space-y-1">
          <div className="flex items-center gap-2 text-[10px]">
            <span className="w-20 sm:w-28 truncate font-semibold text-purple-300">{ownName}</span>
            <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-600 to-fuchsia-400 rounded-full transition-[width] duration-75"
                style={{ width: `${ownPct}%` }}
              />
            </div>
            <span className="w-24 sm:w-28 text-right font-mono-num text-white shrink-0">
              {Math.min(room.trackDistanceM, ownSim.distanceM).toFixed(0)}m · {ownSpeedKmh.toFixed(0)} km/h
            </span>
          </div>
          <div className="flex items-center gap-2 text-[10px]">
            <span className="w-20 sm:w-28 truncate font-semibold text-cyan-300">{oppName}</span>
            <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-500 to-sky-300 rounded-full transition-[width] duration-150"
                style={{ width: `${oppPct}%` }}
              />
            </div>
            <span className="w-24 sm:w-28 text-right font-mono-num text-slate-200 shrink-0">
              {Math.min(room.trackDistanceM, oppDisplayDist).toFixed(0)}m · {(oppRemoteState.speedKmh || 0).toFixed(0)} km/h
            </span>
          </div>
        </div>
      </div>

      {/* CENTER RESULT CARD (only when race finished) */}
      {room.status === 'finished' ? (
        <div className="w-full max-w-xl mx-auto my-auto pointer-events-auto">
          <div
            className={`rounded-2xl p-4 sm:p-5 border backdrop-blur-md shadow-2xl space-y-4 ${
              won
                ? 'bg-[#0b1a16]/88 border-emerald-500/60'
                : draw
                  ? 'bg-[#120d1d]/88 border-purple-400/60'
                  : 'bg-[#1a0d16]/88 border-rose-500/55'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {won ? (
                  <Trophy className="w-6 h-6 text-emerald-400" />
                ) : (
                  <AlertTriangle className={`w-6 h-6 ${draw ? 'text-purple-300' : 'text-rose-400'}`} />
                )}
                <div>
                  <h3 className="font-display text-xl font-bold text-white">
                    {won ? 'SIEG!' : draw ? 'UNENTSCHIEDEN' : 'NIEDERLAGE'}
                  </h3>
                  <p className="text-xs text-slate-300">
                    {room.verificationNote || `${room.trackDistanceM} m 3D Drag Race beendet`}
                  </p>
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-purple-500/15 border border-purple-500/35 text-purple-200">
                {room.verified === 'server' ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Server verifiziert
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-purple-300" />
                    Physik geprüft
                  </>
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono-num">
              <div className="rounded-xl bg-black/55 border border-purple-500/25 p-3">
                <div className="text-xs font-sans font-bold text-purple-300 mb-2 truncate">
                  {ownName} (Du) · {ownSummary?.vehicleName}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Zeit</div>
                    <div className="text-sm font-bold text-white">
                      {ownFinalState.falseStart ? 'FS' : `${ownFinalState.elapsedS.toFixed(2)} s`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Topspeed</div>
                    <div className="text-sm font-bold text-white">
                      {ownFinalState.topSpeedKmh.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Reaktion</div>
                    <div className="text-sm font-bold text-emerald-300">
                      {ownFinalState.reactionMs} ms
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-black/55 border border-cyan-500/25 p-3">
                <div className="text-xs font-sans font-bold text-cyan-300 mb-2 truncate">
                  {oppName} · {oppSummary?.vehicleName}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Zeit</div>
                    <div className="text-sm font-bold text-white">
                      {oppFinalState.falseStart ? 'FS' : `${oppFinalState.elapsedS.toFixed(2)} s`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Topspeed</div>
                    <div className="text-sm font-bold text-white">
                      {oppFinalState.topSpeedKmh.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Reaktion</div>
                    <div className="text-sm font-bold text-emerald-300">
                      {oppFinalState.reactionMs} ms
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void onRequestRematch()}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                {room.rematchRoomCode ? `Revanche (${room.rematchRoomCode})` : 'Revanche'}
              </button>
              <button
                type="button"
                onClick={onLeave}
                className="py-2.5 px-4 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] text-slate-100 font-semibold text-sm transition-colors"
              >
                Zur Lobby
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1" />
      )}

      {/* BOTTOM CONTROLS & LIVE SPEEDOMETER */}
      {room.status !== 'finished' && (
        <div className="w-full max-w-3xl mx-auto space-y-2 pointer-events-auto">
          <div className="flex items-center justify-between gap-3 bg-black/55 backdrop-blur-md border border-white/10 rounded-xl px-3.5 py-2 font-mono-num">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl sm:text-3xl font-bold text-white leading-none">
                {ownSpeedKmh.toFixed(0)}
              </span>
              <span className="text-[11px] font-sans text-slate-300">km/h</span>
            </div>
            <div className="flex items-center gap-3 sm:gap-5 text-xs">
              <div className="text-center">
                <div className="text-[9px] font-sans text-slate-400">Drehzahl</div>
                <div className="font-bold text-purple-200 flex items-center gap-1">
                  <Gauge className="w-3 h-3 text-purple-400 hidden sm:inline" />
                  {Math.round(ownSim.rpm).toLocaleString('de-DE')}
                </div>
              </div>
              <div className="text-center">
                <div className="text-[9px] font-sans text-slate-400">Reaktion</div>
                <div className="font-bold text-emerald-300">
                  {reactionMsRef.current !== null ? `${reactionMsRef.current} ms` : '—'}
                </div>
              </div>
              <div className="text-center">
                <div className="text-[9px] font-sans text-slate-400">Ziel</div>
                <div className="font-bold text-white flex items-center gap-1">
                  <Flag className="w-3 h-3 text-purple-400" />
                  {Math.max(0, room.trackDistanceM - ownSim.distanceM).toFixed(0)} m
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={ownMeta.falseStart || ownMeta.finished}
              onPointerDown={() => setThrottle(true)}
              onPointerUp={() => setThrottle(false)}
              onPointerLeave={() => setThrottle(false)}
              onPointerCancel={() => setThrottle(false)}
              className={`sm:col-span-2 py-4 px-5 rounded-xl font-display font-bold text-base tracking-wide flex items-center justify-center gap-2 transition-transform active:scale-[0.98] touch-none ${
                throttleHeld
                  ? 'bg-emerald-500 text-slate-950 shadow-[0_0_24px_rgba(16,185,129,0.55)]'
                  : 'bg-purple-600/95 hover:bg-purple-500 text-white shadow-[0_0_22px_rgba(147,51,234,0.5)]'
              } disabled:opacity-50`}
            >
              <Zap className="w-5 h-5" />
              {ownMeta.finished
                ? 'Im Ziel! Warte auf Gegner…'
                : ownMeta.falseStart
                  ? 'Frühstart – Warte auf Ergebnis…'
                  : 'VOLLGAS HALTEN (W / Leertaste)'}
            </button>

            {ownParams.vehicle.drivetrain === 'manual' ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleManualShift}
                  className="flex-1 py-3 px-3 rounded-xl bg-black/65 hover:bg-black/80 border border-purple-500/45 text-xs font-bold text-white backdrop-blur-md"
                >
                  Gang {ownSim.gear} ↑ (E)
                </button>
                <button
                  type="button"
                  onClick={() => setAutoShift((v) => !v)}
                  className={`px-3 rounded-xl border text-[11px] font-semibold backdrop-blur-md ${
                    autoShift
                      ? 'bg-purple-600/50 border-purple-400 text-purple-100'
                      : 'bg-black/60 border-white/15 text-slate-300'
                  }`}
                >
                  Auto
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-black/55 backdrop-blur-md border border-purple-500/30 px-3 py-2 flex items-center justify-center text-xs font-semibold text-purple-200">
                CVT Automatik · {ownSummary?.peakPs ?? '—'} PS vs {oppSummary?.peakPs ?? '—'} PS
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
