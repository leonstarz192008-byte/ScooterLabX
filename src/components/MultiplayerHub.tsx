import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  ExternalLink,
  Flag,
  Globe2,
  History,
  Lock,
  LogIn,
  LogOut,
  Music2,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { musicPlayer } from '../audio/musicPlayer';
import { FriendshipDoc, SocialMultiplayerApi } from '../hooks/useSocialMultiplayer';
import { formatActivityLabel, TrackDistanceM } from '../multiplayer/dragPhysics';
import { OnlineRaceVisualState } from '../three/ScooterViewport';
import { SimState } from '../types/scooter';
import { DragRaceTrack } from './DragRaceTrack';

export type MultiplayerTab = 'openworld' | 'race' | 'friends' | 'invites' | 'history';

interface MultiplayerHubProps {
  open: boolean;
  initialTab?: MultiplayerTab;
  onClose: () => void;
  social: SocialMultiplayerApi;
  onlineRaceRef: React.MutableRefObject<OnlineRaceVisualState | null>;
  simStateRef: React.MutableRefObject<SimState>;
  onEnterOpenWorld?: () => void;
  onSuggestSongToFriend?: (friend: FriendshipDoc) => void;
}

export const MultiplayerHub: React.FC<MultiplayerHubProps> = ({
  open,
  initialTab = 'race',
  onClose,
  social,
  onlineRaceRef,
  simStateRef,
  onEnterOpenWorld,
  onSuggestSongToFriend,
}) => {
  const [tab, setTab] = useState<MultiplayerTab>(initialTab);
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [worldNameInput, setWorldNameInput] = useState('');
  const [worldPrivate, setWorldPrivate] = useState(false);
  const [worldCodeInput, setWorldCodeInput] = useState('');
  const [selectedDistance, setSelectedDistance] = useState<TrackDistanceM>(200);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (social.profile) {
      setUsernameInput((prev) => prev || social.profile!.username);
      setDisplayNameInput((prev) => prev || social.profile!.displayName);
    } else if (social.firebaseUser?.displayName) {
      setDisplayNameInput((prev) => prev || social.firebaseUser!.displayName!.slice(0, 24));
    }
  }, [social.profile, social.firebaseUser]);

  if (!open) return null;

  const activeRoom = social.activeRoom;
  const currentUid = social.firebaseUser?.uid || '';
  const isHost = Boolean(activeRoom && activeRoom.hostUid === currentUid);
  const myReady = Boolean(activeRoom && (isHost ? activeRoom.hostReady : activeRoom.guestReady));
  const inRaceView = Boolean(
    activeRoom &&
      (activeRoom.status === 'countdown' ||
        activeRoom.status === 'racing' ||
        activeRoom.status === 'finished')
  );

  const handleCopyCode = (code: string) => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    });
  };

  const tabs: Array<{ id: MultiplayerTab; label: string; shortLabel: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'openworld', label: 'Open World', shortLabel: 'World', icon: <Globe2 className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'race', label: 'Drag Race', shortLabel: 'Drag Race', icon: <Flag className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'friends', label: 'Freunde', shortLabel: 'Freunde', icon: <Users className="w-3.5 h-3.5 shrink-0" /> },
    {
      id: 'invites',
      label: 'Einladungen',
      shortLabel: 'Post',
      icon: <Bell className="w-3.5 h-3.5 shrink-0" />,
      badge: social.pendingNotificationCount || undefined,
    },
    { id: 'history', label: 'Rennverlauf', shortLabel: 'Verlauf', icon: <History className="w-3.5 h-3.5 shrink-0" /> },
  ];

  // Full-bleed 3D Drag Race HUD: render directly over the live 3D ScooterViewport without the opaque modal backdrop
  if (inRaceView && activeRoom && social.isAuthenticatedUser && social.profile) {
    return (
      <DragRaceTrack
        room={activeRoom}
        currentUid={currentUid}
        onlineRaceRef={onlineRaceRef}
        simStateRef={simStateRef}
        onPublishTelemetry={social.publishRaceTelemetry}
        onFinalizeRace={social.finalizeRace}
        onRequestRematch={social.requestRematch}
        onLeave={social.leaveRaceRoom}
      />
    );
  }

  return (
    <div
      role="dialog"
      aria-label="SCOOTERLAB X Online Multiplayer und Freunde"
      data-testid="multiplayer-hub"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 backdrop-blur-md p-2 sm:p-5"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-[#09070f] border border-purple-500/40 shadow-[0_0_50px_rgba(147,51,234,0.22)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-gradient-to-r from-[#130c24] via-[#0d0917] to-[#1a0e30] border-b border-purple-500/25">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-purple-400 shadow-[0_0_10px_#a855f7]" />
              <h2 className="font-display text-base sm:text-lg font-bold tracking-wide text-white truncate">
                SCOOTERLAB X <span className="text-purple-400">ONLINE</span>
              </h2>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              {social.profile
                ? `Angemeldet als @${social.profile.username} · Echtzeit-Sync`
                : 'Echte Freunde & faire 1v1 Drag Races mit deiner Fahrzeugphysik'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {social.isAuthenticatedUser && (
              <button
                type="button"
                onClick={() => void social.signOutAccount()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-[11px] text-slate-300 hover:text-rose-200 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Abmelden</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Online-Hub schließen"
              className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-5 sm:flex sm:items-center gap-0.5 sm:gap-1 px-1.5 sm:px-5 pt-2 bg-[#0c0814] border-b border-purple-500/20">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`relative flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 text-[10px] sm:text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                  active
                    ? 'border-purple-400 text-purple-200 bg-purple-500/10 rounded-t-lg'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                {t.icon}
                <span className="sm:hidden">{t.shortLabel}</span>
                <span className="hidden sm:inline">{t.label}</span>
                {t.badge ? (
                  <span className="absolute top-1 right-1 sm:static px-1.5 py-0.5 rounded-full bg-purple-500 text-white text-[9px] sm:text-[10px] font-bold leading-none">
                    {t.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Alerts */}
        {(social.error || social.notice) && (
          <div className="px-4 sm:px-6 pt-3 space-y-1.5">
            {social.error && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
                <span>{social.error}</span>
                <button type="button" onClick={social.clearError} className="text-rose-300 hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {social.notice && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-purple-500/15 border border-purple-500/40 text-xs text-purple-200">
                <span>{social.notice}</span>
                <button type="button" onClick={social.clearNotice} className="text-purple-300 hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto dock-scroll p-4 sm:p-6 space-y-4">
          {/* Email & Password Auth Gate (works in Web, PWA & Android APK without Google Sign-In) */}
          {!social.isAuthenticatedUser ? (
            <div className="rounded-2xl bg-gradient-to-br from-[#160e2a] to-[#0c0814] border border-purple-500/35 p-5 sm:p-6 space-y-4 max-w-md mx-auto my-2">
              <div className="text-center space-y-1.5">
                <div className="w-11 h-11 rounded-2xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center mx-auto">
                  <Users className="w-5 h-5 text-purple-300" />
                </div>
                <h3 className="font-display text-lg font-bold text-white">
                  {authMode === 'login'
                    ? 'Online anmelden'
                    : authMode === 'register'
                      ? 'Online-Konto erstellen'
                      : 'Passwort zurücksetzen'}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {authMode === 'reset'
                    ? 'Gib deine E-Mail ein, um einen Reset-Link zu erhalten.'
                    : 'Melde dich mit E-Mail und Passwort an — funktioniert auch direkt in der Android-APK ohne Google.'}
                </p>
              </div>

              {authMode !== 'reset' && (
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/45 border border-purple-500/25">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      social.clearError();
                      social.clearNotice();
                    }}
                    className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                      authMode === 'login'
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Anmelden
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      social.clearError();
                      social.clearNotice();
                    }}
                    className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                      authMode === 'register'
                        ? 'bg-purple-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Registrieren
                  </button>
                </div>
              )}

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (authMode === 'login') {
                    void social.signInWithEmail(emailInput, passwordInput).then((ok) => {
                      if (ok) setPasswordInput('');
                    });
                  } else if (authMode === 'register') {
                    void social
                      .registerWithEmail(emailInput, passwordInput, usernameInput, displayNameInput)
                      .then((ok) => {
                        if (ok) setPasswordInput('');
                      });
                  } else {
                    void social.resetPassword(emailInput).then((ok) => {
                      if (ok) setAuthMode('login');
                    });
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">E-Mail</label>
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="fahrer@beispiel.de"
                    className="w-full px-3 py-2.5 rounded-lg bg-black/50 border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                  />
                </div>

                {authMode !== 'reset' && (
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">Passwort</label>
                    <input
                      type="password"
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      required
                      minLength={6}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Mindestens 6 Zeichen"
                      className="w-full px-3 py-2.5 rounded-lg bg-black/50 border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                    />
                  </div>
                )}

                {authMode === 'register' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">@Benutzername</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-purple-400 font-bold text-sm">@</span>
                        <input
                          type="text"
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value)}
                          placeholder="aerox_king"
                          maxLength={18}
                          className="w-full pl-7 pr-3 py-2 rounded-lg bg-black/50 border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">Anzeigename</label>
                      <input
                        type="text"
                        value={displayNameInput}
                        onChange={(e) => setDisplayNameInput(e.target.value)}
                        placeholder="Max"
                        maxLength={28}
                        className="w-full px-3 py-2 rounded-lg bg-black/50 border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={social.authBusy}
                  className="inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm shadow-[0_0_24px_rgba(147,51,234,0.45)] transition-colors disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" />
                  {social.authBusy
                    ? 'Bitte warten…'
                    : authMode === 'login'
                      ? 'Mit E-Mail anmelden'
                      : authMode === 'register'
                        ? 'Konto erstellen & starten'
                        : 'Reset-Link senden'}
                </button>
              </form>

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                {authMode === 'login' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('reset');
                      social.clearError();
                      social.clearNotice();
                    }}
                    className="text-purple-300 hover:text-purple-200 underline underline-offset-2"
                  >
                    Passwort vergessen?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      social.clearError();
                      social.clearNotice();
                    }}
                    className="text-purple-300 hover:text-purple-200 underline underline-offset-2"
                  >
                    Zurück zur Anmeldung
                  </button>
                )}
                <span>Kein Google-Konto nötig</span>
              </div>

              <p className="text-[10px] text-slate-400 text-center leading-relaxed border-t border-white/10 pt-2.5">
                Deine Fahrzeuge, Setups, MP3s und dein Guthaben bleiben vollständig erhalten.
              </p>
            </div>
          ) : !social.profile && social.profileLoaded ? (
            /* Username Setup Gate */
            <div className="rounded-2xl bg-[#120c20] border border-purple-500/35 p-5 max-w-md mx-auto space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Dein @Benutzername
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Freunde finden dich eindeutig über diesen Namen.
                </p>
              </div>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void social.claimUsername(usernameInput, displayNameInput);
                }}
              >
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Benutzername</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-purple-400 font-bold text-sm">@</span>
                    <input
                      type="text"
                      value={usernameInput}
                      onChange={(e) => setUsernameInput(e.target.value)}
                      placeholder="aerox_king"
                      maxLength={18}
                      className="w-full pl-7 pr-3 py-2 rounded-lg bg-black/50 border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Anzeigename</label>
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    placeholder="Max"
                    maxLength={28}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm transition-colors"
                >
                  Profil speichern & loslegen
                </button>
              </form>
            </div>
          ) : tab === 'openworld' ? (
            /* TAB 0: 3D ONLINE OPEN WORLD */
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-gradient-to-br from-[#160f28] to-[#0c0815] border border-purple-500/35 p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <Globe2 className="w-5 h-5 text-purple-400" />
                    <h3 className="font-display text-base font-bold text-white">Eigene Open World</h3>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Fahre frei mit Freunden über die 360×360m-Stadt, trefft euch an der Plaza oder startet direkt am Ost-Portal ein 1v1 Drag Race. Jeder fährt mit seinem echten 3D-Setup!
                  </p>
                  <input
                    type="text"
                    value={worldNameInput}
                    onChange={(e) => setWorldNameInput(e.target.value)}
                    placeholder="Weltname (z. B. Abend-Meetup)"
                    maxLength={48}
                    className="w-full px-3 py-2 rounded-lg bg-black/50 border border-purple-500/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={worldPrivate}
                      onChange={(e) => setWorldPrivate(e.target.checked)}
                      className="accent-purple-500"
                    />
                    <Lock className="w-3.5 h-3.5 text-purple-400" />
                    Privat (nur mit Code / Einladung)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      void social.createOpenWorldSession(worldNameInput, worldPrivate).then((code) => {
                        if (code) {
                          onEnterOpenWorld?.();
                        }
                      });
                    }}
                    className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm shadow-[0_0_18px_rgba(147,51,234,0.4)] transition-colors"
                  >
                    Welt starten & losfahren
                  </button>
                </div>

                <div className="rounded-2xl bg-[#100b1a] border border-white/12 p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <Users className="w-5 h-5 text-cyan-400" />
                    <h3 className="font-display text-base font-bold text-white">Welt per Code betreten</h3>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Gib den 6-stelligen Welt-Code eines Freundes ein – funktioniert übers Internet auch aus verschiedenen WLAN-Netzen.
                  </p>
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void social.joinOpenWorldSession(worldCodeInput).then((ok) => {
                        if (ok) onEnterOpenWorld?.();
                      });
                    }}
                  >
                    <input
                      type="text"
                      value={worldCodeInput}
                      onChange={(e) => setWorldCodeInput(e.target.value.toUpperCase().slice(0, 6))}
                      placeholder="OWX9K2"
                      className="w-full px-3 py-2.5 rounded-lg bg-black/50 border border-cyan-500/30 font-mono-num text-center text-lg tracking-widest text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      disabled={worldCodeInput.trim().length !== 6}
                      className="w-full py-2.5 rounded-xl bg-cyan-600/80 hover:bg-cyan-500 text-white font-semibold text-sm disabled:opacity-45 transition-colors"
                    >
                      Open World beitreten
                    </button>
                  </form>
                </div>
              </div>

              {/* Strictly REAL active public Open World sessions */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">
                  Öffentliche Welten ({social.publicOpenWorlds.length})
                </h3>
                {social.publicOpenWorlds.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-purple-500/25 p-5 text-center text-xs text-slate-400">
                    Gerade keine öffentliche Open World aktiv. Starte oben deine eigene und lade Freunde ein!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {social.publicOpenWorlds.map((w) => (
                      <div
                        key={w.worldCode}
                        className="rounded-xl bg-[#100b1a] border border-purple-500/30 p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{w.name}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            Host @{w.hostUsername} · Code <span className="font-mono text-purple-300">{w.worldCode}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void social.joinOpenWorldSession(w.worldCode).then((ok) => {
                              if (ok) onEnterOpenWorld?.();
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shrink-0"
                        >
                          Beitreten
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'race' ? (
            /* TAB 1: DRAG RACE ONLINE */
            activeRoom ? (
              /* Active Waiting Lobby */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#130d21] border border-purple-500/35 px-4 py-3">
                  <div>
                    <div className="text-[11px] text-slate-400">Privater Rennraum-Code</div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-mono-num text-2xl font-bold tracking-widest text-purple-300">
                        {activeRoom.roomCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(activeRoom.roomCode)}
                        className="p-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/30 text-purple-200 transition-colors"
                        title="Code kopieren"
                      >
                        {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isHost && (
                      <div className="flex rounded-lg overflow-hidden border border-purple-500/30">
                        {([200, 400] as TrackDistanceM[]).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => void social.setRoomDistance(d)}
                            className={`px-3 py-1.5 text-xs font-semibold ${
                              activeRoom.trackDistanceM === d
                                ? 'bg-purple-600 text-white'
                                : 'bg-black/40 text-slate-300 hover:text-white'
                            }`}
                          >
                            {d} m
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={social.leaveRaceRoom}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-300"
                    >
                      Verlassen
                    </button>
                  </div>
                </div>

                {/* Vehicle vs Vehicle Spec Comparison */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Host Card */}
                  <div className="rounded-2xl bg-[#100b1a] border border-purple-500/35 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-purple-300">
                          {activeRoom.hostName} (@{activeRoom.hostUsername})
                        </div>
                        <div className="text-sm font-display font-bold text-white">
                          {activeRoom.hostVehicleSummary?.vehicleName || 'Scooter'}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          activeRoom.hostReady
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-white/10 text-slate-400'
                        }`}
                      >
                        {activeRoom.hostReady ? 'Bereit' : 'Wartet'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 font-mono-num text-center bg-black/40 rounded-xl p-2.5 text-xs">
                      <div>
                        <div className="text-[10px] font-sans text-slate-400">Leistung</div>
                        <div className="font-bold text-white">{activeRoom.hostVehicleSummary?.peakPs ?? '—'} PS</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-sans text-slate-400">Drehmoment</div>
                        <div className="font-bold text-white">{activeRoom.hostVehicleSummary?.peakNm ?? '—'} Nm</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-sans text-slate-400">Topspeed</div>
                        <div className="font-bold text-purple-300">~{activeRoom.hostVehicleSummary?.theoreticalTopSpeedKmh ?? '—'} km/h</div>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-300 space-y-1">
                      <div><span className="text-slate-500">Zylinder:</span> {activeRoom.hostVehicleSummary?.cylinderName}</div>
                      <div><span className="text-slate-500">Auspuff:</span> {activeRoom.hostVehicleSummary?.exhaustName}</div>
                      <div><span className="text-slate-500">Vergaser:</span> {activeRoom.hostVehicleSummary?.carbName}</div>
                      <div><span className="text-slate-500">Abstimmung:</span> {activeRoom.hostVehicleSummary?.driveInfo} · {activeRoom.hostVehicleSummary?.totalMassKg} kg</div>
                    </div>
                  </div>

                  {/* Guest Card */}
                  <div className="rounded-2xl bg-[#100b1a] border border-white/12 p-4 space-y-2.5">
                    {activeRoom.guestUid ? (
                      <>
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-xs font-bold text-cyan-300">
                              {activeRoom.guestName} (@{activeRoom.guestUsername})
                            </div>
                            <div className="text-sm font-display font-bold text-white">
                              {activeRoom.guestVehicleSummary?.vehicleName || 'Scooter'}
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              activeRoom.guestReady
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-white/10 text-slate-400'
                            }`}
                          >
                            {activeRoom.guestReady ? 'Bereit' : 'Wartet'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 font-mono-num text-center bg-black/40 rounded-xl p-2.5 text-xs">
                          <div>
                            <div className="text-[10px] font-sans text-slate-400">Leistung</div>
                            <div className="font-bold text-white">{activeRoom.guestVehicleSummary?.peakPs ?? '—'} PS</div>
                          </div>
                          <div>
                            <div className="text-[10px] font-sans text-slate-400">Drehmoment</div>
                            <div className="font-bold text-white">{activeRoom.guestVehicleSummary?.peakNm ?? '—'} Nm</div>
                          </div>
                          <div>
                            <div className="text-[10px] font-sans text-slate-400">Topspeed</div>
                            <div className="font-bold text-cyan-300">~{activeRoom.guestVehicleSummary?.theoreticalTopSpeedKmh ?? '—'} km/h</div>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-300 space-y-1">
                          <div><span className="text-slate-500">Zylinder:</span> {activeRoom.guestVehicleSummary?.cylinderName}</div>
                          <div><span className="text-slate-500">Auspuff:</span> {activeRoom.guestVehicleSummary?.exhaustName}</div>
                          <div><span className="text-slate-500">Vergaser:</span> {activeRoom.guestVehicleSummary?.carbName}</div>
                          <div><span className="text-slate-500">Abstimmung:</span> {activeRoom.guestVehicleSummary?.driveInfo} · {activeRoom.guestVehicleSummary?.totalMassKg} kg</div>
                        </div>
                      </>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center py-6 space-y-2">
                        <Users className="w-7 h-7 text-purple-400/70" />
                        <div className="text-xs font-semibold text-white">Warte auf einen Gegner…</div>
                        <p className="text-[11px] text-slate-400 max-w-xs">
                          Teile den Code <span className="font-mono-num text-purple-300 font-bold">{activeRoom.roomCode}</span> oder lade einen Freund direkt unten ein.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Ready / Start Buttons */}
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => void social.setRoomReady(!myReady)}
                    className={`flex-1 py-3 px-4 rounded-xl font-semibold text-sm transition-colors ${
                      myReady
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                        : 'bg-white/[0.08] hover:bg-white/[0.14] text-white border border-purple-500/35'
                    }`}
                  >
                    {myReady ? '✓ Bereit (klicken zum Aufheben)' : 'Ich bin bereit'}
                  </button>
                  {isHost && (
                    <button
                      type="button"
                      disabled={!activeRoom.guestUid || !activeRoom.hostReady || !activeRoom.guestReady}
                      onClick={() => void social.startRaceCountdown()}
                      className="flex-1 py-3 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-display font-bold text-sm shadow-[0_0_20px_rgba(147,51,234,0.45)] disabled:opacity-40 transition-colors"
                    >
                      Rennen starten (Ampel)
                    </button>
                  )}
                </div>

                {/* Quick Invite Friends into Open Room */}
                {!activeRoom.guestUid && social.friends.length > 0 && (
                  <div className="rounded-xl bg-[#0e0a18] border border-purple-500/20 p-3 space-y-2">
                    <div className="text-xs font-semibold text-slate-200">Freund direkt einladen</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {social.friends.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-2 bg-black/40 border border-white/10 rounded-lg px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  f.online ? 'bg-emerald-400' : 'bg-slate-600'
                                }`}
                              />
                              <span className="text-xs font-semibold text-white truncate">
                                @{f.friendUsername}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {f.online && f.profile ? formatActivityLabel(f.profile.activity) : 'Offline'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void social.sendRaceInvite(f, activeRoom.trackDistanceM)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-purple-600 hover:bg-purple-500 text-[11px] font-semibold text-white shrink-0"
                          >
                            <Send className="w-3 h-3" />
                            Einladen
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Create / Join Room Panel */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-gradient-to-br from-[#160f28] to-[#0c0815] border border-purple-500/35 p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Plus className="w-5 h-5 text-purple-400" />
                    <h3 className="font-display text-base font-bold text-white">Rennraum erstellen</h3>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Du fährst mit deinem aktuell konfigurierten Fahrzeug und Setup. Die exakte SCOOTERLAB-X-Physik entscheidet.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {([200, 400] as TrackDistanceM[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSelectedDistance(d)}
                        className={`py-2 rounded-lg text-xs font-bold border transition-colors ${
                          selectedDistance === d
                            ? 'bg-purple-600 border-purple-400 text-white'
                            : 'bg-black/40 border-white/10 text-slate-300 hover:text-white'
                        }`}
                      >
                        {d} m Sprint
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void social.createRaceRoom(selectedDistance)}
                    className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm shadow-[0_0_18px_rgba(147,51,234,0.4)] transition-colors"
                  >
                    Neuen Raum öffnen
                  </button>
                </div>

                <div className="rounded-2xl bg-[#100b1a] border border-white/12 p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Flag className="w-5 h-5 text-cyan-400" />
                    <h3 className="font-display text-base font-bold text-white">Mit Code beitreten</h3>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Gib den 6-stelligen Raumcode deines Freundes ein (z. B. SLX7K9), auch aus einem anderen WLAN.
                  </p>
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void social.joinRaceRoomByCode(joinCodeInput);
                    }}
                  >
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase().slice(0, 6))}
                      placeholder="SLX7K9"
                      className="w-full px-3 py-2.5 rounded-lg bg-black/50 border border-purple-500/30 font-mono-num text-center text-lg tracking-widest text-white placeholder:text-slate-600 focus:outline-none focus:border-purple-400"
                    />
                    <button
                      type="submit"
                      disabled={joinCodeInput.trim().length !== 6}
                      className="w-full py-2.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] text-white font-semibold text-sm disabled:opacity-45 transition-colors"
                    >
                      Raum beitreten
                    </button>
                  </form>
                </div>
              </div>
            )
          ) : tab === 'friends' ? (
            /* TAB 2: FREUNDE */
            <div className="space-y-5">
              {/* Own Profile / Username Editor */}
              <div className="rounded-xl bg-[#120d1d] border border-purple-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shrink-0 border border-purple-400/40"
                    style={{ backgroundColor: social.profile?.avatarColor || '#9333ea' }}
                  >
                    {(social.profile?.username || 'S').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">
                      {social.profile?.displayName}
                    </div>
                    <div className="text-xs text-purple-300 font-mono">
                      @{social.profile?.username}
                    </div>
                  </div>
                </div>
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void social.claimUsername(usernameInput, displayNameInput);
                  }}
                >
                  <input
                    type="text"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="neuer_name"
                    maxLength={18}
                    className="w-36 px-2.5 py-1.5 rounded-lg bg-black/50 border border-purple-500/30 text-xs text-white focus:outline-none focus:border-purple-400"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white shrink-0"
                  >
                    Ändern
                  </button>
                </form>
              </div>

              {/* Username Search */}
              <div className="space-y-2.5">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void social.searchUsersByUsername(searchInput);
                  }}
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Freund per @Benutzername suchen…"
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-purple-500/30 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={social.searching || searchInput.trim().length < 2}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {social.searching ? 'Suche…' : 'Suchen'}
                  </button>
                </form>

                {social.searchResults.length > 0 && (
                  <div className="space-y-1.5">
                    {social.searchResults.map((u) => {
                      const alreadyFriend = social.friends.some((f) => f.friendUid === u.uid);
                      const alreadySent = social.outgoingRequests.some((r) => r.toUid === u.uid);
                      return (
                        <div
                          key={u.uid}
                          className="flex items-center justify-between gap-2 bg-[#140e24] border border-purple-500/25 rounded-xl px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              @{u.username} <span className="font-normal text-slate-400">· {u.displayName}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {u.vehicleName} · {u.peakPs.toFixed(1)} PS
                            </div>
                          </div>
                          {alreadyFriend ? (
                            <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1 shrink-0">
                              <UserCheck className="w-3.5 h-3.5" /> Befreundet
                            </span>
                          ) : alreadySent ? (
                            <span className="text-[11px] text-purple-300 shrink-0">Angefragt</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void social.sendFriendRequest(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-semibold text-white shrink-0"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              Anfragen
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Real Friends List */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">
                  Deine Freunde ({social.friends.length})
                </h3>
                {social.friends.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-purple-500/25 p-6 text-center text-xs text-slate-400">
                    Noch keine Freunde hinzugefügt. Suche oben nach dem @Benutzernamen eines Freundes.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {social.friends.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-xl bg-[#100b1a] border border-purple-500/25 p-3 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            <div
                              className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold text-white"
                              style={{ backgroundColor: f.profile?.avatarColor || '#7c3aed' }}
                            >
                              {f.friendUsername.slice(0, 1).toUpperCase()}
                            </div>
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#100b1a] ${
                                f.online ? 'bg-emerald-400' : 'bg-slate-600'
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              @{f.friendUsername}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {f.online && f.profile ? (
                                <span className="text-emerald-300">
                                  {formatActivityLabel(f.profile.activity)}
                                </span>
                              ) : (
                                'Offline'
                              )}
                              {f.profile?.vehicleName ? ` · ${f.profile.vehicleName}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {onSuggestSongToFriend && (
                            <button
                              type="button"
                              onClick={() => onSuggestSongToFriend(f)}
                              title="Song vorschlagen"
                              className="p-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/45 border border-emerald-500/35 text-emerald-300"
                            >
                              <Music2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              void social.sendOpenWorldInvite(f).then((code) => {
                                if (code) onEnterOpenWorld?.();
                              });
                            }}
                            title="In Open World einladen"
                            className="p-1.5 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/45 border border-cyan-500/35 text-cyan-300"
                          >
                            <Globe2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void social.sendRaceInvite(f, 200).then((code) => {
                                if (code) setTab('race');
                              });
                            }}
                            title="Zum Drag Race einladen"
                            className="p-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void social.removeFriend(f.id)}
                            title="Freund entfernen"
                            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'invites' ? (
            /* TAB 3: EINLADUNGEN */
            <div className="space-y-5">
              {/* Open World Invites */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  Open-World-Einladungen ({social.incomingWorldInvites.length})
                </h3>
                {social.incomingWorldInvites.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-slate-400">
                    Keine offenen Open-World-Einladungen.
                  </div>
                ) : (
                  social.incomingWorldInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="rounded-xl bg-[#0e1522] border border-cyan-500/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">
                          @{inv.fromUsername} lädt dich in „{inv.worldName}“ ein
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {inv.fromVehicle} · Code <span className="font-mono text-cyan-300">{inv.worldCode}</span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void social.acceptOpenWorldInvite(inv).then((ok) => {
                              if (ok) onEnterOpenWorld?.();
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                        >
                          Beitreten
                        </button>
                        <button
                          type="button"
                          onClick={() => void social.declineOpenWorldInvite(inv)}
                          className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-300 text-xs font-semibold"
                        >
                          Ablehnen
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Song Suggestions */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Songvorschläge ({social.incomingSongSuggestions.length})
                </h3>
                {social.incomingSongSuggestions.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-slate-400">
                    Keine offenen Songvorschläge.
                  </div>
                ) : (
                  social.incomingSongSuggestions.map((sug) => (
                    <div
                      key={sug.id}
                      className="rounded-xl bg-[#101815] border border-emerald-500/35 p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">
                          {sug.trackTitle} <span className="font-normal text-slate-400">· {sug.trackArtist}</span>
                        </div>
                        <div className="text-[11px] text-emerald-300">
                          von @{sug.fromUsername} {sug.message ? `— „${sug.message}“` : ''}
                        </div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await musicPlayer.playSuggestedTrack(sug);
                            if (res.ok) await social.acceptSongSuggestion(sug);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                        >
                          <Play className="w-3 h-3" />
                          Spielen
                        </button>
                        {sug.source === 'spotify' && (
                          <a
                            href={
                              sug.trackId
                                ? `https://open.spotify.com/track/${encodeURIComponent(sug.trackId)}`
                                : `https://open.spotify.com/search/${encodeURIComponent(`${sug.trackTitle} ${sug.trackArtist}`.trim())}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void social.acceptSongSuggestion(sug)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-emerald-200 text-xs font-semibold"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Spotify
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void social.declineSongSuggestion(sug)}
                          className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 text-xs"
                        >
                          Ablehnen
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Race Invites */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">
                  Renn-Einladungen ({social.incomingInvites.length})
                </h3>
                {social.incomingInvites.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-slate-400">
                    Keine offenen Renn-Einladungen.
                  </div>
                ) : (
                  social.incomingInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="rounded-xl bg-[#140d24] border border-purple-500/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">
                          @{inv.fromUsername} fordert dich heraus ({inv.trackDistanceM} m)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {inv.fromVehicle} · Raum <span className="font-mono-num text-purple-300">{inv.roomCode}</span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void social.acceptRaceInvite(inv).then((ok) => {
                              if (ok) setTab('race');
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                        >
                          Annehmen
                        </button>
                        <button
                          type="button"
                          onClick={() => void social.declineRaceInvite(inv)}
                          className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-300 text-xs font-semibold"
                        >
                          Ablehnen
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Friend Requests */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">
                  Freundschaftsanfragen ({social.incomingRequests.length})
                </h3>
                {social.incomingRequests.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-slate-400">
                    Keine offenen Freundschaftsanfragen.
                  </div>
                ) : (
                  social.incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-xl bg-[#100b1a] border border-purple-500/30 p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">@{req.fromUsername}</div>
                        <div className="text-[11px] text-slate-400">{req.fromDisplayName}</div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void social.acceptFriendRequest(req)}
                          className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold"
                        >
                          Annehmen
                        </button>
                        <button
                          type="button"
                          onClick={() => void social.declineFriendRequest(req)}
                          className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-300 text-xs font-semibold"
                        >
                          Ablehnen
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            /* TAB 4: RENNVERLAUF */
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">
                Letzte Online-Rennen ({social.raceHistory.length})
              </h3>
              {social.raceHistory.length === 0 ? (
                <div className="rounded-xl border border-dashed border-purple-500/25 p-6 text-center text-xs text-slate-400">
                  Noch keine abgeschlossenen Online-Rennen.
                </div>
              ) : (
                social.raceHistory.map((h) => {
                  const won = h.winnerUid === currentUid;
                  const draw = h.winnerUid === '';
                  return (
                    <div
                      key={h.id}
                      className="rounded-xl bg-[#100b1a] border border-purple-500/25 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              won
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : draw
                                  ? 'bg-purple-500/20 text-purple-300'
                                  : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {won ? 'Sieg' : draw ? 'Remis' : 'Niederlage'}
                          </span>
                          <span className="text-xs font-semibold text-white">
                            {h.hostName} vs {h.guestName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono-num">
                          <span>{h.trackDistanceM} m</span>
                          {h.verified === 'server' && (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <ShieldCheck className="w-3 h-3" /> Server
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono-num">
                        <div className="bg-black/40 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                          <span className="font-sans text-slate-300 truncate pr-2">
                            {h.hostVehicle} ({h.hostPeakPs} PS)
                          </span>
                          <span className="text-white shrink-0">
                            {h.hostFalseStart ? 'FS' : `${h.hostTimeS.toFixed(2)}s`} · {h.hostTopSpeedKmh.toFixed(0)} km/h
                          </span>
                        </div>
                        <div className="bg-black/40 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                          <span className="font-sans text-slate-300 truncate pr-2">
                            {h.guestVehicle} ({h.guestPeakPs} PS)
                          </span>
                          <span className="text-white shrink-0">
                            {h.guestFalseStart ? 'FS' : `${h.guestTimeS.toFixed(2)}s`} · {h.guestTopSpeedKmh.toFixed(0)} km/h
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
