import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Disc3,
  ExternalLink,
  ListMusic,
  Loader2,
  LogOut,
  Music,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  SkipBack,
  SkipForward,
  Smartphone,
  Trash2,
  Upload,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { MusicPlayerState, SpotifyTrackItem, musicPlayer } from '../audio/musicPlayer';
import { formatTimeMMSS, isTrustedOAuthOrigin } from '../audio/musicPlayerLogic';
import { ViewMode } from '../types/scooter';

interface MusicPanelProps {
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
  viewMode: ViewMode;
  musicState: MusicPlayerState;
  onSuggestSong?: () => void;
}

interface SeekScrubberProps {
  positionSec: number;
  durationSec: number;
  accentHex: string;
  disabled?: boolean;
  compact?: boolean;
  onSeek: (targetSec: number) => void;
}

const SeekScrubber: React.FC<SeekScrubberProps> = ({
  positionSec,
  durationSec,
  accentHex,
  disabled,
  compact,
  onSeek,
}) => {
  const [draggingSec, setDraggingSec] = useState<number | null>(null);
  const displaySec = draggingSec !== null ? draggingSec : positionSec;
  const maxSec = Math.max(1, durationSec || 1);
  const pct = durationSec > 0 ? Math.min(100, Math.max(0, (displaySec / maxSec) * 100)) : 0;

  return (
    <div className="w-full select-none">
      <div className="relative flex items-center h-4">
        <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden pointer-events-none">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{ width: `${pct}%`, backgroundColor: accentHex }}
          />
        </div>
        <input
          type="range"
          aria-label="Titelposition spulen"
          min={0}
          max={durationSec > 0 ? durationSec : 1}
          step={0.25}
          disabled={disabled || durationSec <= 0}
          value={Math.min(maxSec, Math.max(0, displaySec))}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            setDraggingSec(val);
            onSeek(val);
          }}
          onPointerUp={() => setDraggingSec(null)}
          onMouseUp={() => setDraggingSec(null)}
          onTouchEnd={() => setDraggingSec(null)}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
        />
        {durationSec > 0 && (
          <div
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow-md border border-black/30"
            style={{ left: `${pct}%` }}
          />
        )}
      </div>
      <div
        className={`flex items-center justify-between font-mono-num text-slate-400 ${
          compact ? 'text-[10px] -mt-0.5' : 'text-[11px] mt-0.5'
        }`}
      >
        <span>{formatTimeMMSS(displaySec)}</span>
        <span>{durationSec > 0 ? formatTimeMMSS(durationSec) : '--:--'}</span>
      </div>
    </div>
  );
};

export const MusicMiniBar: React.FC<{
  viewMode: ViewMode;
  musicState: MusicPlayerState;
  panelOpen: boolean;
  onOpenPanel: () => void;
}> = ({ viewMode, musicState, panelOpen, onOpenPanel }) => {
  const [volumeOpen, setVolumeOpen] = useState(false);

  useEffect(() => {
    if (panelOpen) setVolumeOpen(false);
  }, [panelOpen]);

  if (panelOpen) return null;

  const isSpotify = musicState.source === 'spotify';
  const accentHex = isSpotify ? '#1DB954' : '#f97316';
  const hasTrack = Boolean(musicState.trackTitle);
  const pct =
    musicState.durationSec > 0
      ? Math.min(100, Math.max(0, (musicState.positionSec / musicState.durationSec) * 100))
      : 0;
  const topClass =
    viewMode === 'drive'
      ? 'top-[148px] sm:top-[62px]'
      : 'top-[96px] sm:top-[62px]';

  // Compact idle pill top-right when no song is active yet (tapping opens full MusicPanel)
  if (!hasTrack) {
    return (
      <button
        type="button"
        data-testid="music-mini-player"
        onClick={onOpenPanel}
        className={`fixed ${topClass} right-3 sm:right-5 z-20 hidden sm:flex items-center gap-2 bg-[#0b0912]/90 backdrop-blur-md border border-purple-500/30 hover:border-purple-400/60 rounded-xl px-2.5 py-1.5 shadow-lg shadow-black/40 transition-colors text-left`}
        title="Spotify oder MP3 öffnen"
      >
        <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-purple-500/15 border border-purple-500/30">
          <Music className="w-3.5 h-3.5 text-purple-300" />
        </div>
        <div className="min-w-0 pr-0.5">
          <div className="text-[11px] font-semibold text-slate-100 leading-tight whitespace-nowrap">
            {musicState.spotifyConnected ? 'Spotify bereit' : 'Musik wählen'}
          </div>
          <div className="text-[10px] text-slate-400 leading-tight whitespace-nowrap">
            {isSpotify ? 'Spotify · öffnen' : 'MP3 · öffnen'}
          </div>
        </div>
      </button>
    );
  }

  return (
    <div
      data-testid="music-mini-player"
      className={`fixed ${topClass} right-3 sm:right-5 z-20 max-w-[calc(100vw-24px)] w-[252px] sm:w-[274px] bg-[#0b0912]/92 backdrop-blur-md border border-purple-500/35 rounded-xl overflow-visible shadow-xl shadow-black/50`}
    >
      <div className="px-2 py-1.5 flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenPanel}
          className="flex items-center gap-2 min-w-0 flex-1 text-left"
          title="Musikfenster öffnen"
        >
          {musicState.coverUrl ? (
            <img
              src={musicState.coverUrl}
              alt=""
              className="w-8 h-8 rounded-md object-cover shrink-0 border border-white/10"
            />
          ) : (
            <div className="w-8 h-8 rounded-md flex items-center justify-center shrink-0 bg-purple-500/15 border border-purple-500/30">
              <Disc3 className="w-4 h-4 text-purple-300" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: musicState.isPlaying ? accentHex : '#64748b' }}
              />
              <span className="text-[11px] font-semibold text-slate-100 truncate leading-tight">
                {musicState.trackTitle}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 truncate leading-tight mt-0.5">
              {musicState.trackArtist || (isSpotify ? 'Spotify' : 'Eigene MP3')}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => void musicPlayer.togglePlay()}
            aria-label={musicState.isPlaying ? 'Pausieren' : 'Abspielen'}
            className="w-7 h-7 rounded-lg flex items-center justify-center bg-purple-600 hover:bg-purple-500 text-white transition-colors"
          >
            {musicState.isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5 ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void musicPlayer.nextTrack()}
            aria-label="Nächster Titel"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setVolumeOpen((v) => !v)}
            aria-label="Lautstärke regeln"
            aria-expanded={volumeOpen}
            className={`w-6 h-7 rounded-lg flex items-center justify-center transition-colors ${
              volumeOpen
                ? 'bg-purple-500/25 text-purple-200'
                : 'text-slate-400 hover:text-white hover:bg-white/10'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Subtle bottom progress bar */}
      <div className="h-[2px] w-full bg-white/10 rounded-b-xl overflow-hidden">
        <div
          className="h-full transition-[width] duration-150"
          style={{ width: `${pct}%`, backgroundColor: accentHex }}
        />
      </div>

      {/* Optional compact volume popover */}
      {volumeOpen && (
        <div className="absolute right-0 top-[calc(100%+6px)] w-52 bg-[#0b0912]/96 backdrop-blur-md border border-purple-500/35 rounded-xl px-3 py-2 shadow-xl shadow-black/60 flex items-center gap-2 z-30">
          <Volume2 className="w-3.5 h-3.5 text-purple-300 shrink-0" />
          <input
            type="range"
            aria-label="Mini-Player Lautstärke"
            min={0}
            max={1}
            step={0.01}
            value={musicState.volume}
            onChange={(e) => musicPlayer.setVolume(parseFloat(e.target.value))}
            className="slx-slider flex-1"
          />
          <span className="text-[10px] font-mono-num text-slate-300 w-7 text-right">
            {Math.round(musicState.volume * 100)}%
          </span>
        </div>
      )}
    </div>
  );
};

export const MusicPanel: React.FC<MusicPanelProps> = ({
  open,
  onClose,
  musicState,
  onSuggestSong,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [connecting, setConnecting] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedCallback, setCopiedCallback] = useState(false);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setOauthError(null);
        musicPlayer.clearSpotifyError();
        musicPlayer.setSource('spotify');
        void musicPlayer.refreshSpotifyStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setOauthError(event.data.error || 'Spotify-Anmeldung fehlgeschlagen.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, []);

  if (!open) return null;

  const isSpotifyTab = musicState.source === 'spotify';
  const accentHex = isSpotifyTab ? '#1DB954' : '#f97316';
  const callbackUrl =
    musicState.spotifyRedirectUri ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback');
  const isPremium = musicState.spotifyUser?.product === 'premium';

  const handleConnectSpotify = async () => {
    setOauthError(null);
    musicPlayer.clearSpotifyError();
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setConnecting(false);
        setOauthError(
          data.error || `Spotify-Anmeldelink konnte nicht erstellt werden (HTTP ${res.status}).`
        );
        return;
      }

      const popup = window.open(data.url, 'oauth_popup', 'width=560,height=720');
      if (!popup) {
        setConnecting(false);
        setOauthError('Bitte Popups für diese Seite erlauben, um Spotify zu verbinden.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        const ok = await musicPlayer.refreshSpotifyStatus();
        if (ok) {
          musicPlayer.setSource('spotify');
        }
      }, 500);
    } catch {
      setConnecting(false);
      setOauthError('Verbindung zum Server für Spotify OAuth fehlgeschlagen.');
    }
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      const res = await musicPlayer.addLocalFiles(files);
      if (res.error) setUploadError(res.error);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleCopyCallback = () => {
    void navigator.clipboard?.writeText(callbackUrl).then(() => {
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 1800);
    });
  };

  const activeError = oauthError || musicState.spotifyError;

  return (
    <div
      role="dialog"
      aria-label="Hintergrundmusik und Spotify"
      data-testid="music-panel"
      className="safe-top-popover fixed right-3 sm:right-5 z-40 w-[min(375px,calc(100vw-24px))] max-h-[calc(100vh-110px)] flex flex-col bg-[#141820]/98 backdrop-blur-md border border-white/12 rounded-xl shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0">
          <Music className="w-4 h-4 text-[#1DB954] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-100 leading-tight">Hintergrundmusik</h3>
            <p className="text-[11px] text-slate-400 truncate">
              Spotify & eigene MP3s · Läuft im Hintergrund weiter
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onSuggestSong && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSuggestSong();
              }}
              className="px-2 py-1 rounded-lg bg-purple-600/25 hover:bg-purple-600/45 border border-purple-500/40 text-purple-200 text-[10px] font-bold whitespace-nowrap transition-colors"
              title="Song an einen Freund vorschlagen"
            >
              Vorschlagen
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Musik-Panel schließen"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Source Tabs: MP3 vs Spotify */}
      <div className="px-4 pt-3">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-white/[0.05] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => musicPlayer.setSource('local')}
            className={`py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
              !isSpotifyTab
                ? 'bg-orange-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            MP3-Dateien ({musicState.localTracks.length})
          </button>
          <button
            type="button"
            onClick={() => musicPlayer.setSource('spotify')}
            className={`py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
              isSpotifyTab
                ? 'bg-[#1DB954] text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Spotify {musicState.spotifyConnected ? '• Aktiv' : ''}
          </button>
        </div>
      </div>

      {/* Active Now Playing + Spotify-Style Seek Bar */}
      <div className="px-4 pt-3 pb-2.5 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 mb-2">
          {musicState.coverUrl ? (
            <img
              src={musicState.coverUrl}
              alt=""
              className="w-11 h-11 rounded-lg object-cover border border-white/10 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
              <Disc3
                className={`w-5 h-5 ${musicState.isPlaying ? 'animate-spin' : ''}`}
                style={{ color: accentHex }}
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white truncate">
              {musicState.trackTitle || 'Kein Titel ausgewählt'}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {musicState.trackArtist ||
                (isSpotifyTab ? 'Spotify-Song wählen' : 'MP3 laden & starten')}
            </div>
          </div>
        </div>

        <SeekScrubber
          positionSec={musicState.positionSec}
          durationSec={musicState.durationSec}
          accentHex={accentHex}
          disabled={!musicState.trackTitle}
          onSeek={(sec) => void musicPlayer.seekTo(sec)}
        />

        {/* Transport Controls: Prev / -15s / Play-Pause / +15s / Next */}
        <div className="flex items-center justify-center gap-2 mt-1.5">
          <button
            type="button"
            onClick={() => void musicPlayer.previousTrack()}
            aria-label="Vorheriger Titel"
            className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-slate-200 transition-colors"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void musicPlayer.skipBy(-15)}
            aria-label="15 Sekunden zurückspulen"
            title="-15s zurück"
            className="flex items-center gap-0.5 px-2 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[11px] font-mono-num text-slate-200 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            15
          </button>
          <button
            type="button"
            onClick={() => void musicPlayer.togglePlay()}
            aria-label={musicState.isPlaying ? 'Pausieren' : 'Abspielen'}
            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-950 font-bold shadow-lg transition-transform active:scale-95"
            style={{ backgroundColor: accentHex }}
          >
            {musicState.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => void musicPlayer.skipBy(15)}
            aria-label="15 Sekunden vorspulen"
            title="+15s vorspulen"
            className="flex items-center gap-0.5 px-2 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[11px] font-mono-num text-slate-200 transition-colors"
          >
            15
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void musicPlayer.nextTrack()}
            aria-label="Nächster Titel"
            className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-slate-200 transition-colors"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Independent Music Volume */}
        <div className="flex items-center gap-2.5 mt-2.5">
          <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="range"
            aria-label="Musik-Lautstärke"
            min={0}
            max={1}
            step={0.01}
            value={musicState.volume}
            onChange={(e) => musicPlayer.setVolume(parseFloat(e.target.value))}
            className="slx-slider flex-1"
          />
          <span className="text-[11px] font-mono-num text-slate-400 w-9 text-right">
            {Math.round(musicState.volume * 100)}%
          </span>
        </div>
      </div>

      {/* Body Content (Scrollable Playlist / Spotify Browser) */}
      <div className="flex-1 overflow-y-auto dock-scroll px-4 py-3 space-y-3">
        {!isSpotifyTab ? (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac"
              multiple
              onChange={(e) => void handleUploadFiles(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-semibold transition-colors"
            >
              <Upload className="w-4 h-4" />
              {uploading ? 'Lade Musik…' : 'MP3 / Audio vom Gerät laden'}
            </button>
            {uploadError && <p className="text-xs text-rose-400">{uploadError}</p>}

            {musicState.localTracks.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-white/10 rounded-lg px-3">
                Lade eine oder mehrere MP3-Dateien hoch. Sie bleiben gespeichert und spielen beim Tunen & Fahren weiter.
              </div>
            ) : (
              <div className="space-y-1.5">
                {musicState.localTracks.map((track) => {
                  const active =
                    musicState.source === 'local' && musicState.currentTrackId === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 border transition-colors ${
                        active
                          ? 'bg-orange-500/15 border-orange-500/45'
                          : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.07]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void musicPlayer.playLocalTrack(track.id)}
                        className="flex-1 min-w-0 text-left flex items-center gap-2"
                      >
                        {active && musicState.isPlaying ? (
                          <Pause className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        ) : (
                          <Play className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-slate-100 truncate">
                            {track.title}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {track.artist} · {formatTimeMMSS(track.durationSec)}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void musicPlayer.removeLocalTrack(track.id)}
                        aria-label={`${track.title} entfernen`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : !musicState.spotifyConnected ? (
          <div className="space-y-3">
            <button
              type="button"
              disabled={connecting || (musicState.spotifyStatusLoaded && !musicState.spotifyConfigured)}
              onClick={() => void handleConnectSpotify()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#1DB954] hover:bg-[#1ed760] text-slate-950 text-xs font-bold transition-colors disabled:opacity-55"
            >
              {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ExternalLink className="w-4 h-4" />}
              {connecting ? 'Warte auf Spotify-Login…' : 'Mit Spotify verbinden'}
            </button>

            {activeError && (
              <div
                role="alert"
                className="flex items-start gap-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-500/35 rounded-lg p-2.5 leading-snug"
              >
                <span className="flex-1">{activeError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setOauthError(null);
                    musicPlayer.clearSpotifyError();
                  }}
                  aria-label="Fehler schließen"
                  className="text-rose-300 hover:text-white shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Truthful Server-Side Secret Detection Status */}
            <div className="rounded-lg bg-white/[0.04] border border-white/[0.08] p-3 text-[11px] text-slate-300 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">Spotify-Serverprüfung</span>
                <button
                  type="button"
                  onClick={() => void musicPlayer.refreshSpotifyStatus()}
                  className="inline-flex items-center gap-1 text-[10px] text-slate-300 hover:text-white"
                >
                  <RefreshCw className="w-3 h-3" />
                  Neu prüfen
                </button>
              </div>

              <div className="space-y-1 font-mono text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">SPOTIFY_CLIENT_ID</span>
                  {musicState.spotifyHasClientId ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> erkannt
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-400">
                      <XCircle className="w-3 h-3" /> fehlt
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">SPOTIFY_CLIENT_SECRET</span>
                  {musicState.spotifyHasClientSecret ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> erkannt
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-400">
                      <XCircle className="w-3 h-3" /> fehlt
                    </span>
                  )}
                </div>
              </div>

              <div className="pt-1 border-t border-white/[0.07] space-y-1.5">
                <div className="text-slate-300">
                  Exakte Redirect-URI im{' '}
                  <a
                    href="https://developer.spotify.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#1DB954] underline underline-offset-2"
                  >
                    Spotify Developer Dashboard
                  </a>
                  :
                </div>
                <div className="flex items-center gap-1.5 bg-[#0c0f16] border border-white/10 rounded-md px-2 py-1.5">
                  <span className="font-mono text-[10px] text-emerald-300 truncate flex-1">
                    {callbackUrl}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCallback}
                    aria-label="Callback-URL kopieren"
                    className="p-1 rounded text-slate-400 hover:text-white shrink-0"
                  >
                    {copiedCallback ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 leading-relaxed">
                  Hinweis: Im Development Mode muss deine Spotify-E-Mail im Dashboard unter
                  „User Management“ eingetragen sein. Direkte Browser-Wiedergabe erfordert Spotify Premium.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Connected Profile Header */}
            <div className="flex items-center justify-between gap-2 bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-white truncate">
                    {musicState.spotifyUser?.displayName || 'Spotify verbunden'}
                  </span>
                  {musicState.spotifyUser && (
                    <span
                      className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                        isPremium
                          ? 'bg-[#1DB954]/20 text-[#1DB954]'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {isPremium ? 'Premium' : 'Free'}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-[#1DB954] truncate">
                  {musicState.spotifyActiveDeviceName
                    ? `Gerät: ${musicState.spotifyActiveDeviceName}`
                    : musicState.spotifySdkReady
                      ? 'Web-Player bereit im Browser'
                      : 'Kein aktives Gerät erkannt'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void musicPlayer.disconnectSpotify()}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.06] hover:bg-rose-500/20 text-[11px] text-slate-300 hover:text-rose-200 shrink-0"
              >
                <LogOut className="w-3 h-3" />
                Trennen
              </button>
            </div>

            {/* Active Playback Device Selector */}
            <div className="flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                aria-label="Spotify-Wiedergabegerät wählen"
                value={musicState.spotifyActiveDeviceId || musicState.spotifyDeviceId || ''}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) void musicPlayer.transferSpotifyPlayback(id, false);
                }}
                className="flex-1 min-w-0 bg-[#0d1017] border border-white/12 rounded-lg px-2 py-1 text-[11px] text-slate-100 focus:outline-none focus:border-[#1DB954]"
              >
                {musicState.spotifyDevices.length === 0 ? (
                  <option value="">
                    {musicState.spotifySdkReady
                      ? 'SCOOTERLAB X Garage Player'
                      : 'Kein Gerät online (Spotify-App öffnen)'}
                  </option>
                ) : (
                  musicState.spotifyDevices.map((dev) => (
                    <option key={dev.id} value={dev.id}>
                      {dev.name} {dev.isActive ? '• aktiv' : ''}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={() => void musicPlayer.loadSpotifyDevices()}
                aria-label="Spotify-Geräte aktualisieren"
                title="Geräte aktualisieren"
                className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>

            {!isPremium && musicState.spotifyUser && (
              <p className="text-[10px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2 leading-snug">
                Spotify Free erkannt: Suche, Playlists und aktueller Titel funktionieren. Zum
                direkten Abspielen und Spulen verlangt die Spotify API ein Premium-Abo.
              </p>
            )}

            {musicState.spotifyError && (
              <div
                role="alert"
                className="flex items-start gap-2 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/35 rounded-lg p-2 leading-snug"
              >
                <span className="flex-1">{musicState.spotifyError}</span>
                <button
                  type="button"
                  onClick={() => musicPlayer.clearSpotifyError()}
                  aria-label="Hinweis schließen"
                  className="text-amber-300 hover:text-white shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Search Spotify */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void musicPlayer.searchSpotifyTracks(searchQuery);
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Song oder Artist suchen…"
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0d1017] border border-white/12 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#1DB954]"
                />
              </div>
              <button
                type="submit"
                disabled={musicState.spotifySearching || !searchQuery.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-[#1DB954] text-slate-950 text-xs font-semibold shrink-0 disabled:opacity-60"
              >
                {musicState.spotifySearching ? '…' : 'Suchen'}
              </button>
            </form>

            {/* Playlists */}
            {musicState.spotifyLoadingPlaylists ? (
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" />
                Lade Playlists…
              </div>
            ) : (
              musicState.spotifyPlaylists.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 dock-scroll">
                  {musicState.spotifyPlaylists.map((pl) => {
                    const selected = musicState.activePlaylistId === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => void musicPlayer.selectSpotifyPlaylist(pl.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                          selected
                            ? 'bg-[#1DB954]/20 border-[#1DB954]/60 text-[#1DB954]'
                            : 'bg-white/[0.04] border-white/[0.08] text-slate-300 hover:text-white'
                        }`}
                      >
                        <ListMusic className="w-3 h-3 shrink-0" />
                        {pl.name}
                      </button>
                    );
                  })}
                </div>
              )
            )}

            {/* Track List */}
            <div className="space-y-1">
              {musicState.spotifySearching ? (
                <div className="py-5 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#1DB954]" />
                  Suche Titel…
                </div>
              ) : musicState.spotifyTracks.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-400 border border-dashed border-white/10 rounded-lg px-3">
                  {musicState.spotifySearchExecuted
                    ? 'Keine Treffer bei Spotify gefunden.'
                    : 'Wähle eine Playlist oder suche nach einem Song.'}
                </div>
              ) : (
                musicState.spotifyTracks.map((track: SpotifyTrackItem) => {
                  const active =
                    musicState.source === 'spotify' && musicState.currentTrackId === track.uri;
                  return (
                    <button
                      key={track.uri}
                      type="button"
                      onClick={() => void musicPlayer.playSpotifyTrack(track)}
                      className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 border text-left transition-colors ${
                        active
                          ? 'bg-[#1DB954]/15 border-[#1DB954]/50'
                          : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.08]'
                      }`}
                    >
                      {track.albumArtUrl ? (
                        <img
                          src={track.albumArtUrl}
                          alt=""
                          className="w-8 h-8 rounded object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded bg-white/10 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {track.name}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {track.artists} · {formatTimeMMSS(track.durationSec)}
                        </div>
                      </div>
                      {active && musicState.isPlaying ? (
                        <Pause className="w-3.5 h-3.5 text-[#1DB954] shrink-0" />
                      ) : (
                        <Play className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
