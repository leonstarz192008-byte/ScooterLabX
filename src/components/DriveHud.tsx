import React, { useEffect, useRef, useState } from 'react';
import {
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  DriveMode,
  SetupMetrics,
  SimInputs,
  SimState,
  VehicleSpec,
} from '../types/scooter';
import { msToKmh } from '../physics/engine';

interface DriveHudProps {
  vehicle: VehicleSpec;
  metrics: SetupMetrics;
  sim: SimState;
  driveMode: DriveMode;
  onChangeDriveMode: (mode: DriveMode) => void;
  autoShift: boolean;
  gasLocked: boolean;
  onToggleGasLock: () => void;
  onToggleAutoShift: () => void;
  onSetInput: (patch: Partial<SimInputs>) => void;
  onManualShift: (dir: 1 | -1) => void;
  onReset: () => void;
}

/**
 * Multi-touch & mouse resilient hold control hook.
 * Avoids iframe pointer-capture drops and Android long-press pointercancel bugs
 * so holding GAS (even while pressing Wheelie or Steering with the other thumb) never cuts out.
 */
function useHoldButton(onStart: () => void, onEnd: () => void) {
  const [pressed, setPressed] = useState(false);
  const mouseDownRef = useRef(false);
  const onStartRef = useRef(onStart);
  const onEndRef = useRef(onEnd);
  onStartRef.current = onStart;
  onEndRef.current = onEnd;

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      if (mouseDownRef.current) {
        mouseDownRef.current = false;
        setPressed(false);
        onEndRef.current();
      }
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => {
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, []);

  return {
    pressed,
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        e.preventDefault();
        setPressed(true);
        onStartRef.current();
      },
      onTouchMove: (e: React.TouchEvent) => {
        e.preventDefault();
      },
      onTouchEnd: (e: React.TouchEvent) => {
        e.preventDefault();
        if (e.targetTouches.length === 0) {
          setPressed(false);
          onEndRef.current();
        }
      },
      onTouchCancel: (e: React.TouchEvent) => {
        if (e.targetTouches.length === 0) {
          setPressed(false);
          onEndRef.current();
        }
      },
      onMouseDown: (e: React.MouseEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        mouseDownRef.current = true;
        setPressed(true);
        onStartRef.current();
      },
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
      },
      style: {
        WebkitTouchCallout: 'none',
        WebkitUserSelect: 'none',
        userSelect: 'none',
        touchAction: 'none',
      } as React.CSSProperties,
    },
  };
}

export const DriveHud: React.FC<DriveHudProps> = ({
  vehicle,
  metrics,
  sim,
  driveMode,
  onChangeDriveMode,
  autoShift,
  gasLocked,
  onToggleGasLock,
  onToggleAutoShift,
  onSetInput,
  onManualShift,
  onReset,
}) => {
  const speedKmh = msToKmh(sim.speedMs);
  const rpmPct = Math.min(100, (sim.rpm / Math.max(1, metrics.revLimitRpm)) * 100);
  const wheelieDeg = (sim.wheelieAngleRad * 180) / Math.PI;
  const isManual = vehicle.drivetrain === 'manual';
  const isChase = driveMode === 'chase';

  const gasHold = useHoldButton(
    () => onSetInput({ throttle: 1 }),
    () => {
      if (!gasLocked) onSetInput({ throttle: 0 });
    }
  );
  const brakeHold = useHoldButton(
    () => onSetInput({ brake: 1, rearBrake: 0.6 }),
    () => onSetInput({ brake: 0, rearBrake: 0 })
  );
  const wheelieHold = useHoldButton(
    () => onSetInput({ leanBack: true }),
    () => onSetInput({ leanBack: false })
  );
  const steerLeftHold = useHoldButton(
    () => onSetInput({ steer: -1 }),
    () => onSetInput({ steer: 0 })
  );
  const steerRightHold = useHoldButton(
    () => onSetInput({ steer: 1 }),
    () => onSetInput({ steer: 0 })
  );

  const gasActive = gasHold.pressed || gasLocked || sim.throttleSmooth > 0.2;

  return (
    <>
      {/* Open-road minimal corner readout — NO box blocking the road or sky */}
      <div className="safe-top-overlay fixed left-3.5 sm:left-6 z-20 pointer-events-none select-none">
        <div className="flex items-baseline gap-1.5 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
          <span className="font-display font-bold text-4xl sm:text-5xl leading-none text-white tabular-nums">
            {speedKmh.toFixed(0)}
          </span>
          <span className="text-xs font-medium text-slate-300">km/h</span>
        </div>
        <div className="w-36 sm:w-44 h-1 rounded-full bg-white/15 overflow-hidden mt-1.5">
          <div
            className={`h-full transition-[width] duration-75 ${
              rpmPct > 92 ? 'bg-rose-500' : rpmPct > 74 ? 'bg-orange-500' : 'bg-sky-400'
            }`}
            style={{ width: `${rpmPct}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 max-w-[205px] sm:max-w-none font-mono-num text-[11px] sm:text-xs drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          <span className="text-slate-100 font-semibold">{Math.round(sim.rpm)} <span className="text-slate-400 font-normal">U/min</span></span>
          <span className="text-orange-400 font-semibold">{sim.currentPs.toFixed(1)} PS</span>
          <span className="text-slate-300 font-sans">{sim.cvtStatusText}</span>
          {wheelieDeg > 3 && (
            <span
              className={`font-semibold ${
                wheelieDeg >= 58 ? 'text-rose-400' : wheelieDeg >= 38 ? 'text-amber-300' : 'text-sky-300'
              }`}
            >
              {wheelieDeg.toFixed(0)}°
            </span>
          )}
        </div>

        {/* Dynamic combo multiplier & unbanked cash (borderless text) */}
        {!sim.crashed && (sim.wheelieActive || sim.comboMultiplier > 1.0) && (
          <div className="mt-1.5 flex items-baseline gap-2 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
            <span className="font-display font-bold text-lg sm:text-xl text-amber-300 tabular-nums">
              {sim.comboMultiplier.toFixed(1)}x
            </span>
            {sim.pendingCash > 0.5 && (
              <span className="font-mono-num font-bold text-sm text-emerald-300">
                +{Math.round(sim.pendingCash)} €
              </span>
            )}
            {sim.comboLabel && (
              <span className="text-[11px] font-medium text-slate-200">{sim.comboLabel}</span>
            )}
          </div>
        )}
        {!sim.crashed && !sim.wheelieActive && sim.lastBankedTimerS > 0 && sim.lastBankedCash > 0 && (
          <div className="mt-1 font-mono-num text-xs font-bold text-emerald-400 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            +{sim.lastBankedCash} € gutgeschrieben
          </div>
        )}
        {!sim.crashed && wheelieDeg >= 58 && (
          <div className="mt-0.5 text-[11px] font-bold text-rose-400 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
            Achtung: Bremse tippen!
          </div>
        )}
      </div>

      {/* Top-right compact Drive Mode switch */}
      <div className="safe-top-overlay fixed right-3.5 sm:right-6 z-20 flex flex-col items-end gap-1.5">
        <div className="flex items-center gap-1 bg-[#10131a]/88 border border-white/10 rounded-xl p-1 shadow-lg">
          <button
            type="button"
            onClick={() => onChangeDriveMode('drag')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              driveMode === 'drag'
                ? 'bg-orange-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Dragstrip
          </button>
          <button
            type="button"
            onClick={() => onChangeDriveMode('chase')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              driveMode === 'chase'
                ? 'bg-orange-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            3D-Stadt
          </button>
        </div>
      </div>

      {/* Crash overlay */}
      {sim.crashed && (
        <div className="fixed inset-0 z-30 flex items-center justify-center pointer-events-none px-4">
          <div className="pointer-events-auto flex flex-col items-center gap-2.5 bg-[#11151d]/94 border border-rose-500/45 rounded-2xl px-6 py-5 shadow-2xl">
            <div className="font-display font-bold text-2xl text-rose-400 tracking-wide">
              UMGEKIPPT!
            </div>
            <div className="text-xs text-slate-300 font-mono-num text-center">
              {sim.lastCrashLostCash > 0
                ? `${sim.lastCrashLostCash} € Kombo verloren`
                : 'Zu weit nach hinten gekippt'}
            </div>
            <button
              type="button"
              onClick={onReset}
              className="mt-1 flex items-center gap-1.5 px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Nochmal
            </button>
          </div>
        </div>
      )}

      {/* Bottom minimalist touch & keyboard pedals */}
      <div className="safe-bottom-bar fixed left-0 right-0 z-20 px-3 sm:px-6 flex items-end justify-between gap-2 pointer-events-none">
        {/* Left: Steering (in 3D-Stadt) + Brake + Wheelie + Reset */}
        <div className="flex items-end gap-1.5 sm:gap-2 pointer-events-auto">
          {isChase && (
            <div className="flex gap-1.5">
              <button
                type="button"
                aria-label="Links lenken"
                className={`w-12 h-14 sm:w-14 sm:h-16 rounded-2xl border flex items-center justify-center transition-colors ${
                  steerLeftHold.pressed
                    ? 'bg-sky-500 border-sky-300 text-slate-950 scale-[0.97]'
                    : 'bg-[#12161e]/88 border-white/15 text-slate-100'
                }`}
                {...steerLeftHold.handlers}
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Rechts lenken"
                className={`w-12 h-14 sm:w-14 sm:h-16 rounded-2xl border flex items-center justify-center transition-colors ${
                  steerRightHold.pressed
                    ? 'bg-sky-500 border-sky-300 text-slate-950 scale-[0.97]'
                    : 'bg-[#12161e]/88 border-white/15 text-slate-100'
                }`}
                {...steerRightHold.handlers}
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          )}

          <button
            type="button"
            aria-label="Bremse"
            className={`w-14 h-14 sm:w-18 sm:h-16 rounded-2xl border text-xs font-semibold flex items-center justify-center transition-colors ${
              brakeHold.pressed
                ? 'bg-rose-600 border-rose-400 text-white scale-[0.97]'
                : 'bg-[#12161e]/88 border-white/12 text-slate-100'
            }`}
            {...brakeHold.handlers}
          >
            Bremse
          </button>

          <button
            type="button"
            aria-label="Wheelie"
            className={`w-16 h-14 sm:w-22 sm:h-16 rounded-2xl border text-xs font-semibold flex items-center justify-center transition-colors ${
              wheelieHold.pressed
                ? 'bg-amber-500 border-amber-300 text-slate-950 scale-[0.97]'
                : 'bg-[#12161e]/88 border-amber-500/35 text-amber-300'
            }`}
            {...wheelieHold.handlers}
          >
            Wheelie
          </button>

          <button
            type="button"
            onClick={onReset}
            aria-label="Fahrt zurücksetzen"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#12161e]/88 hover:bg-white/12 border border-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Manual gear controls + Dauer-Gas toggle + GAS */}
        <div className="flex items-end gap-2 pointer-events-auto">
          {isManual && (
            <div className="flex flex-col gap-1.5 items-end">
              <button
                type="button"
                onClick={onToggleAutoShift}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-medium border ${
                  autoShift
                    ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                    : 'bg-[#12161e]/88 border-white/10 text-slate-300'
                }`}
              >
                Auto {autoShift ? 'An' : 'Aus'}
              </button>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onManualShift(-1)}
                  aria-label="Runterschalten"
                  className="w-11 h-11 rounded-xl bg-[#12161e]/88 active:bg-white/20 border border-white/12 text-white flex items-center justify-center"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onManualShift(1)}
                  aria-label="Hochschalten"
                  className="w-11 h-11 rounded-xl bg-[#12161e]/88 active:bg-white/20 border border-white/12 text-white flex items-center justify-center"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={onToggleGasLock}
              aria-pressed={gasLocked}
              aria-label="Dauer-Gas umschalten"
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition-colors ${
                gasLocked
                  ? 'bg-orange-500/25 border-orange-400/60 text-orange-300'
                  : 'bg-[#12161e]/88 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              {gasLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              <span>{gasLocked ? 'Gas fixiert' : 'Dauer-Gas'}</span>
            </button>

            <button
              type="button"
              aria-label="Gas geben"
              className={`w-22 h-16 sm:w-28 sm:h-18 rounded-2xl font-display font-bold text-base flex items-center justify-center shadow-xl transition-transform ${
                gasActive
                  ? 'bg-orange-400 text-slate-950 scale-[0.97] ring-2 ring-orange-200/70'
                  : 'bg-orange-500 text-slate-950'
              }`}
              {...gasHold.handlers}
            >
              GAS
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
