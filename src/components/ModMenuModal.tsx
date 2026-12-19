import React, { useState } from 'react';
import {
  Banknote,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldCheck,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { formatEur } from '../data/economy';
import { DEFAULT_MOD_SETTINGS, ModSettings, verifyModCode } from '../types/mods';

interface ModMenuModalProps {
  open: boolean;
  unlocked: boolean;
  settings: ModSettings;
  cash: number;
  onClose: () => void;
  onUnlockSuccess: () => void;
  onLock: () => void;
  onUpdateSettings: (patch: Partial<ModSettings>) => void;
  onResetSettings: () => void;
  onAddCash: (amount: number) => void;
  onUnlockAll: () => void;
}

export const ModMenuModal: React.FC<ModMenuModalProps> = ({
  open,
  unlocked,
  settings,
  cash,
  onClose,
  onUnlockSuccess,
  onLock,
  onUpdateSettings,
  onResetSettings,
  onAddCash,
  onUnlockAll,
}) => {
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [customAmount, setCustomAmount] = useState('5000');
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!open) return null;

  const flashFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 1800);
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyModCode(pin)) {
      setPin('');
      setPinError(null);
      onUnlockSuccess();
    } else {
      setPinError('Falscher Schlüssel-Code.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Mod Menu"
    >
      <div
        className="w-full max-w-[440px] max-h-[84vh] flex flex-col bg-[#11151d] border border-white/14 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 flex items-center justify-between border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-orange-400" />
            <span className="font-display font-bold text-sm text-white tracking-wide">
              MOD MENU
            </span>
            {unlocked && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-semibold text-emerald-300">
                Aktiv
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {unlocked && (
              <button
                type="button"
                onClick={onLock}
                title="Sperren"
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-slate-300 hover:text-white"
              >
                <Lock className="w-3 h-3" />
                Sperren
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Schließen"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-4 overflow-y-auto dock-scroll space-y-4">
          {!unlocked ? (
            <form onSubmit={handlePinSubmit} className="space-y-3 py-2">
              <div className="text-center space-y-1">
                <div className="text-sm font-semibold text-white">Schlüssel eingeben</div>
                <div className="text-xs text-slate-400">
                  Gib deinen 6-stelligen Code ein, um das Mod Menu zu öffnen.
                </div>
              </div>
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                maxLength={12}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  setPinError(null);
                }}
                placeholder="Code…"
                aria-label="Schlüssel-Code"
                className="w-full text-center tracking-[0.35em] font-mono-num text-base bg-white/[0.05] border border-white/15 rounded-xl px-4 py-2.5 text-white placeholder:tracking-normal placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
              />
              {pinError && (
                <div className="text-center text-xs text-rose-400 font-medium">{pinError}</div>
              )}
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs transition-colors"
              >
                Entsperren
              </button>
            </form>
          ) : (
            <>
              {feedback && (
                <div className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs font-medium text-emerald-300 text-center">
                  {feedback}
                </div>
              )}

              {/* === GELD & FREISCHALTEN === */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Banknote className="w-3.5 h-3.5 text-amber-400" />
                    Geld &amp; Garage
                  </div>
                  <span className="font-mono-num text-xs font-bold text-amber-300">
                    {formatEur(cash)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[1000, 10000, 100000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        onAddCash(amt);
                        flashFeedback(`+${formatEur(amt)} hinzugefügt`);
                      }}
                      className="py-1.5 rounded-lg bg-white/[0.06] hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/50 text-xs font-mono-num font-semibold text-amber-200"
                    >
                      +{amt >= 1000 ? `${amt / 1000}k €` : `${amt} €`}
                    </button>
                  ))}
                </div>
                <form
                  className="flex gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = parseInt(customAmount, 10);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      const capped = Math.min(10_000_000, parsed);
                      onAddCash(capped);
                      flashFeedback(`+${formatEur(capped)} hinzugefügt`);
                    }
                  }}
                >
                  <input
                    type="number"
                    min={1}
                    max={10000000}
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    aria-label="Eigener Geldbetrag"
                    className="flex-1 min-w-0 bg-white/[0.05] border border-white/12 rounded-lg px-3 py-1.5 text-xs font-mono-num text-white focus:outline-none focus:border-orange-500"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs shrink-0"
                  >
                    +€ geben
                  </button>
                </form>
                <button
                  type="button"
                  onClick={() => {
                    onUnlockAll();
                    flashFeedback('Alle 20 Fahrzeuge & alle Teile freigeschaltet!');
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/40 text-sky-200 font-semibold text-xs transition-colors"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Alle Roller &amp; Tuning-Teile freischalten
                </button>
              </section>

              {/* === WHEELIE CONTROL === */}
              <section className="space-y-2.5 pt-3 border-t border-white/[0.07]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Wheelie Control
                </div>

                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07] cursor-pointer">
                  <div>
                    <div className="text-xs font-semibold text-white">Anti-Loop (Kein Umkippen)</div>
                    <div className="text-[10px] text-slate-400">
                      Hält dich automatisch am Balance-Winkel
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.wheelieControl}
                    onChange={(e) => onUpdateSettings({ wheelieControl: e.target.checked })}
                    className="w-4 h-4 accent-orange-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07] cursor-pointer">
                  <div>
                    <div className="text-xs font-semibold text-white">Easy Wheelie</div>
                    <div className="text-[10px] text-slate-400">
                      Mehr Auftrieb — auch mit schwächerem Setup
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.easyWheelie}
                    onChange={(e) => onUpdateSettings({ easyWheelie: e.target.checked })}
                    className="w-4 h-4 accent-orange-500"
                  />
                </label>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                    <label htmlFor="slx-mod-angle">Balance-Winkel (Anti-Loop)</label>
                    <span className="font-mono-num text-orange-400">{settings.wheelieTargetDeg}°</span>
                  </div>
                  <input
                    id="slx-mod-angle"
                    type="range"
                    min={35}
                    max={65}
                    step={1}
                    value={settings.wheelieTargetDeg}
                    onChange={(e) => onUpdateSettings({ wheelieTargetDeg: parseInt(e.target.value, 10) })}
                    className="slx-slider"
                  />
                </div>
              </section>

              {/* === BOOST & MULTIPLIKATOR === */}
              <section className="space-y-2.5 pt-3 border-t border-white/[0.07]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Zap className="w-3.5 h-3.5 text-orange-400" />
                  Boost &amp; Multiplikator
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                    <label htmlFor="slx-mod-power">Motor-Power Boost</label>
                    <span className="font-mono-num text-orange-400">{settings.powerBoostMult.toFixed(1)}x</span>
                  </div>
                  <input
                    id="slx-mod-power"
                    type="range"
                    min={1}
                    max={3}
                    step={0.1}
                    value={settings.powerBoostMult}
                    onChange={(e) => onUpdateSettings({ powerBoostMult: parseFloat(e.target.value) })}
                    className="slx-slider"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                    <label htmlFor="slx-mod-cash">Geld-Multiplikator</label>
                    <span className="font-mono-num text-emerald-400">{settings.cashBoostMult.toFixed(1)}x</span>
                  </div>
                  <input
                    id="slx-mod-cash"
                    type="range"
                    min={1}
                    max={10}
                    step={0.5}
                    value={settings.cashBoostMult}
                    onChange={(e) => onUpdateSettings({ cashBoostMult: parseFloat(e.target.value) })}
                    className="slx-slider"
                  />
                </div>
              </section>

              {/* Reset */}
              <div className="pt-2 border-t border-white/[0.07] flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onResetSettings();
                    flashFeedback('Mods zurückgesetzt');
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-300 hover:text-white"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Standard ({DEFAULT_MOD_SETTINGS.powerBoostMult.toFixed(0)}x / Aus)
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
