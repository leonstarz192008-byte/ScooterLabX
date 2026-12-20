import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flag,
  Globe2,
  LogOut,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  OPEN_WORLD_DRAG_PORTAL,
  OPEN_WORLD_LIMIT,
  getOpenWorldZone,
  isNearDragPortal,
} from '../physics/openWorld';
import { SimState, VehicleSpec } from '../types/scooter';
import { SocialMultiplayerApi } from '../hooks/useSocialMultiplayer';

interface OpenWorldHudProps {
  social: SocialMultiplayerApi;
  vehicle: VehicleSpec;
  sim: SimState;
  controlsRef: React.MutableRefObject<{
    throttle: boolean;
    brake: boolean;
    wheelie: boolean;
    steerLeft: boolean;
    steerRight: boolean;
    shiftUp: boolean;
    shiftDown: boolean;
    cruise: boolean;
  }>;
  cruiseEnabled: boolean;
  onToggleCruise: () => void;
  onLeave: () => void;
  onStartRaceWithPlayer: (target: { uid: string; username: string }) => void;
  onOpenInviteDragLobby: () => void;
}

export const OpenWorldHud: React.FC<OpenWorldHudProps> = ({
  social,
  vehicle,
  sim,
  controlsRef,
  cruiseEnabled,
  onToggleCruise,
  onLeave,
  onStartRaceWithPlayer,
  onOpenInviteDragLobby,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const speedKmh = Math.max(0, Math.round(sim.speedMs * 3.6));
  const zone = getOpenWorldZone(sim.worldX, sim.worldZ);
  const nearPortal = isNearDragPortal(sim.worldX, sim.worldZ);
  const players = social.activeWorldPlayers;
  const otherPlayers = players.filter((p) => p.uid !== social.profile?.uid);

  const mapToRadar = (val: number) => 50 + (val / OPEN_WORLD_LIMIT) * 44;

  const hold = (
    field: 'throttle' | 'brake' | 'wheelie' | 'steerLeft' | 'steerRight'
  ) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      controlsRef.current[field] = true;
    },
    onPointerUp: () => {
      controlsRef.current[field] = false;
    },
    onPointerLeave: () => {
      controlsRef.current[field] = false;
    },
    onPointerCancel: () => {
      controlsRef.current[field] = false;
    },
  });

  return (
    <div
      data-testid="open-world-hud"
      className="fixed inset-0 z-20 pointer-events-none select-none flex flex-col justify-between p-2.5 sm:p-4"
    >
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-purple-500/35 bg-[#09070f]/82 backdrop-blur-md px-3 py-2 shadow-lg">
          <div className="flex items-center gap-1.5">
            <Globe2 className="w-4 h-4 text-purple-400" />
            <span className="text-xs font-black text-white uppercase tracking-wide">
              {social.activeWorldSession?.name || 'Open World'}
            </span>
          </div>
          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-600/25 border border-purple-500/40 text-purple-200">
            {social.activeWorldCode}
          </span>
          <span className="text-[11px] font-bold text-zinc-300 hidden sm:inline">
            {zone.label}
          </span>
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${
              social.worldConnected
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            {social.worldConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {social.worldConnected ? 'Online' : 'Verbinde…'}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="px-2.5 py-2 rounded-xl border border-purple-500/40 bg-[#09070f]/85 hover:bg-purple-950/60 backdrop-blur-md text-xs font-bold text-white flex items-center gap-1.5"
          >
            <Users className="w-3.5 h-3.5 text-purple-300" />
            <span>{players.length}</span>
          </button>
          <button
            type="button"
            onClick={onOpenInviteDragLobby}
            className={`px-2.5 py-2 rounded-xl border backdrop-blur-md text-xs font-bold flex items-center gap-1.5 ${
              nearPortal
                ? 'border-cyan-400 bg-cyan-600/80 text-white shadow-[0_0_20px_rgba(34,211,238,0.5)]'
                : 'border-fuchsia-500/40 bg-[#09070f]/85 hover:bg-fuchsia-950/60 text-fuchsia-200'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Drag Race</span>
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="px-2.5 py-2 rounded-xl border border-rose-500/40 bg-[#09070f]/85 hover:bg-rose-950/60 backdrop-blur-md text-xs font-bold text-rose-200 flex items-center gap-1"
            aria-label="Open World verlassen"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Verlassen</span>
          </button>
        </div>
      </div>

      {/* Collapsible Players & Invite Drawer */}
      {drawerOpen && (
        <div className="pointer-events-auto self-end w-[min(300px,calc(100vw-20px))] max-h-[55vh] overflow-y-auto rounded-2xl border border-purple-500/40 bg-[#09070f]/94 backdrop-blur-md p-3 shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-purple-200">
              Spieler in der Welt ({players.length})
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="p-1 text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            {players.map((p) => {
              const isMe = p.uid === social.profile?.uid;
              return (
                <div
                  key={p.uid}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2"
                >
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-black text-white shrink-0"
                    style={{ backgroundColor: p.avatarColor || '#9333ea' }}
                  >
                    {(p.username || 'F')[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">
                      @{p.username} {isMe && <span className="text-purple-300">(Du)</span>}
                    </div>
                    <div className="text-[10px] text-zinc-400 truncate">
                      {p.vehicleName} · {p.peakPs.toFixed(1)} PS
                    </div>
                  </div>
                  {!isMe && (
                    <button
                      type="button"
                      onClick={() => onStartRaceWithPlayer({ uid: p.uid, username: p.username })}
                      className="px-2 py-1 rounded-lg bg-fuchsia-600/80 hover:bg-fuchsia-500 text-white text-[10px] font-bold"
                    >
                      Race
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-white/10 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              Freunde einladen
            </div>
            {social.friends.length === 0 ? (
              <p className="text-[11px] text-zinc-500">Keine Freunde in der Liste.</p>
            ) : (
              social.friends.map((f) => (
                <div
                  key={f.friendUid}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-2 py-1.5"
                >
                  <span className="text-xs text-zinc-200 truncate">
                    @{f.friendUsername}{' '}
                    <span className={f.online ? 'text-emerald-400' : 'text-zinc-500'}>
                      ●
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void social.sendOpenWorldInvite(f)}
                    className="px-2 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold"
                  >
                    Einladen
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Drag Race Portal Prompt */}
      {nearPortal && (
        <div className="pointer-events-auto self-center rounded-2xl border border-cyan-400/70 bg-[#09070f]/90 backdrop-blur-md px-4 py-2.5 flex items-center gap-3 shadow-[0_0_25px_rgba(34,211,238,0.3)]">
          <Flag className="w-4 h-4 text-cyan-300" />
          <div className="text-xs">
            <div className="font-black text-white">DRAG-RACE-PORTAL</div>
            <div className="text-[10px] text-cyan-200">
              Starte ein 1-vs-1 auf der normalen Teststrecke
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (otherPlayers[0]) {
                onStartRaceWithPlayer({
                  uid: otherPlayers[0].uid,
                  username: otherPlayers[0].username,
                });
              } else {
                onOpenInviteDragLobby();
              }
            }}
            className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-black"
          >
            Starten
          </button>
        </div>
      )}

      {/* Bottom Controls + Speed + Radar */}
      <div className="flex items-end justify-between gap-2">
        {/* Left: Steering + Mini-Radar */}
        <div className="flex flex-col gap-2">
          <div className="pointer-events-auto w-24 h-24 sm:w-28 sm:h-28 rounded-2xl border border-purple-500/35 bg-[#09070f]/80 backdrop-blur-md p-1.5 shadow-lg">
            <svg viewBox="0 0 100 100" className="w-full h-full">
              <rect x="4" y="4" width="92" height="92" rx="10" fill="#130f1e" stroke="#4c1d95" strokeWidth="1.5" />
              {/* Avenues */}
              <line x1="21" y1="6" x2="21" y2="94" stroke="#312e81" strokeWidth="3" />
              <line x1="50" y1="6" x2="50" y2="94" stroke="#312e81" strokeWidth="3.5" />
              <line x1="79" y1="6" x2="79" y2="94" stroke="#312e81" strokeWidth="3" />
              <line x1="6" y1="21" x2="94" y2="21" stroke="#312e81" strokeWidth="3" />
              <line x1="6" y1="50" x2="94" y2="50" stroke="#312e81" strokeWidth="3.5" />
              <line x1="6" y1="79" x2="94" y2="79" stroke="#312e81" strokeWidth="3" />
              {/* Central Plaza */}
              <circle cx="50" cy="50" r="8" fill="#581c87" opacity="0.7" />
              {/* Drag Portal East */}
              <circle
                cx={mapToRadar(OPEN_WORLD_DRAG_PORTAL.x)}
                cy={mapToRadar(OPEN_WORLD_DRAG_PORTAL.z)}
                r="4"
                fill="#22d3ee"
              />
              {/* Real Remote Players */}
              {otherPlayers.map((p) => (
                <circle
                  key={p.uid}
                  cx={mapToRadar(p.x)}
                  cy={mapToRadar(p.z)}
                  r="3.4"
                  fill="#f472b6"
                  stroke="#fff"
                  strokeWidth="0.8"
                />
              ))}
              {/* Local Player */}
              <circle
                cx={mapToRadar(sim.worldX)}
                cy={mapToRadar(sim.worldZ)}
                r="3.8"
                fill="#a855f7"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            </svg>
          </div>
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              {...hold('steerLeft')}
              className="w-12 h-12 rounded-xl border border-purple-500/35 bg-[#09070f]/82 active:bg-purple-600/70 text-white flex items-center justify-center touch-none"
              aria-label="Links"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              type="button"
              {...hold('steerRight')}
              className="w-12 h-12 rounded-xl border border-purple-500/35 bg-[#09070f]/82 active:bg-purple-600/70 text-white flex items-center justify-center touch-none"
              aria-label="Rechts"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Center: Compact Speed & RPM Pill */}
        <div className="hidden sm:flex items-center gap-4 rounded-2xl border border-purple-500/30 bg-[#09070f]/78 backdrop-blur-md px-4 py-2">
          <div>
            <div className="text-2xl font-black font-mono leading-none text-white">
              {speedKmh} <span className="text-xs font-bold text-purple-300">km/h</span>
            </div>
            <div className="text-[10px] font-mono text-zinc-400">
              {Math.round(sim.rpm)} U/min
              {vehicle.drivetrain === 'manual' ? ` · Gang ${sim.gear}` : ' · Vario'}
            </div>
          </div>
        </div>

        {/* Right: Brake, Wheelie, Cruise, Throttle */}
        <div className="pointer-events-auto flex items-end gap-1.5">
          {vehicle.drivetrain === 'manual' && (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  controlsRef.current.shiftUp = true;
                }}
                className="w-10 h-10 rounded-lg border border-purple-500/40 bg-[#09070f]/85 active:bg-purple-600 text-white flex items-center justify-center"
                aria-label="Hochschalten"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  controlsRef.current.shiftDown = true;
                }}
                className="w-10 h-10 rounded-lg border border-purple-500/40 bg-[#09070f]/85 active:bg-purple-600 text-white flex items-center justify-center"
                aria-label="Runterschalten"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={onToggleCruise}
              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold uppercase ${
                cruiseEnabled
                  ? 'border-purple-400 bg-purple-600 text-white'
                  : 'border-white/15 bg-[#09070f]/80 text-zinc-300'
              }`}
            >
              Dauer-Gas
            </button>
            <div className="flex gap-1.5">
              <button
                type="button"
                {...hold('brake')}
                className="h-12 px-3 rounded-xl border border-rose-500/45 bg-rose-950/65 active:bg-rose-600 text-rose-100 text-[11px] font-black uppercase touch-none"
              >
                Bremse
              </button>
              <button
                type="button"
                {...hold('wheelie')}
                className="h-12 px-2.5 rounded-xl border border-amber-500/45 bg-amber-950/55 active:bg-amber-600 text-amber-100 text-[11px] font-black uppercase touch-none"
              >
                Wheelie
              </button>
              <button
                type="button"
                {...hold('throttle')}
                className="h-12 px-4 rounded-xl border border-purple-400 bg-gradient-to-t from-purple-700 to-fuchsia-500 active:brightness-125 text-white text-xs font-black uppercase touch-none shadow-[0_0_16px_rgba(168,85,247,0.45)]"
              >
                Gas
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
