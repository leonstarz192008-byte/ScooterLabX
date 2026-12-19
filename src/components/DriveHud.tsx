import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, ArrowUp, ArrowDown, Lock, Unlock } from 'lucide-react';
import { SetupMetrics, SimInputs, SimState, VehicleSpec } from '../types/scooter';
import { msToKmh } from '../physics/engine';

interface DriveHudProps {
  vehicle: VehicleSpec;
  metrics: SetupMetrics;
  sim: SimState;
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
 * so holding GAS (even while pressing Wheelie with the other thumb) never cuts out.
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
        // Prevent Android Chrome from turning thumb micro-slides into scroll/cancel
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
        // Only release if no finger remains on this control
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

  const gasActive = gasHold.pressed || gasLocked || sim.throttleSmooth > 0.2;

  return (
    <>
      {/* Minimal clean floating telemetry strip */}
      <div className="fixed top-[84px] sm:top-14 left-1/2 -translate-x-1/2 z-20 w-[min(760px,calc(100vw-20px))] pointer-events-none">
        <div className="bg-[#0d1016]/82 border border-white/[0.08] rounded-2xl px-4 py-2.5 flex flex-col gap-2">
          {/* Sleek RPM progress bar */}
          <div className="w-full h-1 rounded-full bg-white/[0.09] overflow-hidden">
            <div
              className={`h-full transition-[width] duration-75 ${
                rpmPct > 92 ? 'bg-rose-500' : rpmPct > 74 ? 'bg-orange-500' : 'bg-sky-400'
              }`}
              style={{ width: `${rpmPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            {/* Hero Speed */}
            <div className="flex items-baseline gap-1.5 shrink-0">
              <span className="font-display font-bold text-3xl sm:text-4xl leading-none text-white tabular-nums">
                {speedKmh.toFixed(0)}
              </span>
              <span className="text-[11px] font-medium text-slate-400">km/h</span>
            </div>

            {/* Clean inline metrics */}
            <div className="flex items-center gap-3 sm:gap-5 font-mono-num text-xs sm:text-sm overflow-hidden">
              <div className="text-right">
                <span className="text-white font-semibold">{Math.round(sim.rpm)}</span>
                <span className="text-[10px] text-slate-400 ml-1">U/min</span>
              </div>
              <div className="text-right">
                <span className="text-orange-400 font-semibold">{sim.currentPs.toFixed(1)}</span>
                <span className="text-[10px] text-slate-400 ml-1">PS</span>
              </div>
              <div className="hidden sm:block text-right">
                <span className="text-sky-400 font-semibold">{sim.currentNm.toFixed(1)}</span>
                <span className="text-[10px] text-slate-400 ml-1">Nm</span>
              </div>
              <div className="hidden md:block text-right">
                <span className="text-slate-100 font-semibold">{sim.accelMs2.toFixed(2)}</span>
                <span className="text-[10px] text-slate-400 ml-1">m/s²</span>
              </div>
              <div className="text-right text-[11px] font-sans font-semibold text-slate-200 truncate max-w-[92px] sm:max-w-[130px]">
                {sim.cvtStatusText}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1 border-t border-white/[0.06] text-[10px] sm:text-[11px] font-mono-num text-slate-400">
            <span>
              Vmax <span className="text-slate-200">{metrics.theoreticalTopSpeedKmh.toFixed(0)} km/h</span>
              {' · '}Peak <span className="text-slate-200">{sim.peakRecordedKmh.toFixed(0)}</span>
            </span>
            <span>
              0–50 <span className="text-slate-200">{sim.zeroTo50S ? `${sim.zeroTo50S.toFixed(2)}s` : '—'}</span>
              {' · '}0–100 <span className="text-slate-200">{sim.zeroTo100S ? `${sim.zeroTo100S.toFixed(2)}s` : '—'}</span>
              {wheelieDeg > 3 && (
                <>
                  {' · '}
                  <span className="text-orange-400">{wheelieDeg.toFixed(0)}°</span>
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom minimalist touch & keyboard pedals */}
      <div className="fixed bottom-4 left-0 right-0 z-20 px-3 sm:px-6 flex items-end justify-between gap-2 pointer-events-none">
        {/* Left: Brake / Wheelie / Reset */}
        <div className="flex items-end gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Bremse"
            className={`w-16 h-16 sm:w-18 sm:h-16 rounded-2xl border text-xs font-semibold flex items-center justify-center transition-colors ${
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
            className={`w-20 h-16 sm:w-22 sm:h-16 rounded-2xl border text-xs font-semibold flex items-center justify-center transition-colors ${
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
            className="w-11 h-11 rounded-xl bg-[#12161e]/88 hover:bg-white/12 border border-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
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
              className={`w-24 h-20 sm:w-28 sm:h-18 rounded-2xl font-display font-bold text-base flex items-center justify-center shadow-xl transition-transform ${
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
