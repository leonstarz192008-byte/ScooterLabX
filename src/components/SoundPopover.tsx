import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX, Play, Zap, X, Upload, RotateCcw } from 'lucide-react';
import { AudioStatusInfo } from '../types/scooter';
import { TUNING_PARTS } from '../data/parts';

interface SoundPopoverProps {
  open: boolean;
  onClose: () => void;
  audioStatus: AudioStatusInfo;
  onToggle: () => void;
  onVolumeChange: (val: number) => void;
  onStartEngine: () => void;
  onTestRev: () => void;
  onUploadSample: (file: File, targetExhaustId: string) => Promise<{ ok: boolean; error?: string }>;
  onClearSample: (targetExhaustId: string) => Promise<void>;
}

const STATUS_LABELS: Record<AudioStatusInfo['status'], { label: string; colorClass: string }> = {
  uninitialized: { label: 'Nicht gestartet (Klick erforderlich)', colorClass: 'text-slate-300' },
  running: { label: 'Aktiv — Wiedergabe läuft', colorClass: 'text-emerald-400' },
  suspended: { label: 'Pausiert / vom Browser blockiert', colorClass: 'text-amber-400' },
  muted: { label: 'Stummgeschaltet', colorClass: 'text-slate-400' },
  error: { label: 'Fehler bei Audio-Engine', colorClass: 'text-rose-400' },
};

export const SoundPopover: React.FC<SoundPopoverProps> = ({
  open,
  onClose,
  audioStatus,
  onToggle,
  onVolumeChange,
  onStartEngine,
  onTestRev,
  onUploadSample,
  onClearSample,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const exhaustOptions = useMemo(() => TUNING_PARTS.filter((p) => p.category === 'exhaust'), []);
  const [targetExhaustId, setTargetExhaustId] = useState<string>(audioStatus.activeExhaustId || 'ex-stock');

  useEffect(() => {
    if (open) {
      setTargetExhaustId(audioStatus.activeExhaustId || 'ex-stock');
      setUploadErr(null);
    }
  }, [open, audioStatus.activeExhaustId]);

  if (!open) return null;
  const st = STATUS_LABELS[audioStatus.status];
  const selectedSampleName = audioStatus.customSampleNames[targetExhaustId] ?? null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadErr(null);
    setUploading(true);
    try {
      const res = await onUploadSample(file, targetExhaustId);
      if (!res.ok) {
        setUploadErr(res.error ?? 'Datei konnte nicht geladen werden.');
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Audio-Engine Steuerung"
      className="safe-top-popover fixed right-3 sm:right-5 z-40 w-[min(330px,calc(100vw-24px))] bg-[#141820] border border-white/12 rounded-xl p-4 shadow-2xl"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="min-w-0 pr-2">
          <h3 className="text-sm font-semibold text-slate-100">Zweitakt-Sound</h3>
          <p className="text-[11px] text-slate-400 truncate">Web Audio API · {audioStatus.profileLabel}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Audio-Panel schließen"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Real AudioContext status */}
      <div className="py-2 px-3 rounded-lg bg-white/[0.04] border border-white/[0.07] mb-3">
        <div className="text-[11px] text-slate-400">Engine-Status</div>
        <div className={`text-xs font-medium mt-0.5 ${st.colorClass}`}>{st.label}</div>
        <div className="text-[10px] font-mono-num text-slate-500 mt-0.5">
          AudioContext: {audioStatus.contextState}
        </div>
        {audioStatus.errorMessage && (
          <div className="text-[11px] text-rose-300 mt-1">{audioStatus.errorMessage}</div>
        )}
      </div>

      {/* Primary On/Off toggle */}
      <button
        type="button"
        onClick={onToggle}
        className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors mb-3 ${
          audioStatus.status === 'running'
            ? 'bg-orange-500 text-slate-950 hover:bg-orange-400'
            : 'bg-white/10 text-white hover:bg-white/16 border border-white/12'
        }`}
      >
        {audioStatus.status === 'running' ? (
          <>
            <Volume2 className="w-4 h-4" /> Sound deaktivieren
          </>
        ) : (
          <>
            <VolumeX className="w-4 h-4" /> Sound aktivieren
          </>
        )}
      </button>

      {/* Master volume */}
      <div className="mb-3">
        <div className="flex items-center justify-between text-xs text-slate-300 mb-1.5">
          <label htmlFor="slx-audio-volume">Lautstärke</label>
          <span className="font-mono-num text-slate-400">{Math.round(audioStatus.volume * 100)} %</span>
        </div>
        <input
          id="slx-audio-volume"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={audioStatus.volume}
          onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
          className="slx-slider"
        />
      </div>

      {/* Start & test rev buttons */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <button
          type="button"
          onClick={onStartEngine}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-100 transition-colors"
        >
          <Play className="w-3.5 h-3.5 text-orange-400" /> Starten
        </button>
        <button
          type="button"
          onClick={onTestRev}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-100 transition-colors"
        >
          <Zap className="w-3.5 h-3.5 text-sky-400" /> Gasstoß
        </button>
      </div>

      {/* Custom real audio sample slot for any chosen exhaust */}
      <div className="pt-2.5 border-t border-white/[0.08]">
        <label htmlFor="slx-target-exhaust" className="block text-[11px] text-slate-300 font-medium mb-1.5">
          Eigenen Sound hochladen & Auspuff wählen
        </label>
        <select
          id="slx-target-exhaust"
          aria-label="Auspuff für eigenen Sound auswählen"
          value={targetExhaustId}
          onChange={(e) => {
            setTargetExhaustId(e.target.value);
            setUploadErr(null);
          }}
          className="w-full mb-2 px-2.5 py-2 rounded-lg bg-[#1a1f2a] border border-white/12 text-xs text-slate-100 focus:outline-none focus:border-orange-400"
        >
          {exhaustOptions.map((part) => {
            const hasCustom = Boolean(audioStatus.customSampleNames[part.id]);
            return (
              <option key={part.id} value={part.id} className="bg-[#141820] text-slate-100">
                {part.name}{hasCustom ? ' (Eigener Sound)' : ''}
              </option>
            );
          })}
        </select>

        <input
          ref={fileRef}
          type="file"
          accept="audio/*,video/*"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="flex-1 min-w-0 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors truncate"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">
              {uploading
                ? 'Analysiere…'
                : selectedSampleName
                  ? selectedSampleName
                  : 'MP3 / WAV / Video wählen'}
            </span>
          </button>
          {selectedSampleName && (
            <button
              type="button"
              onClick={() => void onClearSample(targetExhaustId)}
              title="Auf Standard-Sound zurücksetzen"
              aria-label="Eigenen Sound entfernen"
              className="p-2 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 border border-white/[0.08] text-slate-300 hover:text-rose-300 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="text-[10px] text-slate-500 mt-1.5">
          Drehzahl & Gas-Dynamik passen sich automatisch an.
        </div>
        {uploadErr && <div className="text-[11px] text-rose-400 mt-1">{uploadErr}</div>}
      </div>
    </div>
  );
};
