import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Gauge,
  Save,
  Trash2,
  Check,
  AlertTriangle,
  Lock,
  Play,
  Volume2,
  Globe,
  Upload,
} from 'lucide-react';
import { formatEur, getPartPrice, getVehiclePrice } from '../data/economy';
import {
  PART_CATEGORIES,
  SETUP_PRESETS,
  getPartById,
  getPartsByCategory,
} from '../data/parts';
import { VEHICLES } from '../data/vehicles';
import { CustomModelKind, CustomModelMeta } from '../storage/customModelStore';
import {
  CameraPreset,
  DynoRunState,
  PartCategory,
  PlateConfig,
  PlateStyle,
  SavedBuild,
  SetupMetrics,
  TuningSetup,
  ViewMode,
  VehicleSpec,
  XrayMode,
} from '../types/scooter';
import { DynoChart } from './DynoChart';

interface ControlDockProps {
  viewMode: ViewMode;
  vehicle: VehicleSpec;
  setup: TuningSetup;
  metrics: SetupMetrics;
  xrayMode: XrayMode;
  cameraPreset: CameraPreset;
  dynoState: DynoRunState;
  savedBuilds: SavedBuild[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectPart: (category: PartCategory, partId: string) => void;
  onUpdateSetup: (patch: Partial<TuningSetup>) => void;
  onApplyPreset: (presetId: string) => void;
  onSetXrayMode: (mode: XrayMode) => void;
  onSetCameraPreset: (preset: CameraPreset) => void;
  onStartDyno: () => void;
  onSaveBuild: (name: string) => void;
  onLoadBuild: (build: SavedBuild) => void;
  onDeleteBuild: (id: string) => void;
  onGoToDrive: () => void;
  cash: number;
  unlockedVehicles: string[];
  unlockedParts: string[];
  onUnlockVehicle: (vehicleId: string, price: number) => boolean;
  onUnlockPart: (partId: string, price: number) => boolean;
  previewingExhaustId?: string | null;
  onPreviewExhaust?: (exhaustId: string) => void;
  plateConfig: PlateConfig;
  onUpdatePlate: (patch: Partial<PlateConfig>) => void;
  customModels: CustomModelMeta[];
  onLoadCustomModelUrl: (kind: CustomModelKind, targetId: string, url: string) => Promise<{ ok: boolean; error?: string }>;
  onUploadCustomModelFile: (kind: CustomModelKind, targetId: string, file: File) => Promise<{ ok: boolean; error?: string }>;
  onDeleteCustomModel: (kind: CustomModelKind, targetId: string) => Promise<void>;
}

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'hero', label: 'Ansicht' },
  { id: 'engine', label: 'Motor' },
  { id: 'exhaust', label: 'Auspuff' },
  { id: 'rear', label: 'Heck' },
];

const XRAY_MODES: Array<{ id: XrayMode; label: string }> = [
  { id: 'solid', label: 'Normal' },
  { id: 'ghost', label: 'X-Ray' },
  { id: 'hidden', label: 'Nackt' },
];

export const ControlDock: React.FC<ControlDockProps> = ({
  viewMode,
  vehicle,
  setup,
  metrics,
  xrayMode,
  cameraPreset,
  dynoState,
  savedBuilds,
  collapsed,
  onToggleCollapse,
  onSelectVehicle,
  onSelectPart,
  onUpdateSetup,
  onApplyPreset,
  onSetXrayMode,
  onSetCameraPreset,
  onStartDyno,
  onSaveBuild,
  onLoadBuild,
  onDeleteBuild,
  onGoToDrive,
  cash,
  unlockedVehicles,
  unlockedParts,
  onUnlockVehicle,
  onUnlockPart,
  previewingExhaustId,
  onPreviewExhaust,
  plateConfig,
  onUpdatePlate,
  customModels,
  onLoadCustomModelUrl,
  onUploadCustomModelFile,
  onDeleteCustomModel,
}) => {
  const [brandFilter, setBrandFilter] = useState<string>('Alle');
  const [tuningGroup, setTuningGroup] = useState<'motor' | 'auspuff_ansaug' | 'antrieb' | 'fahrwerk_optik' | 'setups'>('motor');
  const [activeCategory, setActiveCategory] = useState<PartCategory>('cylinder');
  const [optikSubTab, setOptikSubTab] = useState<'parts' | 'plate' | 'custom_models'>('parts');
  const [modelKind, setModelKind] = useState<CustomModelKind>('scooter');
  const [modelUrlInput, setModelUrlInput] = useState('');
  const [modelBusy, setModelBusy] = useState(false);
  const [modelStatus, setModelStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [saveName, setSaveName] = useState('');
  const [pendingUnlock, setPendingUnlock] = useState<
    | { kind: 'vehicle'; id: string; label: string; price: number }
    | { kind: 'part'; id: string; category: PartCategory; label: string; price: number }
    | null
  >(null);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const brands = useMemo(() => {
    const uniq = Array.from(new Set(VEHICLES.map((v) => v.brand)));
    return ['Alle', ...uniq];
  }, []);

  const filteredVehicles = useMemo(
    () => (brandFilter === 'Alle' ? VEHICLES : VEHICLES.filter((v) => v.brand === brandFilter)),
    [brandFilter]
  );

  const visibleCategories = useMemo(
    () =>
      PART_CATEGORIES.filter(
        (c) =>
          c.group === tuningGroup &&
          (c.drivetrainCompat === 'both' || c.drivetrainCompat === vehicle.drivetrain)
      ),
    [tuningGroup, vehicle.drivetrain]
  );

  const effectiveCategory: PartCategory = useMemo(() => {
    if (visibleCategories.some((c) => c.id === activeCategory)) return activeCategory;
    return visibleCategories[0]?.id ?? 'cylinder';
  }, [visibleCategories, activeCategory]);

  const categoryParts = useMemo(
    () => getPartsByCategory(effectiveCategory, vehicle.drivetrain),
    [effectiveCategory, vehicle.drivetrain]
  );

  const activeCustomTargetId = modelKind === 'scooter' ? vehicle.id : setup.parts.exhaust;
  const activeCustomTargetLabel =
    modelKind === 'scooter'
      ? `${vehicle.brand} ${vehicle.model}`
      : (getPartById(setup.parts.exhaust)?.name ?? setup.parts.exhaust);
  const activeCustomMeta = useMemo(
    () => customModels.find((m) => m.kind === modelKind && m.targetId === activeCustomTargetId) ?? null,
    [customModels, modelKind, activeCustomTargetId]
  );
  const showOptikExtraTab = tuningGroup === 'fahrwerk_optik' && optikSubTab !== 'parts';

  if (viewMode === 'drive') return null;

  return (
    <div className="safe-bottom-bar fixed left-1/2 -translate-x-1/2 z-20 w-[min(920px,calc(100vw-16px))] pointer-events-none">
      {/* Single unified clean frame (no double stacked floating pills) */}
      <div className="pointer-events-auto w-full bg-[#10131a]/92 border border-white/[0.09] rounded-2xl shadow-2xl overflow-hidden">
        {/* Minimal integrated top bar */}
        <div className="px-3 py-1.5 flex items-center justify-between gap-2 border-b border-white/[0.06]">
          <div className="flex items-center gap-0.5">
            {XRAY_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSetXrayMode(m.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                  xrayMode === m.id
                    ? 'bg-orange-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="hidden sm:flex items-center gap-0.5">
            {CAMERA_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSetCameraPreset(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                  cameraPreset === p.id
                    ? 'bg-white/12 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Panel einblenden' : 'Panel ausblenden'}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-white transition-colors"
          >
            {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {/* Panel Body */}
        {!collapsed && (
          <div className="p-3 sm:p-3.5">
            {/* ================= GARAGE ================= */}
            {viewMode === 'garage' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto dock-scroll">
                    {brands.map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setBrandFilter(b)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                          brandFilter === b
                            ? 'bg-white/14 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={onGoToDrive}
                    className="px-3.5 py-1.5 rounded-xl bg-orange-500 text-slate-950 font-semibold text-xs hover:bg-orange-400 whitespace-nowrap shrink-0 transition-colors"
                  >
                    Fahren
                  </button>
                </div>

                {/* Inline unlock bar for locked vehicle */}
                {pendingUnlock?.kind === 'vehicle' && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs">
                    <div className="min-w-0 truncate text-slate-200">
                      <span className="font-semibold text-white">{pendingUnlock.label}</span> ·{' '}
                      <span className="font-mono-num text-amber-300">{formatEur(pendingUnlock.price)}</span>
                      {unlockError && <span className="ml-2 text-rose-300">{unlockError}</span>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPendingUnlock(null);
                          setUnlockError(null);
                        }}
                        className="px-2 py-1 rounded-lg text-[11px] text-slate-300 hover:text-white"
                      >
                        Abbrechen
                      </button>
                      <button
                        type="button"
                        disabled={cash < pendingUnlock.price}
                        onClick={() => {
                          if (onUnlockVehicle(pendingUnlock.id, pendingUnlock.price)) {
                            onSelectVehicle(pendingUnlock.id);
                            setPendingUnlock(null);
                            setUnlockError(null);
                          } else {
                            setUnlockError('Zu wenig Geld — fahr Wheelies!');
                          }
                        }}
                        className="px-3 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-[11px] disabled:opacity-45"
                      >
                        {cash < pendingUnlock.price ? 'Zu wenig €' : 'Kaufen'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex gap-2 overflow-x-auto dock-scroll pb-0.5">
                  {filteredVehicles.map((v) => {
                    const selected = v.id === vehicle.id;
                    const price = getVehiclePrice(v.id);
                    const owned = price === 0 || unlockedVehicles.includes(v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          if (owned) {
                            setPendingUnlock(null);
                            setUnlockError(null);
                            onSelectVehicle(v.id);
                          } else {
                            setUnlockError(cash < price ? 'Zu wenig €' : null);
                            setPendingUnlock({
                              kind: 'vehicle',
                              id: v.id,
                              label: `${v.brand} ${v.model}`,
                              price,
                            });
                          }
                        }}
                        className={`shrink-0 text-left w-[178px] rounded-xl px-3 py-2 border transition-colors ${
                          selected
                            ? 'bg-orange-500/14 border-orange-500/60 text-white'
                            : owned
                              ? 'bg-white/[0.03] border-white/[0.06] text-slate-200 hover:bg-white/[0.06]'
                              : 'bg-white/[0.02] border-white/[0.05] text-slate-400 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold truncate">
                            {v.brand} {v.model}
                          </span>
                          {owned ? (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: v.chassis.defaultPrimaryColor }}
                              aria-hidden="true"
                            />
                          ) : (
                            <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 truncate font-mono-num">
                          {owned
                            ? `${v.year} · ${v.drivetrain === 'manual' ? '6-Gang' : 'Automatik'} · ${v.dryWeightKg} kg`
                            : `Freischalten: ${formatEur(price)}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ================= TUNING ================= */}
            {viewMode === 'tuning' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1 overflow-x-auto dock-scroll">
                    {(
                      [
                        ['motor', 'Motor'],
                        ['auspuff_ansaug', 'Auspuff & Ansaug'],
                        ['antrieb', vehicle.drivetrain === 'manual' ? 'Getriebe' : 'Variomatik'],
                        ['fahrwerk_optik', 'Optik'],
                        ['setups', 'Presets'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTuningGroup(id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          tuningGroup === id
                            ? 'bg-orange-500 text-slate-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="hidden md:flex items-center gap-2 text-xs font-mono-num text-slate-300">
                    <span className="text-orange-400 font-semibold">{metrics.peakPs.toFixed(1)} PS</span>
                    <span className="text-sky-400">{metrics.peakNm.toFixed(1)} Nm</span>
                    <span className="text-white font-semibold">~{metrics.theoreticalTopSpeedKmh.toFixed(0)} km/h</span>
                  </div>
                </div>

                {tuningGroup === 'setups' ? (
                  <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-3">
                    <div className="grid grid-cols-3 gap-1.5">
                      {SETUP_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onApplyPreset(p.id)}
                          className="text-left px-2.5 py-2 rounded-xl bg-white/[0.04] hover:bg-orange-500/18 border border-white/[0.07] hover:border-orange-500/50 transition-colors"
                        >
                          <div className="text-xs font-semibold text-white">{p.shortLabel}</div>
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={saveName}
                          onChange={(e) => setSaveName(e.target.value)}
                          placeholder="Setup speichern…"
                          aria-label="Setup-Name"
                          className="flex-1 min-w-0 bg-white/[0.05] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onSaveBuild(saveName || `${vehicle.model} ${metrics.peakPs.toFixed(0)}PS`);
                            setSaveName('');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-orange-500 text-slate-950 font-semibold text-xs hover:bg-orange-400 shrink-0"
                        >
                          <Save className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {savedBuilds.length > 0 && (
                        <div className="max-h-[72px] overflow-y-auto dock-scroll space-y-1">
                          {savedBuilds.map((b) => (
                            <div
                              key={b.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white/[0.04]"
                            >
                              <button
                                type="button"
                                onClick={() => onLoadBuild(b)}
                                className="text-left min-w-0 flex-1 text-xs text-white truncate"
                              >
                                {b.name} <span className="text-[10px] text-slate-400 font-mono-num">{b.peakPs.toFixed(1)} PS</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteBuild(b.id)}
                                aria-label={`Setup ${b.name} löschen`}
                                className="text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1 overflow-x-auto dock-scroll">
                      {visibleCategories.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setOptikSubTab('parts');
                            setActiveCategory(cat.id);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                            !showOptikExtraTab && effectiveCategory === cat.id
                              ? 'bg-white/14 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                      {tuningGroup === 'fahrwerk_optik' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setOptikSubTab('plate')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                              optikSubTab === 'plate'
                                ? 'bg-white/14 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            Kennzeichen &amp; Schleifer
                          </button>
                          <button
                            type="button"
                            onClick={() => setOptikSubTab('custom_models')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                              optikSubTab === 'custom_models'
                                ? 'bg-white/14 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            3D-Modelle (Netz)
                          </button>
                        </>
                      )}
                    </div>

                    {showOptikExtraTab && optikSubTab === 'plate' && (
                      <div className="flex flex-col gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                ['off', 'Kein Schild'],
                                ['normal', 'Normal'],
                                ['schleifer', 'Kennzeichen-Schleifer'],
                              ] as Array<[PlateStyle, string]>
                            ).map(([id, label]) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => onUpdatePlate({ style: id })}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                  plateConfig.style === id
                                    ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                                    : 'bg-white/[0.04] border-white/[0.08] text-slate-300 hover:text-white'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              maxLength={4}
                              value={plateConfig.textTop}
                              onChange={(e) => onUpdatePlate({ textTop: e.target.value.toUpperCase().slice(0, 4) })}
                              aria-label="Kennzeichen oben"
                              placeholder="684"
                              className="w-16 bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-xs font-mono-num text-white text-center focus:outline-none focus:border-orange-500"
                            />
                            <input
                              type="text"
                              maxLength={4}
                              value={plateConfig.textBottom}
                              onChange={(e) => onUpdatePlate({ textBottom: e.target.value.toUpperCase().slice(0, 4) })}
                              aria-label="Kennzeichen unten"
                              placeholder="SLX"
                              className="w-16 bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-xs font-mono-num text-white text-center focus:outline-none focus:border-orange-500"
                            />
                            <div className="flex items-center gap-1 ml-1">
                              {(
                                [
                                  ['blue', 'Blau', '#1d4ed8'],
                                  ['green', 'Grün', '#15803d'],
                                  ['black', 'Schwarz', '#18181b'],
                                ] as const
                              ).map(([cid, cname, hex]) => (
                                <button
                                  key={cid}
                                  type="button"
                                  onClick={() => onUpdatePlate({ yearColor: cid })}
                                  aria-label={`Kennzeichenfarbe ${cname}`}
                                  title={cname}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-medium border flex items-center gap-1 ${
                                    plateConfig.yearColor === cid
                                      ? 'border-white text-white bg-white/10'
                                      : 'border-white/10 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  <span className="w-2.5 h-2.5 rounded-full border border-white/30" style={{ backgroundColor: hex }} />
                                  {cname}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {plateConfig.style === 'schleifer'
                              ? 'Kennzeichen-Schleifer sitzt schräg hochgeklappt am Heck und wirft bei hohen Wheelies Funken.'
                              : plateConfig.style === 'off'
                                ? 'Cleanes Heck ohne Versicherungskennzeichen.'
                                : 'Klassisches Versicherungskennzeichen mit eigenem Text und Jahresfarbe.'}
                          </div>
                      </div>
                    )}

                    {showOptikExtraTab && optikSubTab === 'custom_models' && (
                      <div className="flex flex-col gap-2 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setModelKind('scooter');
                                setModelStatus(null);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                                modelKind === 'scooter'
                                  ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                                  : 'bg-white/[0.04] border-white/[0.08] text-slate-300'
                              }`}
                            >
                              Roller-Modell ({vehicle.model})
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setModelKind('exhaust');
                                setModelStatus(null);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                                modelKind === 'exhaust'
                                  ? 'bg-orange-500/20 border-orange-500 text-orange-300'
                                  : 'bg-white/[0.04] border-white/[0.08] text-slate-300'
                              }`}
                            >
                              Auspuff-Modell ({getPartById(setup.parts.exhaust)?.brand ?? 'Aktiv'})
                            </button>
                          </div>

                          {activeCustomMeta && (
                            <div className="flex items-center gap-2 text-[11px] bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 px-2.5 py-1 rounded-lg">
                              <span className="truncate max-w-[180px]">Aktiv: {activeCustomMeta.sourceLabel}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  void onDeleteCustomModel(modelKind, activeCustomTargetId);
                                  setModelStatus({ ok: true, text: `${activeCustomTargetLabel} zurückgesetzt.` });
                                }}
                                className="text-rose-300 hover:text-rose-200 font-semibold"
                              >
                                Entfernen
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex-1 min-w-[220px] flex items-center gap-1.5">
                            <input
                              type="url"
                              value={modelUrlInput}
                              onChange={(e) => setModelUrlInput(e.target.value)}
                              placeholder="https://.../modell.glb URL einfügen"
                              aria-label="3D-Modell URL"
                              className="flex-1 min-w-0 bg-white/[0.05] border border-white/[0.12] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                            />
                            <button
                              type="button"
                              disabled={modelBusy || !modelUrlInput.trim()}
                              onClick={async () => {
                                setModelBusy(true);
                                setModelStatus(null);
                                const res = await onLoadCustomModelUrl(modelKind, activeCustomTargetId, modelUrlInput);
                                setModelBusy(false);
                                if (res.ok) {
                                  setModelStatus({ ok: true, text: `3D-Modell für ${activeCustomTargetLabel} geladen!` });
                                  setModelUrlInput('');
                                } else {
                                  setModelStatus({ ok: false, text: res.error ?? 'Fehler beim Laden.' });
                                }
                              }}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-45 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0"
                            >
                              <Globe className="w-3.5 h-3.5" />
                              {modelBusy ? 'Lädt…' : 'Aus Netz laden'}
                            </button>
                          </div>

                          <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-medium text-slate-200 cursor-pointer whitespace-nowrap shrink-0">
                            <Upload className="w-3.5 h-3.5 text-orange-400" />
                            <span>.glb Datei</span>
                            <input
                              type="file"
                              accept=".glb,.gltf"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                setModelBusy(true);
                                setModelStatus(null);
                                const res = await onUploadCustomModelFile(modelKind, activeCustomTargetId, file);
                                setModelBusy(false);
                                setModelStatus(
                                  res.ok
                                    ? { ok: true, text: `${file.name} auf ${activeCustomTargetLabel} montiert!` }
                                    : { ok: false, text: res.error ?? 'Ungültige .glb Datei.' }
                                );
                              }}
                            />
                          </label>
                        </div>

                        {modelStatus && (
                          <div className={`text-[11px] ${modelStatus.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                            {modelStatus.text}
                          </div>
                        )}
                      </div>
                    )}

                    {!showOptikExtraTab && (
                      <>
                    {/* Inline unlock bar for locked tuning part */}
                    {pendingUnlock?.kind === 'part' && (
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs">
                        <div className="min-w-0 truncate text-slate-200">
                          <span className="font-semibold text-white">{pendingUnlock.label}</span> ·{' '}
                          <span className="font-mono-num text-amber-300">{formatEur(pendingUnlock.price)}</span>
                          {unlockError && <span className="ml-2 text-rose-300">{unlockError}</span>}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setPendingUnlock(null);
                              setUnlockError(null);
                            }}
                            className="px-2 py-1 rounded-lg text-[11px] text-slate-300 hover:text-white"
                          >
                            Abbrechen
                          </button>
                          <button
                            type="button"
                            disabled={cash < pendingUnlock.price}
                            onClick={() => {
                              if (onUnlockPart(pendingUnlock.id, pendingUnlock.price)) {
                                onSelectPart(pendingUnlock.category, pendingUnlock.id);
                                setPendingUnlock(null);
                                setUnlockError(null);
                              } else {
                                setUnlockError('Zu wenig Geld!');
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-[11px] disabled:opacity-45"
                          >
                            {cash < pendingUnlock.price ? 'Zu wenig €' : 'Kaufen'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex gap-2 overflow-x-auto dock-scroll pb-0.5">
                      {categoryParts.map((part) => {
                        const active = setup.parts[effectiveCategory] === part.id;
                        const price = getPartPrice(part.id);
                        const owned = price === 0 || unlockedParts.includes(part.id);
                        const isExhaust = effectiveCategory === 'exhaust';
                        const isPreviewing = isExhaust && previewingExhaustId === part.id;

                        const handlePartCardSelect = () => {
                          if (owned) {
                            setPendingUnlock(null);
                            setUnlockError(null);
                            onSelectPart(effectiveCategory, part.id);
                          } else {
                            setUnlockError(cash < price ? 'Zu wenig €' : null);
                            setPendingUnlock({
                              kind: 'part',
                              id: part.id,
                              category: effectiveCategory,
                              label: part.name,
                              price,
                            });
                          }
                        };

                        const cardContent = (
                          <>
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-xs font-semibold text-white truncate">{part.name}</span>
                              {active ? (
                                <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                              ) : owned ? (
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: part.visual.color === 'OEM' ? vehicle.chassis.defaultPrimaryColor : part.visual.color }}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 truncate font-mono-num">
                              {owned ? part.brand : `${formatEur(price)} · ${part.brand}`}
                            </div>
                          </>
                        );

                        const cardSurfaceClass = active
                          ? 'bg-orange-500/14 border-orange-500/65'
                          : owned
                            ? 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.06]'
                            : 'bg-[#151923] border-white/[0.06] hover:bg-[#1b202d]';

                        if (isExhaust && onPreviewExhaust) {
                          return (
                            <div
                              key={part.id}
                              className={`shrink-0 w-[198px] rounded-xl border transition-colors flex items-stretch overflow-hidden ${cardSurfaceClass}`}
                            >
                              <button
                                type="button"
                                onClick={handlePartCardSelect}
                                className="flex-1 min-w-0 text-left px-3 py-2"
                              >
                                {cardContent}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPreviewExhaust(part.id);
                                }}
                                aria-label={`${part.name} Sound probehören`}
                                title={`${part.name} Sound probehören`}
                                className={`w-9 shrink-0 flex items-center justify-center border-l border-white/[0.07] transition-colors ${
                                  isPreviewing
                                    ? 'bg-orange-500/25 text-orange-300'
                                    : 'text-slate-300 hover:bg-white/[0.08] hover:text-orange-400'
                                }`}
                              >
                                {isPreviewing ? (
                                  <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                )}
                              </button>
                            </div>
                          );
                        }

                        return (
                          <button
                            key={part.id}
                            type="button"
                            onClick={handlePartCardSelect}
                            className={`shrink-0 text-left w-[178px] px-3 py-2 rounded-xl border transition-colors ${cardSurfaceClass}`}
                          >
                            {cardContent}
                          </button>
                        );
                      })}
                    </div>

                    {tuningGroup === 'antrieb' && (
                      <div className="pt-2 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {vehicle.drivetrain === 'cvt' ? (
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                              <label htmlFor="slx-roller-weight">Variatorgewichte</label>
                              <span className="font-mono-num text-orange-400">{setup.rollerWeightG.toFixed(1)} g</span>
                            </div>
                            <input
                              id="slx-roller-weight"
                              type="range"
                              min={3.5}
                              max={8.5}
                              step={0.1}
                              value={setup.rollerWeightG}
                              onChange={(e) => onUpdateSetup({ rollerWeightG: parseFloat(e.target.value) })}
                              className="slx-slider"
                            />
                          </div>
                        ) : (
                          <>
                            <div>
                              <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                                <label htmlFor="slx-front-sprocket">Ritzel</label>
                                <span className="font-mono-num text-orange-400">{setup.frontSprocket} Z</span>
                              </div>
                              <input
                                id="slx-front-sprocket"
                                type="range"
                                min={11}
                                max={16}
                                step={1}
                                value={setup.frontSprocket}
                                onChange={(e) => onUpdateSetup({ frontSprocket: parseInt(e.target.value, 10) })}
                                className="slx-slider"
                              />
                            </div>
                            <div>
                              <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                                <label htmlFor="slx-rear-sprocket">Kettenrad</label>
                                <span className="font-mono-num text-orange-400">{setup.rearSprocket} Z</span>
                              </div>
                              <input
                                id="slx-rear-sprocket"
                                type="range"
                                min={42}
                                max={58}
                                step={1}
                                value={setup.rearSprocket}
                                onChange={(e) => onUpdateSetup({ rearSprocket: parseInt(e.target.value, 10) })}
                                className="slx-slider"
                              />
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {!showOptikExtraTab && metrics.synergyPercent < 85 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-amber-300 pt-1 border-t border-white/[0.06]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{metrics.synergyNotes[0]}</span>
                      </div>
                    )}
                      </>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ================= DYNO ================= */}
            {viewMode === 'dyno' && (
              <div className="grid grid-cols-1 md:grid-cols-[1fr_210px] gap-3 items-stretch">
                <div className="h-[160px] sm:h-[180px] bg-[#0b0e14] rounded-xl border border-white/[0.06] p-2">
                  <DynoChart
                    referenceCurve={metrics.curve}
                    liveSamples={dynoState.samples}
                    currentRpm={dynoState.currentRpm}
                    revLimitRpm={metrics.revLimitRpm}
                    peakPs={metrics.peakPs}
                    peakNm={metrics.peakNm}
                    isActive={dynoState.active}
                  />
                </div>

                <div className="flex flex-col justify-between gap-2">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-400">Drehzahl</div>
                      <div className="font-mono-num font-semibold text-white">
                        {Math.round(dynoState.active ? dynoState.currentRpm : metrics.peakPsRpm)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Speed</div>
                      <div className="font-mono-num font-semibold text-white">
                        {(dynoState.active ? dynoState.currentKmh : metrics.theoreticalTopSpeedKmh).toFixed(0)} km/h
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Leistung</div>
                      <div className="font-mono-num font-semibold text-orange-400">
                        {(dynoState.active ? dynoState.currentPs : metrics.peakPs).toFixed(1)} PS
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Drehmoment</div>
                      <div className="font-mono-num font-semibold text-sky-400">
                        {(dynoState.active ? dynoState.currentNm : metrics.peakNm).toFixed(1)} Nm
                      </div>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500">Simulierte Messung</div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onStartDyno}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs transition-colors"
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      {dynoState.active ? 'Läuft…' : 'Messen'}
                    </button>
                    <button
                      type="button"
                      onClick={onGoToDrive}
                      className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/16 text-white font-medium text-xs transition-colors"
                    >
                      Fahren
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
