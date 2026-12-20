import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  RefreshCw,
  Trophy,
  Upload,
  UserPlus,
  Users,
  X,
  Trash2,
} from 'lucide-react';
import { formatEur } from '../data/economy';
import { UseAccountResult } from '../hooks/useAccount';
import { SetupMetrics, TuningSetup, VehicleSpec } from '../types/scooter';

interface CommunityModalProps {
  open: boolean;
  initialTab: 'leaderboard' | 'friends' | 'account';
  onClose: () => void;
  account: UseAccountResult;
  vehicle: VehicleSpec;
  setup: TuningSetup;
  metrics: SetupMetrics;
  onOpenModMenu: () => void;
}

export const CommunityModal: React.FC<CommunityModalProps> = ({
  open,
  initialTab,
  onClose,
  account,
  vehicle,
  setup,
  metrics,
  onOpenModMenu,
}) => {
  const [tab, setTab] = useState<'leaderboard' | 'friends' | 'account'>(initialTab);
  const [nameInput, setNameInput] = useState(account.displayName);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginName, setLoginName] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setNameInput(account.displayName);
      account.clearFeedback();
    }
  }, [open, initialTab, account.displayName]);

  if (!open) return null;

  const friendUidSet = new Set(account.friends.map((f) => f.friendUid));

  const handleCopyCode = async () => {
    if (!account.friendCode) return;
    try {
      await navigator.clipboard.writeText(account.friendCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in some WebViews
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Rangliste, Freunde und Konto"
    >
      <div
        className="w-full max-w-[560px] max-h-[82vh] flex flex-col bg-[#12161f] border border-white/12 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="px-4 py-3 flex items-center justify-between border-b border-white/[0.08]">
          <div className="flex items-center gap-1">
            {(
              [
                ['leaderboard', 'Rangliste', Trophy],
                ['friends', 'Freunde', Users],
                ['account', 'Konto', UserPlus],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  account.clearFeedback();
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  tab === id
                    ? 'bg-orange-500 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Inline feedback */}
        {(account.message || account.error) && (
          <div
            className={`px-4 py-2 text-xs font-medium border-b border-white/[0.06] ${
              account.error ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {account.error || account.message}
          </div>
        )}

        {/* Content */}
        <div className="p-4 overflow-y-auto dock-scroll space-y-3">
          {/* ============ LEADERBOARD ============ */}
          {tab === 'leaderboard' && (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs text-slate-400">
                  Bestes Setup: <span className="text-white font-semibold">{vehicle.model}</span> ·{' '}
                  <span className="text-orange-400 font-mono-num">{metrics.peakPs.toFixed(1)} PS</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={account.busy}
                    onClick={() => void account.refreshLeaderboard()}
                    aria-label="Rangliste aktualisieren"
                    className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  {account.user ? (
                    <button
                      type="button"
                      disabled={account.busy}
                      onClick={() =>
                        void account.publishSetupToLeaderboard(vehicle, setup, metrics)
                      }
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs disabled:opacity-60"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Setup eintragen
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setTab('account')}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-xs"
                    >
                      Zum Eintragen anmelden
                    </button>
                  )}
                </div>
              </div>

              {account.leaderboard.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Noch keine Einträge. Sei der Erste auf der Rangliste!
                </div>
              ) : (
                <div className="space-y-1.5">
                  {account.leaderboard.map((entry, idx) => {
                    const isMe = account.user?.uid === entry.uid;
                    const isFriend = friendUidSet.has(entry.uid);
                    return (
                      <div
                        key={entry.uid}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                          isMe
                            ? 'bg-orange-500/12 border-orange-500/45'
                            : 'bg-white/[0.03] border-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span
                            className={`w-6 text-center font-display font-bold text-sm shrink-0 ${
                              idx === 0
                                ? 'text-amber-300'
                                : idx === 1
                                  ? 'text-slate-200'
                                  : idx === 2
                                    ? 'text-orange-400'
                                    : 'text-slate-500'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-white truncate">
                                {entry.displayName}
                              </span>
                              <span className="text-[10px] text-slate-400 truncate">
                                · {entry.vehicleName}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate font-mono-num">
                              <span className="text-orange-400">{entry.peakPs.toFixed(1)} PS</span> ·{' '}
                              {entry.topSpeedKmh.toFixed(0)} km/h ·{' '}
                              {entry.bestWheelieSec.toFixed(1)}s Wheelie
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono-num text-xs font-bold text-sky-300">
                            {entry.setupScore}
                          </span>
                          {account.user && !isMe && (
                            <button
                              type="button"
                              disabled={account.busy || isFriend}
                              onClick={() => void account.addFriendFromLeaderboard(entry)}
                              title={isFriend ? 'Bereits befreundet' : 'Als Freund hinzufügen'}
                              className={`p-1.5 rounded-lg text-[10px] ${
                                isFriend
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-white/[0.08] hover:bg-orange-500 hover:text-slate-950 text-slate-200'
                              }`}
                            >
                              {isFriend ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <UserPlus className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* ============ FRIENDS ============ */}
          {tab === 'friends' && (
            <>
              {!account.user ? (
                <div className="py-6 text-center space-y-3">
                  <div className="text-xs text-slate-300">
                    Melde dich an, um Freunde per Code hinzuzufügen und Setups zu vergleichen.
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('account')}
                    className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs"
                  >
                    Jetzt anmelden
                  </button>
                </div>
              ) : (
                <>
                  {account.friendCode && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                      <div>
                        <div className="text-[10px] text-slate-400">Dein Freundescode</div>
                        <div className="font-mono-num text-sm font-bold text-orange-400 tracking-wider">
                          {account.friendCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode()}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs text-white"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? 'Kopiert' : 'Kopieren'}
                      </button>
                    </div>
                  )}

                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void account.addFriendByCode(codeInput).then(() => setCodeInput(''));
                    }}
                  >
                    <input
                      type="text"
                      maxLength={8}
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                      placeholder="Freundescode eingeben…"
                      aria-label="Freundescode"
                      className="flex-1 min-w-0 bg-white/[0.05] border border-white/12 rounded-lg px-3 py-2 text-xs font-mono-num text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                    />
                    <button
                      type="submit"
                      disabled={account.busy || codeInput.trim().length !== 8}
                      className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
                    >
                      Hinzufügen
                    </button>
                  </form>

                  {account.friends.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      Noch keine Freunde hinzugefügt.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {account.friends.map((f) => {
                        const lb = account.friendEntries.find((e) => e.uid === f.friendUid);
                        return (
                          <div
                            key={f.friendUid}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-white truncate">
                                {lb?.displayName || f.displayName}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono-num truncate">
                                {lb
                                  ? `${lb.vehicleName} · ${lb.peakPs.toFixed(1)} PS · ${lb.topSpeedKmh.toFixed(0)} km/h`
                                  : `Code: ${f.friendCode} · noch kein Setup`}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={account.busy}
                              onClick={() => void account.removeFriend(f.friendUid)}
                              aria-label={`${f.displayName} entfernen`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-white/[0.06]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* ============ ACCOUNT ============ */}
          {tab === 'account' && (
            <>
              {!account.user ? (
                <div className="py-4 space-y-4">
                  <div className="text-center space-y-1">
                    <div className="text-sm font-semibold text-white">Einfach anmelden</div>
                    <div className="text-xs text-slate-400 max-w-sm mx-auto">
                      Gib einfach eine E-Mail und deinen Namen ein — ohne Passwort oder Bestätigung. Dein Guthaben ({formatEur(account.progression.cash)}) bleibt gespeichert.
                    </div>
                  </div>
                  <form
                    noValidate
                    className="space-y-2.5 max-w-sm mx-auto"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void account.signInWithEmail(loginEmail, loginName).then((ok) => {
                        if (ok) {
                          setLoginEmail('');
                          setLoginName('');
                        }
                      });
                    }}
                  >
                    <div className="space-y-1">
                      <label htmlFor="slx-login-email" className="text-[11px] text-slate-400">
                        E-Mail
                      </label>
                      <input
                        id="slx-login-email"
                        type="email"
                        maxLength={80}
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="name@beispiel.de"
                        className="w-full bg-white/[0.05] border border-white/12 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="slx-login-name" className="text-[11px] text-slate-400">
                        Name (für die Rangliste)
                      </label>
                      <input
                        id="slx-login-name"
                        type="text"
                        maxLength={20}
                        value={loginName}
                        onChange={(e) => setLoginName(e.target.value)}
                        placeholder="Dein Spielername"
                        className="w-full bg-white/[0.05] border border-white/12 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={account.busy}
                      className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs transition-colors disabled:opacity-60"
                    >
                      Anmelden
                    </button>
                  </form>
                  <div className="pt-1 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenModMenu();
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-slate-400 hover:text-orange-300 transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Schlüssel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-[11px] text-slate-400 truncate">
                    Angemeldet als <span className="text-slate-200 font-medium">{account.user.email}</span>
                  </div>
                  <form
                    className="space-y-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void account.updateDisplayName(nameInput);
                    }}
                  >
                    <label htmlFor="slx-display-name" className="text-[11px] text-slate-400">
                      Dein Name auf der Rangliste
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="slx-display-name"
                        type="text"
                        maxLength={20}
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        className="flex-1 min-w-0 bg-white/[0.05] border border-white/12 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
                      />
                      <button
                        type="submit"
                        disabled={account.busy}
                        className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-xs"
                      >
                        Speichern
                      </button>
                    </div>
                  </form>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                      <div className="text-[10px] text-slate-400">Guthaben</div>
                      <div className="font-mono-num font-bold text-amber-300">
                        {formatEur(account.progression.cash)}
                      </div>
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                      <div className="text-[10px] text-slate-400">Topspeed</div>
                      <div className="font-mono-num font-bold text-white">
                        {account.progression.bestTopSpeedKmh.toFixed(0)} km/h
                      </div>
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                      <div className="text-[10px] text-slate-400">Bester Wheelie</div>
                      <div className="font-mono-num font-bold text-orange-400">
                        {account.progression.bestWheelieSec.toFixed(1)} s
                      </div>
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                      <div className="text-[10px] text-slate-400">Freigeschaltet</div>
                      <div className="font-mono-num font-bold text-sky-300">
                        {account.progression.unlockedVehicles.length}/20
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 font-mono-num">
                      Code: {account.friendCode}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenModMenu();
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-xs text-slate-300 hover:text-orange-300"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Schlüssel
                      </button>
                      <button
                        type="button"
                        onClick={() => void account.signOutAccount()}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-xs text-slate-300 hover:text-rose-300"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Abmelden
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
