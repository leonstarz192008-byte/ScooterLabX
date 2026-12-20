import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Flag,
  Gauge,
  RotateCcw,
  ShieldCheck,
  Trophy,
  Zap,
} from 'lucide-react';
import { RaceLaneTelemetry, RaceRoomDoc } from '../hooks/useSocialMultiplayer';
import { RACE_TELEMETRY_INTERVAL_MS } from '../multiplayer/dragPhysics';
import {
  createInitialSimState,
  msToKmh,
  requestManualShift,
  resolveSetupParams,
  stepSimulation,
} from '../physics/engine';
import { SimInputs, SimState } from '../types/scooter';

interface DragRaceTrackProps {
  room: RaceRoomDoc;
  currentUid: string;
  onPublishTelemetry: (telemetry: RaceLaneTelemetry, markRacing?: boolean) => Promise<void>;
  onFinalizeRace: (finalOwnTelemetry: RaceLaneTelemetry) => Promise<void>;
  onRequestRematch: () => Promise<void>;
  onLeave: () => void;
}

function ScooterLaneMarker({
  color,
  accent,
  name,
  falseStart,
}: {
  color: string;
  accent: string;
  name: string;
  falseStart: boolean;
}) {
  return (
    <div className="flex flex-col items-center pointer-events-none select-none">
      <div
        className={`relative w-12 h-6 rounded-lg border flex items-center justify-end pr-1 shadow-lg ${
          falseStart ? 'border-rose-500 shadow-rose-500/40' : 'border-white/30 shadow-black/60'
        }`}
        style={{ backgroundColor: color || '#9333ea' }}
      >
        <div
          className="absolute left-1 top-1 w-4 h-1.5 rounded-full opacity-90"
          style={{ backgroundColor: accent || '#c084fc' }}
        />
        <div className="w-2.5 h-2.5 rounded-full bg-white/90 border border-black/40" />
        <div className="absolute -bottom-1.5 left-1 w-3 h-3 rounded-full bg-neutral-900 border-2 border-slate-400" />
        <div className="absolute -bottom-1.5 right-1 w-3 h-3 rounded-full bg-neutral-900 border-2 border-slate-400" />
      </div>
      <span className="mt-2 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-semibold text-white whitespace-nowrap max-w-[96px] truncate">
        {name}
      </span>
    </div>
  );
}

export const DragRaceTrack: React.FC<DragRaceTrackProps> = ({
  room,
  currentUid,
  onPublishTelemetry,
  onFinalizeRace,
  onRequestRematch,
  onLeave,
}) => {
  const isHost = room.hostUid === currentUid;
  const ownSetup = isHost ? room.hostSetup : room.guestSetup || room.hostSetup;
  const ownParams = useMemo(() => resolveSetupParams(ownSetup), [ownSetup]);
  const ownSummary = isHost ? room.hostVehicleSummary : room.guestVehicleSummary;
  const oppSummary = isHost ? room.guestVehicleSummary : room.hostVehicleSummary;
  const ownName = isHost ? room.hostName : room.guestName || 'Du';
  const oppName = isHost ? room.guestName || 'Gegner' : room.hostName;
  const oppRemoteState = isHost ? room.guestState : room.hostState;

  const [autoShift, setAutoShift] = useState(true);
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
  const ownMetaRef = useRef(ownMeta);
  publishRef.current = onPublishTelemetry;
  finalizeRef.current = onFinalizeRace;
  oppRemoteRef.current = oppRemoteState;
  ownMetaRef.current = ownMeta;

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
    simRef.current = next;
    setOwnSim(next);
  }, []);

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

      if (room.status === 'finished') {
        setTreeStage('green');
        setCountdownText('ZIEL');
      } else if (msToGreen > 2400) {
        setTreeStage('red1');
        setCountdownText('BEREIT');
      } else if (msToGreen > 1400) {
        setTreeStage('red2');
        setCountdownText('3');
      } else if (msToGreen > 500) {
        setTreeStage('yellow');
        setCountdownText('ACHTUNG');
      } else if (msToGreen > 0) {
        setTreeStage('yellow');
        setCountdownText('1');
      } else {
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
        const next = stepSimulation(
          simRef.current,
          paramsRef.current,
          inputs,
          dt,
          autoShiftRef.current,
          undefined,
          false
        );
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

      if (now - lastUiTs >= 45) {
        lastUiTs = now;
        setOwnSim(simRef.current);
        setOppDisplayDist(oppDistDisplayRef.current);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [room.startAtMs, room.status, room.trackDistanceM]);

  const ownPct = Math.min(100, Math.max(0, (ownSim.distanceM / room.trackDistanceM) * 100));
  const oppPct = Math.min(100, Math.max(0, (oppDisplayDist / room.trackDistanceM) * 100));
  const ownSpeedKmh = msToKmh(ownSim.speedMs);
  const won = room.status === 'finished' && room.winnerUid === currentUid;
  const draw = room.status === 'finished' && room.winnerUid === '';

  const ownFinalState = isHost ? room.hostState : room.guestState;
  const oppFinalState = isHost ? room.guestState : room.hostState;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#120d1d] border border-purple-500/30 rounded-xl px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="font-mono-num text-xs font-bold text-purple-300 bg-purple-500/15 border border-purple-500/35 px-2 py-0.5 rounded-md">
            {room.roomCode}
          </span>
          <span className="text-xs font-semibold text-white">{room.trackDistanceM} m Drag Race</span>
        </div>

        <button
          type="button"
          onClick={onLeave}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-300 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Lobby
        </button>
      </div>

      {/* Christmas Start Tree (ROT -> GELB -> GRÜN) */}
      <div className="bg-[#0d0a16] border border-purple-500/30 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-black/70 border border-white/10 px-3 py-2 rounded-xl">
            <span
              className={`w-4 h-4 rounded-full transition-colors ${
                treeStage === 'red1' || treeStage === 'red2'
                  ? 'bg-rose-500 shadow-[0_0_12px_#f43f5e]'
                  : 'bg-rose-950/70'
              }`}
            />
            <span
              className={`w-4 h-4 rounded-full transition-colors ${
                treeStage === 'red2'
                  ? 'bg-rose-500 shadow-[0_0_12px_#f43f5e]'
                  : 'bg-rose-950/70'
              }`}
            />
            <span
              className={`w-4 h-4 rounded-full transition-colors ${
                treeStage === 'yellow'
                  ? 'bg-amber-400 shadow-[0_0_12px_#fbbf24]'
                  : 'bg-amber-950/70'
              }`}
            />
            <span
              className={`w-4 h-4 rounded-full transition-colors ${
                treeStage === 'green'
                  ? 'bg-emerald-400 shadow-[0_0_14px_#34d399]'
                  : 'bg-emerald-950/70'
              }`}
            />
          </div>
          <div>
            <div
              className={`font-display text-lg font-bold tracking-wide ${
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
            </div>
            <div className="text-[11px] text-slate-400">
              {ownMeta.falseStart
                ? 'Du bist vor GRÜN gestartet.'
                : treeStage === 'green'
                  ? 'VOLLGAS geben!'
                  : 'Erst bei GRÜN Gas geben!'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 font-mono-num">
          <div className="text-right">
            <div className="text-[10px] text-slate-400">Speed</div>
            <div className="text-xl font-bold text-white">{ownSpeedKmh.toFixed(1)} km/h</div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-slate-400">Distanz</div>
            <div className="text-xl font-bold text-purple-300">
              {Math.min(room.trackDistanceM, ownSim.distanceM).toFixed(0)} m
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-slate-400">Reaktion</div>
            <div className="text-sm font-bold text-emerald-300">
              {reactionMsRef.current !== null ? `${reactionMsRef.current} ms` : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Live 2-Lane Drag Strip */}
      <div className="relative bg-[#09070f] border border-purple-500/35 rounded-2xl p-4 overflow-hidden">
        {/* Distance Markers */}
        <div className="flex justify-between text-[10px] font-mono-num text-slate-500 px-3 mb-2">
          <span>0m</span>
          <span>{Math.round(room.trackDistanceM * 0.25)}m</span>
          <span>{Math.round(room.trackDistanceM * 0.5)}m</span>
          <span>{Math.round(room.trackDistanceM * 0.75)}m</span>
          <span className="text-purple-300 font-bold flex items-center gap-1">
            <Flag className="w-3 h-3" />
            {room.trackDistanceM}m
          </span>
        </div>

        {/* Lane 1: Player */}
        <div className="relative h-20 rounded-xl bg-gradient-to-r from-[#161124] via-[#13101d] to-[#1d122f] border border-purple-500/30 mb-3 overflow-hidden">
          <div className="absolute right-3 top-0 bottom-0 w-2 bg-[repeating-linear-gradient(0deg,#fff_0_8px,#000_8px_16px)] opacity-75" />
          <div className="absolute left-3 top-2 text-[10px] font-semibold text-purple-300 flex items-center gap-1.5">
            <span>{ownName} (Du)</span>
            <span className="text-slate-400 font-mono-num">
              {ownSummary?.peakPs ?? '—'} PS · {ownSpeedKmh.toFixed(0)} km/h
            </span>
          </div>
          <div
            className="absolute bottom-2.5 transition-[left] duration-75"
            style={{ left: `calc(${ownPct * 0.88}% + 8px)` }}
          >
            <ScooterLaneMarker
              color={ownSummary?.primaryColor || '#9333ea'}
              accent={ownSummary?.accentColor || '#c084fc'}
              name={ownSummary?.vehicleName || 'Scooter'}
              falseStart={ownMeta.falseStart}
            />
          </div>
        </div>

        {/* Lane 2: Opponent */}
        <div className="relative h-20 rounded-xl bg-gradient-to-r from-[#111018] via-[#11111a] to-[#191326] border border-white/10 overflow-hidden">
          <div className="absolute right-3 top-0 bottom-0 w-2 bg-[repeating-linear-gradient(0deg,#fff_0_8px,#000_8px_16px)] opacity-75" />
          <div className="absolute left-3 top-2 text-[10px] font-semibold text-slate-300 flex items-center gap-1.5">
            <span>{oppName}</span>
            <span className="text-slate-400 font-mono-num">
              {oppSummary?.peakPs ?? '—'} PS · {(oppRemoteState.speedKmh || 0).toFixed(0)} km/h
            </span>
          </div>
          <div
            className="absolute bottom-2.5 transition-[left] duration-150"
            style={{ left: `calc(${oppPct * 0.88}% + 8px)` }}
          >
            <ScooterLaneMarker
              color={oppSummary?.primaryColor || '#06b6d4'}
              accent={oppSummary?.accentColor || '#67e8f9'}
              name={oppSummary?.vehicleName || 'Gegner'}
              falseStart={oppRemoteState.falseStart}
            />
          </div>
        </div>
      </div>

      {/* Controls (if race not yet finished) */}
      {room.status !== 'finished' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            disabled={ownMeta.falseStart || ownMeta.finished}
            onPointerDown={() => setThrottle(true)}
            onPointerUp={() => setThrottle(false)}
            onPointerLeave={() => setThrottle(false)}
            onPointerCancel={() => setThrottle(false)}
            className={`sm:col-span-2 py-4 px-5 rounded-xl font-display font-bold text-base tracking-wide flex items-center justify-center gap-2 transition-transform active:scale-[0.98] select-none touch-none ${
              throttleHeld
                ? 'bg-emerald-500 text-slate-950 shadow-[0_0_24px_rgba(16,185,129,0.5)]'
                : 'bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_20px_rgba(147,51,234,0.45)]'
            } disabled:opacity-45`}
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
                className="flex-1 py-3 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-purple-500/35 text-xs font-bold text-white"
              >
                Gang {ownSim.gear} ↑ (E)
              </button>
              <button
                type="button"
                onClick={() => setAutoShift((v) => !v)}
                className={`px-3 rounded-xl border text-[11px] font-semibold ${
                  autoShift
                    ? 'bg-purple-600/30 border-purple-400 text-purple-200'
                    : 'bg-white/[0.04] border-white/10 text-slate-400'
                }`}
              >
                Auto
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-[#120d1d] border border-purple-500/25 px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-purple-400" />
                <div>
                  <div className="text-[10px] text-slate-400">Drehzahl</div>
                  <div className="text-sm font-mono-num font-bold text-white">
                    {Math.round(ownSim.rpm).toLocaleString('de-DE')} RPM
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-purple-300">CVT</span>
            </div>
          )}
        </div>
      ) : (
        /* Race Result Card */
        <div
          className={`rounded-2xl p-5 border space-y-4 ${
            won
              ? 'bg-gradient-to-br from-emerald-950/60 via-[#120d1d] to-purple-950/50 border-emerald-500/50'
              : draw
                ? 'bg-[#120d1d] border-purple-400/50'
                : 'bg-gradient-to-br from-rose-950/50 via-[#120d1d] to-[#0d0a16] border-rose-500/40'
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
                  {room.verificationNote || `${room.trackDistanceM} m Drag Race beendet`}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono-num">
            <div className="rounded-xl bg-black/45 border border-white/10 p-3">
              <div className="text-xs font-sans font-bold text-purple-300 mb-2">
                {ownName} (Du) · {ownSummary?.vehicleName}
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[10px] font-sans text-slate-400">Zeit</div>
                  <div className="text-sm font-bold text-white">
                    {ownFinalState.falseStart ? 'FRÜHSTART' : `${ownFinalState.elapsedS.toFixed(2)} s`}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-400">Topspeed</div>
                  <div className="text-sm font-bold text-white">
                    {ownFinalState.topSpeedKmh.toFixed(1)} km/h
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

            <div className="rounded-xl bg-black/45 border border-white/10 p-3">
              <div className="text-xs font-sans font-bold text-cyan-300 mb-2">
                {oppName} · {oppSummary?.vehicleName}
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[10px] font-sans text-slate-400">Zeit</div>
                  <div className="text-sm font-bold text-white">
                    {oppFinalState.falseStart ? 'FRÜHSTART' : `${oppFinalState.elapsedS.toFixed(2)} s`}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-400">Topspeed</div>
                  <div className="text-sm font-bold text-white">
                    {oppFinalState.topSpeedKmh.toFixed(1)} km/h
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

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void onRequestRematch()}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              {room.rematchRoomCode ? `Revanche beitreten (${room.rematchRoomCode})` : 'Revanche'}
            </button>
            <button
              type="button"
              onClick={onLeave}
              className="py-2.5 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-slate-200 font-semibold text-sm transition-colors"
            >
              Zur Lobby
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
