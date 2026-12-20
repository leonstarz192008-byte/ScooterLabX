import {
  LocalTrackMeta,
  deleteLocalTrack,
  loadAllLocalTrackMeta,
  loadLocalTrack,
  saveLocalTrack,
} from '../storage/musicStore';
import {
  clampSeekSeconds,
  getNextTrackIndex,
  parseAudioFileName,
} from './musicPlayerLogic';

export type MusicSource = 'local' | 'spotify';

export interface SpotifyTrackItem {
  id: string;
  uri: string;
  name: string;
  artists: string;
  albumArtUrl: string | null;
  durationSec: number;
}

export interface SpotifyPlaylistItem {
  id: string;
  name: string;
  trackCount: number;
  imageUrl: string | null;
}

export interface SpotifyDeviceItem {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  isRestricted: boolean;
  volumePercent: number | null;
}

export interface SpotifyUserInfo {
  displayName: string;
  product: string;
  avatarUrl: string | null;
}

export interface MusicPlayerState {
  source: MusicSource;
  isPlaying: boolean;
  trackTitle: string | null;
  trackArtist: string | null;
  coverUrl: string | null;
  currentTrackId: string | null;
  positionSec: number;
  durationSec: number;
  volume: number;
  localTracks: LocalTrackMeta[];
  spotifyStatusLoaded: boolean;
  spotifyConfigured: boolean;
  spotifyHasClientId: boolean;
  spotifyHasClientSecret: boolean;
  spotifyRedirectUri: string | null;
  spotifyConnected: boolean;
  spotifyUser: SpotifyUserInfo | null;
  spotifyDeviceId: string | null;
  spotifyActiveDeviceId: string | null;
  spotifyActiveDeviceName: string | null;
  spotifyDevices: SpotifyDeviceItem[];
  spotifySdkReady: boolean;
  spotifyError: string | null;
  spotifySearching: boolean;
  spotifySearchExecuted: boolean;
  spotifyLoadingPlaylists: boolean;
  spotifyPlaylists: SpotifyPlaylistItem[];
  spotifyTracks: SpotifyTrackItem[];
  activePlaylistId: string | null;
}

interface SpotifyWebPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (payload: unknown) => void) => void;
  togglePlay: () => Promise<void>;
  previousTrack: () => Promise<void>;
  nextTrack: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  getCurrentState: () => Promise<{
    paused: boolean;
    position: number;
    duration: number;
    track_window?: {
      current_track?: {
        id: string;
        uri: string;
        name: string;
        artists: Array<{ name: string }>;
        album?: { images?: Array<{ url: string }> };
      };
    };
  } | null>;
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: {
      Player: new (opts: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyWebPlayerInstance;
    };
  }
}

const VOLUME_STORAGE_KEY = 'scooterlab_music_volume_v1';

function loadSavedVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (!raw) return 0.72;
    const val = Number(raw);
    if (Number.isFinite(val)) return Math.min(1, Math.max(0, val));
  } catch {
    // ignore storage errors
  }
  return 0.72;
}

interface SpotifyApiErrorPayload {
  error?: { message?: string; reason?: string } | string;
  reason?: string;
}

async function readSpotifyError(res: Response): Promise<{ message: string; reason?: string }> {
  const errData = (await res.json().catch(() => ({}))) as SpotifyApiErrorPayload;
  if (typeof errData.error === 'string' && errData.error.trim()) {
    return { message: errData.error, reason: errData.reason };
  }
  if (errData.error && typeof errData.error === 'object' && errData.error.message) {
    return {
      message: errData.error.message,
      reason: errData.error.reason || errData.reason,
    };
  }
  return {
    message: `Spotify Fehler (HTTP ${res.status}).`,
    reason: errData.reason,
  };
}

class BackgroundMusicController {
  private audioEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private spotifyPlayer: SpotifyWebPlayerInstance | null = null;
  private spotifyPollTimer: number | null = null;
  private spotifyTickTimer: number | null = null;
  private listeners = new Set<(state: MusicPlayerState) => void>();
  private initialized = false;
  private sdkRequested = false;

  private state: MusicPlayerState = {
    source: 'local',
    isPlaying: false,
    trackTitle: null,
    trackArtist: null,
    coverUrl: null,
    currentTrackId: null,
    positionSec: 0,
    durationSec: 0,
    volume: loadSavedVolume(),
    localTracks: [],
    spotifyStatusLoaded: false,
    spotifyConfigured: false,
    spotifyHasClientId: false,
    spotifyHasClientSecret: false,
    spotifyRedirectUri: null,
    spotifyConnected: false,
    spotifyUser: null,
    spotifyDeviceId: null,
    spotifyActiveDeviceId: null,
    spotifyActiveDeviceName: null,
    spotifyDevices: [],
    spotifySdkReady: false,
    spotifyError: null,
    spotifySearching: false,
    spotifySearchExecuted: false,
    spotifyLoadingPlaylists: false,
    spotifyPlaylists: [],
    spotifyTracks: [],
    activePlaylistId: null,
  };

  subscribe(listener: (state: MusicPlayerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    if (!this.initialized) {
      this.initialized = true;
      void this.bootstrap();
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): MusicPlayerState {
    return this.state;
  }

  clearSpotifyError() {
    if (!this.state.spotifyError) return;
    this.state = { ...this.state, spotifyError: null };
    this.emit();
  }

  private emit() {
    const snap = { ...this.state };
    for (const listener of this.listeners) {
      listener(snap);
    }
    this.syncMediaSession();
  }

  private isSdkActiveTarget(): boolean {
    if (!this.spotifyPlayer || !this.state.spotifySdkReady || !this.state.spotifyDeviceId) {
      return false;
    }
    return (
      !this.state.spotifyActiveDeviceId ||
      this.state.spotifyActiveDeviceId === this.state.spotifyDeviceId
    );
  }

  private getTargetSpotifyDeviceId(): string | undefined {
    if (this.state.spotifyActiveDeviceId) return this.state.spotifyActiveDeviceId;
    if (this.state.spotifySdkReady && this.state.spotifyDeviceId) return this.state.spotifyDeviceId;
    const firstActive = this.state.spotifyDevices.find((d) => d.isActive);
    if (firstActive) return firstActive.id;
    return this.state.spotifyDevices[0]?.id || undefined;
  }

  private handleUnauthorized(message?: string) {
    this.stopSpotifyPolling();
    if (this.spotifyPlayer) {
      this.spotifyPlayer.disconnect();
      this.spotifyPlayer = null;
    }
    this.sdkRequested = false;
    this.state = {
      ...this.state,
      spotifyConnected: false,
      spotifyUser: null,
      spotifyDeviceId: null,
      spotifyActiveDeviceId: null,
      spotifyActiveDeviceName: null,
      spotifyDevices: [],
      spotifySdkReady: false,
      spotifyError: message || 'Spotify-Sitzung abgelaufen. Bitte erneut verbinden.',
      isPlaying: this.state.source === 'spotify' ? false : this.state.isPlaying,
    };
    this.emit();
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audioEl) return this.audioEl;
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = this.state.volume;

    audio.addEventListener('timeupdate', () => {
      if (this.state.source !== 'local') return;
      const pos = audio.currentTime || 0;
      const dur = Number.isFinite(audio.duration) ? audio.duration : this.state.durationSec;
      this.state = { ...this.state, positionSec: pos, durationSec: dur };
      this.emit();
    });

    audio.addEventListener('loadedmetadata', () => {
      if (this.state.source !== 'local') return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : this.state.durationSec;
      this.state = { ...this.state, durationSec: dur };
      this.emit();
    });

    audio.addEventListener('play', () => {
      if (this.state.source !== 'local') return;
      this.state = { ...this.state, isPlaying: true };
      this.emit();
    });

    audio.addEventListener('pause', () => {
      if (this.state.source !== 'local') return;
      this.state = { ...this.state, isPlaying: false };
      this.emit();
    });

    audio.addEventListener('ended', () => {
      if (this.state.source !== 'local') return;
      void this.nextTrack();
    });

    this.audioEl = audio;
    return audio;
  }

  private syncMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const ms = navigator.mediaSession;
      if (this.state.trackTitle) {
        ms.metadata = new MediaMetadata({
          title: this.state.trackTitle,
          artist: this.state.trackArtist || 'SCOOTERLAB X',
          album: this.state.source === 'spotify' ? 'Spotify' : 'Eigene Playlist',
          artwork: this.state.coverUrl
            ? [{ src: this.state.coverUrl, sizes: '300x300', type: 'image/jpeg' }]
            : [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
        });
      }
      ms.playbackState = this.state.isPlaying ? 'playing' : 'paused';
      if (this.state.durationSec > 0 && typeof ms.setPositionState === 'function') {
        ms.setPositionState({
          duration: this.state.durationSec,
          playbackRate: 1,
          position: Math.min(this.state.durationSec, Math.max(0, this.state.positionSec)),
        });
      }
      ms.setActionHandler('play', () => void this.togglePlay());
      ms.setActionHandler('pause', () => void this.togglePlay());
      ms.setActionHandler('previoustrack', () => void this.previousTrack());
      ms.setActionHandler('nexttrack', () => void this.nextTrack());
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          void this.seekTo(details.seekTime);
        }
      });
    } catch {
      // MediaSession not supported in some headless contexts
    }
  }

  private async bootstrap() {
    try {
      const tracks = await loadAllLocalTrackMeta();
      this.state = { ...this.state, localTracks: tracks };
      this.emit();
    } catch {
      // Ignore IndexedDB unavailability
    }
    await this.refreshSpotifyStatus();
  }

  setSource(source: MusicSource) {
    if (this.state.source === source) return;
    if (source === 'spotify' && this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    if (source === 'local' && this.state.source === 'spotify' && this.state.isPlaying) {
      void this.pauseSpotify();
    }
    this.state = { ...this.state, source, isPlaying: false };
    this.emit();
    if (source === 'spotify' && this.state.spotifyConnected) {
      void Promise.all([this.refreshSpotifyPlaybackState(), this.loadSpotifyDevices()]);
    }
  }

  setVolume(vol: number) {
    const clamped = Math.min(1, Math.max(0, vol));
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
    if (this.audioEl) {
      this.audioEl.volume = clamped;
    }
    this.state = { ...this.state, volume: clamped };
    this.emit();

    if (this.state.source !== 'spotify' || !this.state.spotifyConnected) return;

    if (this.isSdkActiveTarget() && this.spotifyPlayer) {
      void this.spotifyPlayer.setVolume(clamped).catch(() => {});
    } else {
      const targetId = this.getTargetSpotifyDeviceId();
      void this.postSpotify('/api/spotify/player/volume', {
        volumePercent: Math.round(clamped * 100),
        deviceId: targetId,
      }).then((resp) => {
        if (!resp.ok && resp.reason !== 'NO_ACTIVE_DEVICE') {
          this.state = { ...this.state, spotifyError: resp.error || null };
          this.emit();
        }
      });
    }
  }

  async addLocalFiles(fileList: FileList | File[]): Promise<{ added: number; error?: string }> {
    const files = Array.from(fileList);
    let added = 0;
    let firstAddedId: string | null = null;
    for (const file of files) {
      try {
        const bytes = await file.arrayBuffer();
        const id = `mp3_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const parsed = parseAudioFileName(file.name);
        const durationSec = await this.probeAudioDuration(bytes, file.type || 'audio/mpeg');
        await saveLocalTrack({
          id,
          title: parsed.title,
          artist: parsed.artist,
          fileName: file.name,
          mimeType: file.type || 'audio/mpeg',
          bytes,
          durationSec,
          addedAt: Date.now() + added,
        });
        if (!firstAddedId) firstAddedId = id;
        added += 1;
      } catch {
        // skip unreadable file
      }
    }

    const updated = await loadAllLocalTrackMeta();
    this.state = { ...this.state, localTracks: updated, source: 'local' };
    this.emit();

    if (firstAddedId && (!this.state.currentTrackId || !this.state.isPlaying)) {
      await this.playLocalTrack(firstAddedId);
    }

    return added > 0
      ? { added }
      : { added: 0, error: 'Keine gültige MP3-/Audiodatei erkannt.' };
  }

  private probeAudioDuration(bytes: ArrayBuffer, mimeType: string): Promise<number> {
    return new Promise((resolve) => {
      try {
        const blob = new Blob([bytes], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const probe = new Audio();
        const finish = (dur: number) => {
          URL.revokeObjectURL(url);
          resolve(Number.isFinite(dur) ? dur : 0);
        };
        probe.addEventListener('loadedmetadata', () => finish(probe.duration), { once: true });
        probe.addEventListener('error', () => finish(0), { once: true });
        probe.src = url;
        window.setTimeout(() => finish(0), 2500);
      } catch {
        resolve(0);
      }
    });
  }

  async playLocalTrack(trackId: string): Promise<void> {
    const stored = await loadLocalTrack(trackId);
    if (!stored) return;
    if (this.state.source === 'spotify' && this.state.isPlaying) {
      await this.pauseSpotify();
    }
    const audio = this.ensureAudioElement();
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    const blob = new Blob([stored.bytes], { type: stored.mimeType || 'audio/mpeg' });
    this.activeObjectUrl = URL.createObjectURL(blob);
    audio.src = this.activeObjectUrl;
    audio.volume = this.state.volume;

    this.state = {
      ...this.state,
      source: 'local',
      currentTrackId: stored.id,
      trackTitle: stored.title,
      trackArtist: stored.artist,
      coverUrl: null,
      positionSec: 0,
      durationSec: stored.durationSec,
    };
    this.emit();

    try {
      await audio.play();
      this.state = { ...this.state, isPlaying: true };
      this.emit();
    } catch {
      this.state = { ...this.state, isPlaying: false };
      this.emit();
    }
  }

  async removeLocalTrack(trackId: string): Promise<void> {
    const wasCurrent = this.state.source === 'local' && this.state.currentTrackId === trackId;
    if (wasCurrent && this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
    }
    await deleteLocalTrack(trackId);
    const updated = await loadAllLocalTrackMeta();
    this.state = {
      ...this.state,
      localTracks: updated,
      ...(wasCurrent
        ? {
            currentTrackId: null,
            trackTitle: null,
            trackArtist: null,
            isPlaying: false,
            positionSec: 0,
            durationSec: 0,
          }
        : {}),
    };
    this.emit();
  }

  async togglePlay(): Promise<void> {
    if (this.state.source === 'local') {
      const audio = this.ensureAudioElement();
      if (!this.state.currentTrackId && this.state.localTracks.length > 0) {
        await this.playLocalTrack(this.state.localTracks[0].id);
        return;
      }
      if (!audio.src) return;
      if (audio.paused) {
        try {
          await audio.play();
        } catch {
          // ignore autoplay restriction
        }
      } else {
        audio.pause();
      }
      return;
    }

    if (!this.state.spotifyConnected) return;
    if (this.isSdkActiveTarget() && this.spotifyPlayer) {
      try {
        await this.spotifyPlayer.togglePlay();
        window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 350);
        return;
      } catch {
        // Fallback to Web API below
      }
    }

    if (this.state.isPlaying) {
      await this.pauseSpotify();
    } else {
      const targetId = this.getTargetSpotifyDeviceId();
      const resp = await this.postSpotify('/api/spotify/player/play', {
        deviceId: targetId,
      });
      if (!resp.ok) {
        this.state = { ...this.state, spotifyError: resp.error || 'Wiedergabe konnte nicht gestartet werden.' };
        this.emit();
      } else {
        this.state = { ...this.state, isPlaying: true, spotifyError: null };
        this.emit();
        window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 350);
      }
    }
  }

  async seekTo(targetSec: number): Promise<void> {
    const clamped = clampSeekSeconds(targetSec, this.state.durationSec);
    if (this.state.source === 'local') {
      const audio = this.ensureAudioElement();
      if (!audio.src) return;
      audio.currentTime = clamped;
      this.state = { ...this.state, positionSec: clamped };
      this.emit();
      return;
    }

    if (!this.state.spotifyConnected) return;
    const posMs = Math.round(clamped * 1000);
    this.state = { ...this.state, positionSec: clamped };
    this.emit();
    if (this.isSdkActiveTarget() && this.spotifyPlayer) {
      try {
        await this.spotifyPlayer.seek(posMs);
        return;
      } catch {
        // Fallback to Web API below
      }
    }
    const resp = await this.postSpotify('/api/spotify/player/seek', {
      positionMs: posMs,
      deviceId: this.getTargetSpotifyDeviceId(),
    });
    if (!resp.ok) {
      this.state = { ...this.state, spotifyError: resp.error || 'Position konnte nicht geändert werden.' };
      this.emit();
    }
  }

  async skipBy(deltaSec: number): Promise<void> {
    await this.seekTo(this.state.positionSec + deltaSec);
  }

  async nextTrack(): Promise<void> {
    if (this.state.source === 'local') {
      const tracks = this.state.localTracks;
      if (tracks.length === 0) return;
      const idx = tracks.findIndex((t) => t.id === this.state.currentTrackId);
      const nextIdx = getNextTrackIndex(idx, tracks.length, 1);
      if (nextIdx >= 0) await this.playLocalTrack(tracks[nextIdx].id);
      return;
    }
    if (!this.state.spotifyConnected) return;
    if (this.isSdkActiveTarget() && this.spotifyPlayer) {
      try {
        await this.spotifyPlayer.nextTrack();
        window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 350);
        return;
      } catch {
        // Fallback to Web API
      }
    }
    const resp = await this.postSpotify('/api/spotify/player/next', {
      deviceId: this.getTargetSpotifyDeviceId(),
    });
    if (!resp.ok) {
      this.state = { ...this.state, spotifyError: resp.error || 'Konnte nicht zum nächsten Titel springen.' };
      this.emit();
    } else {
      this.state = { ...this.state, spotifyError: null };
      this.emit();
      window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 400);
    }
  }

  async previousTrack(): Promise<void> {
    if (this.state.source === 'local') {
      if (this.state.positionSec > 3) {
        await this.seekTo(0);
        return;
      }
      const tracks = this.state.localTracks;
      if (tracks.length === 0) return;
      const idx = tracks.findIndex((t) => t.id === this.state.currentTrackId);
      const prevIdx = getNextTrackIndex(idx, tracks.length, -1);
      if (prevIdx >= 0) await this.playLocalTrack(tracks[prevIdx].id);
      return;
    }
    if (!this.state.spotifyConnected) return;
    if (this.state.positionSec > 3) {
      await this.seekTo(0);
      return;
    }
    if (this.isSdkActiveTarget() && this.spotifyPlayer) {
      try {
        await this.spotifyPlayer.previousTrack();
        window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 350);
        return;
      } catch {
        // Fallback to Web API
      }
    }
    const resp = await this.postSpotify('/api/spotify/player/previous', {
      deviceId: this.getTargetSpotifyDeviceId(),
    });
    if (!resp.ok) {
      this.state = { ...this.state, spotifyError: resp.error || 'Konnte nicht zum vorherigen Titel springen.' };
      this.emit();
    } else {
      this.state = { ...this.state, spotifyError: null };
      this.emit();
      window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 400);
    }
  }

  // ==================== SPOTIFY INTEGRATION ====================

  async refreshSpotifyStatus(): Promise<boolean> {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      if (!res.ok) {
        this.state = {
          ...this.state,
          spotifyStatusLoaded: true,
          spotifyError: `Spotify-Status konnte nicht geprüft werden (HTTP ${res.status}).`,
        };
        this.emit();
        return false;
      }
      const data = (await res.json()) as {
        connected?: boolean;
        configured?: boolean;
        hasClientId?: boolean;
        hasClientSecret?: boolean;
        redirectUri?: string;
        authError?: string;
      };
      const connected = Boolean(data.connected);
      const configured = Boolean(data.configured);
      this.state = {
        ...this.state,
        spotifyStatusLoaded: true,
        spotifyConfigured: configured,
        spotifyHasClientId: Boolean(data.hasClientId ?? configured),
        spotifyHasClientSecret: Boolean(data.hasClientSecret ?? configured),
        spotifyRedirectUri: data.redirectUri || null,
        spotifyConnected: connected,
        ...(data.authError && !connected ? { spotifyError: data.authError } : {}),
      };
      this.emit();

      if (connected) {
        await Promise.all([
          this.loadSpotifyProfile(),
          this.loadSpotifyDevices(),
          this.loadSpotifyPlaylists(),
          this.refreshSpotifyPlaybackState(),
        ]);
        this.initSpotifyWebPlaybackSdk();
        this.startSpotifyPolling();
      } else {
        this.stopSpotifyPolling();
      }
      return connected;
    } catch {
      this.state = {
        ...this.state,
        spotifyStatusLoaded: true,
        spotifyError: 'Server für Spotify-Status nicht erreichbar.',
      };
      this.emit();
      return false;
    }
  }

  private async loadSpotifyProfile() {
    try {
      const res = await fetch('/api/spotify/me', { credentials: 'include' });
      if (res.status === 401) {
        const err = await readSpotifyError(res);
        this.handleUnauthorized(err.message);
        return;
      }
      if (!res.ok) {
        const err = await readSpotifyError(res);
        this.state = { ...this.state, spotifyError: err.message };
        this.emit();
        return;
      }
      const me = (await res.json()) as {
        display_name?: string;
        product?: string;
        images?: Array<{ url: string }>;
      };
      this.state = {
        ...this.state,
        spotifyUser: {
          displayName: me.display_name || 'Spotify Konto',
          product: me.product || 'free',
          avatarUrl: me.images?.[0]?.url || null,
        },
      };
      this.emit();
    } catch {
      this.state = {
        ...this.state,
        spotifyError: 'Spotify-Profil konnte nicht geladen werden (Netzwerkfehler).',
      };
      this.emit();
    }
  }

  async loadSpotifyDevices() {
    if (!this.state.spotifyConnected) return;
    try {
      const res = await fetch('/api/spotify/devices', { credentials: 'include' });
      if (res.status === 401) {
        const err = await readSpotifyError(res);
        this.handleUnauthorized(err.message);
        return;
      }
      if (!res.ok) {
        const err = await readSpotifyError(res);
        this.state = { ...this.state, spotifyError: err.message };
        this.emit();
        return;
      }
      const data = (await res.json()) as {
        devices?: Array<{
          id?: string;
          name?: string;
          type?: string;
          is_active?: boolean;
          is_restricted?: boolean;
          volume_percent?: number | null;
        }>;
      };
      const devices: SpotifyDeviceItem[] = (data.devices || [])
        .filter((d): d is typeof d & { id: string } => Boolean(d.id))
        .map((d) => ({
          id: d.id,
          name: d.name || 'Spotify-Gerät',
          type: d.type || 'Unknown',
          isActive: Boolean(d.is_active),
          isRestricted: Boolean(d.is_restricted),
          volumePercent: typeof d.volume_percent === 'number' ? d.volume_percent : null,
        }));
      const active = devices.find((d) => d.isActive);
      this.state = {
        ...this.state,
        spotifyDevices: devices,
        ...(active
          ? {
              spotifyActiveDeviceId: active.id,
              spotifyActiveDeviceName: active.name,
            }
          : !this.state.spotifyActiveDeviceId && this.state.spotifyDeviceId
            ? {
                spotifyActiveDeviceId: this.state.spotifyDeviceId,
                spotifyActiveDeviceName: 'SCOOTERLAB X Garage Player',
              }
            : {}),
      };
      this.emit();
    } catch {
      // keep existing device list on transient fetch hiccup
    }
  }

  async transferSpotifyPlayback(deviceId: string, startPlaying = false): Promise<boolean> {
    if (!deviceId) return false;
    const resp = await this.postSpotify('/api/spotify/player/transfer', {
      deviceId,
      play: startPlaying,
    });
    if (!resp.ok) {
      this.state = {
        ...this.state,
        spotifyError: resp.error || 'Gerätewechsel zu Spotify fehlgeschlagen.',
      };
      this.emit();
      return false;
    }
    const dev = this.state.spotifyDevices.find((d) => d.id === deviceId);
    this.state = {
      ...this.state,
      spotifyActiveDeviceId: deviceId,
      spotifyActiveDeviceName:
        dev?.name ||
        (deviceId === this.state.spotifyDeviceId ? 'SCOOTERLAB X Garage Player' : 'Spotify-Gerät'),
      spotifyError: null,
    };
    this.emit();
    window.setTimeout(() => void this.loadSpotifyDevices(), 400);
    return true;
  }

  async loadSpotifyPlaylists() {
    this.state = { ...this.state, spotifyLoadingPlaylists: true };
    this.emit();
    try {
      const res = await fetch('/api/spotify/playlists', { credentials: 'include' });
      if (res.status === 401) {
        const err = await readSpotifyError(res);
        this.state = { ...this.state, spotifyLoadingPlaylists: false };
        this.handleUnauthorized(err.message);
        return;
      }
      if (!res.ok) {
        const err = await readSpotifyError(res);
        this.state = {
          ...this.state,
          spotifyLoadingPlaylists: false,
          spotifyError: err.message,
        };
        this.emit();
        return;
      }
      const data = (await res.json()) as {
        items?: Array<{
          id: string;
          name: string;
          tracks?: { total?: number };
          images?: Array<{ url: string }>;
        }>;
      };
      const playlists: SpotifyPlaylistItem[] = (data.items || []).map((pl) => ({
        id: pl.id,
        name: pl.name,
        trackCount: pl.tracks?.total ?? 0,
        imageUrl: pl.images?.[0]?.url || null,
      }));
      this.state = {
        ...this.state,
        spotifyLoadingPlaylists: false,
        spotifyPlaylists: playlists,
      };
      this.emit();
      if (playlists.length > 0 && this.state.spotifyTracks.length === 0) {
        await this.selectSpotifyPlaylist(playlists[0].id);
      }
    } catch {
      this.state = {
        ...this.state,
        spotifyLoadingPlaylists: false,
        spotifyError: 'Playlists konnten nicht geladen werden (Netzwerkfehler).',
      };
      this.emit();
    }
  }

  async selectSpotifyPlaylist(playlistId: string) {
    this.state = {
      ...this.state,
      activePlaylistId: playlistId,
      spotifyError: null,
      spotifySearchExecuted: false,
      spotifySearching: true,
    };
    this.emit();
    try {
      const res = await fetch(`/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks`, {
        credentials: 'include',
      });
      if (res.status === 401) {
        const err = await readSpotifyError(res);
        this.state = { ...this.state, spotifySearching: false };
        this.handleUnauthorized(err.message);
        return;
      }
      if (!res.ok) {
        const err = await readSpotifyError(res);
        this.state = { ...this.state, spotifySearching: false, spotifyError: err.message };
        this.emit();
        return;
      }
      const data = (await res.json()) as {
        items?: Array<{
          track?: {
            id?: string;
            uri?: string;
            name?: string;
            duration_ms?: number;
            artists?: Array<{ name: string }>;
            album?: { images?: Array<{ url: string }> };
          };
        }>;
      };
      const tracks: SpotifyTrackItem[] = [];
      for (const item of data.items || []) {
        const t = item.track;
        if (!t?.uri || !t.name) continue;
        tracks.push({
          id: t.id || t.uri,
          uri: t.uri,
          name: t.name,
          artists: (t.artists || []).map((a) => a.name).join(', '),
          albumArtUrl: t.album?.images?.[0]?.url || null,
          durationSec: (t.duration_ms || 0) / 1000,
        });
      }
      this.state = { ...this.state, spotifySearching: false, spotifyTracks: tracks };
      this.emit();
    } catch {
      this.state = {
        ...this.state,
        spotifySearching: false,
        spotifyError: 'Playlist-Titel konnten nicht geladen werden (Netzwerkfehler).',
      };
      this.emit();
    }
  }

  async searchSpotifyTracks(query: string) {
    const trimmed = query.trim();
    if (!trimmed) return;
    this.state = {
      ...this.state,
      activePlaylistId: null,
      spotifyError: null,
      spotifySearching: true,
      spotifySearchExecuted: true,
    };
    this.emit();
    try {
      const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(trimmed)}`, {
        credentials: 'include',
      });
      if (res.status === 401) {
        const err = await readSpotifyError(res);
        this.state = { ...this.state, spotifySearching: false };
        this.handleUnauthorized(err.message);
        return;
      }
      if (!res.ok) {
        const err = await readSpotifyError(res);
        this.state = { ...this.state, spotifySearching: false, spotifyError: err.message };
        this.emit();
        return;
      }
      const data = (await res.json()) as {
        tracks?: {
          items?: Array<{
            id: string;
            uri: string;
            name: string;
            duration_ms?: number;
            artists?: Array<{ name: string }>;
            album?: { images?: Array<{ url: string }> };
          }>;
        };
      };
      const tracks: SpotifyTrackItem[] = (data.tracks?.items || []).map((t) => ({
        id: t.id,
        uri: t.uri,
        name: t.name,
        artists: (t.artists || []).map((a) => a.name).join(', '),
        albumArtUrl: t.album?.images?.[0]?.url || null,
        durationSec: (t.duration_ms || 0) / 1000,
      }));
      this.state = { ...this.state, spotifySearching: false, spotifyTracks: tracks };
      this.emit();
    } catch {
      this.state = {
        ...this.state,
        spotifySearching: false,
        spotifyError: 'Spotify-Suche fehlgeschlagen (Netzwerkfehler).',
      };
      this.emit();
    }
  }

  async playSpotifyTrack(track: SpotifyTrackItem) {
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    this.state = {
      ...this.state,
      source: 'spotify',
      currentTrackId: track.uri,
      trackTitle: track.name,
      trackArtist: track.artists,
      coverUrl: track.albumArtUrl,
      durationSec: track.durationSec,
      positionSec: 0,
      spotifyError: null,
    };
    this.emit();

    const targetId = this.getTargetSpotifyDeviceId();
    let resp = await this.postSpotify('/api/spotify/player/play', {
      uris: [track.uri],
      deviceId: targetId,
    });

    // If Spotify reports no active device, attempt one automatic transfer + retry
    if (!resp.ok && resp.reason === 'NO_ACTIVE_DEVICE' && targetId) {
      const transferred = await this.transferSpotifyPlayback(targetId, false);
      if (transferred) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        resp = await this.postSpotify('/api/spotify/player/play', {
          uris: [track.uri],
          deviceId: targetId,
        });
      }
    }

    if (!resp.ok) {
      this.state = {
        ...this.state,
        isPlaying: false,
        spotifyError:
          resp.error ||
          'Kein aktives Spotify-Gerät gefunden. Wähle oben ein Gerät aus oder öffne kurz die Spotify-App.',
      };
      this.emit();
    } else {
      this.state = { ...this.state, isPlaying: true, spotifyError: null };
      this.emit();
      window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 400);
      window.setTimeout(() => void this.loadSpotifyDevices(), 600);
    }
  }

  /**
   * Non-intrusive Spotify search for suggesting a song to a friend.
   * Never mutates the active player's queue, track, or playback state.
   */
  async searchSpotifyForSuggestion(
    query: string
  ): Promise<{ tracks: SpotifyTrackItem[]; error?: string }> {
    const trimmed = query.trim();
    if (!trimmed) return { tracks: [] };
    try {
      const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(trimmed)}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await readSpotifyError(res);
        return { tracks: [], error: err.message };
      }
      const data = (await res.json()) as {
        tracks?: {
          items?: Array<{
            id: string;
            uri: string;
            name: string;
            duration_ms?: number;
            artists?: Array<{ name: string }>;
            album?: { images?: Array<{ url: string }> };
          }>;
        };
      };
      const tracks: SpotifyTrackItem[] = (data.tracks?.items || []).map((t) => ({
        id: t.id,
        uri: t.uri,
        name: t.name,
        artists: (t.artists || []).map((a) => a.name).join(', '),
        albumArtUrl: t.album?.images?.[0]?.url || null,
        durationSec: (t.duration_ms || 0) / 1000,
      }));
      return { tracks };
    } catch {
      return { tracks: [], error: 'Spotify-Suche fehlgeschlagen (Netzwerkfehler).' };
    }
  }

  /**
   * Only called when a user EXPLICITLY clicks "Abspielen" on a song suggestion.
   * Supports connected Spotify playback (with openUrl fallback) and matching local MP3 files.
   */
  async playSuggestedTrack(suggestion: {
    source: 'spotify' | 'local';
    trackId: string;
    trackUri: string;
    trackTitle: string;
    trackArtist: string;
    coverUrl: string;
  }): Promise<{ ok: boolean; error?: string; openUrl?: string }> {
    if (suggestion.source === 'local') {
      const needle = suggestion.trackTitle.trim().toLowerCase();
      const match = this.state.localTracks.find(
        (t) => t.id === suggestion.trackId || t.title.trim().toLowerCase() === needle
      );
      if (!match) {
        return {
          ok: false,
          error: 'Diese MP3-Datei liegt lokal nicht auf deinem Gerät vor.',
        };
      }
      await this.playLocalTrack(match.id);
      return { ok: true };
    }

    const spotifyId =
      suggestion.trackId ||
      (suggestion.trackUri.startsWith('spotify:track:')
        ? suggestion.trackUri.slice('spotify:track:'.length)
        : '');
    const openUrl = spotifyId
      ? `https://open.spotify.com/track/${encodeURIComponent(spotifyId)}`
      : `https://open.spotify.com/search/${encodeURIComponent(`${suggestion.trackTitle} ${suggestion.trackArtist}`.trim())}`;

    if (!this.state.spotifyConnected || !suggestion.trackUri) {
      return {
        ok: false,
        error: 'Spotify ist nicht verbunden – öffne den Song direkt in Spotify.',
        openUrl,
      };
    }

    await this.playSpotifyTrack({
      id: spotifyId || suggestion.trackUri,
      uri: suggestion.trackUri,
      name: suggestion.trackTitle,
      artists: suggestion.trackArtist,
      albumArtUrl: suggestion.coverUrl || null,
      durationSec: 0,
    });
    return { ok: !this.state.spotifyError, error: this.state.spotifyError || undefined, openUrl };
  }

  async disconnectSpotify() {
    this.stopSpotifyPolling();
    if (this.spotifyPlayer) {
      this.spotifyPlayer.disconnect();
      this.spotifyPlayer = null;
    }
    this.sdkRequested = false;
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    this.state = {
      ...this.state,
      spotifyConnected: false,
      spotifyUser: null,
      spotifyDeviceId: null,
      spotifyActiveDeviceId: null,
      spotifyActiveDeviceName: null,
      spotifyDevices: [],
      spotifySdkReady: false,
      spotifyPlaylists: [],
      spotifyTracks: [],
      spotifySearchExecuted: false,
      activePlaylistId: null,
      spotifyError: null,
      ...(this.state.source === 'spotify'
        ? {
            source: 'local',
            isPlaying: false,
            trackTitle: null,
            trackArtist: null,
            coverUrl: null,
            currentTrackId: null,
            positionSec: 0,
            durationSec: 0,
          }
        : {}),
    };
    this.emit();
  }

  private async pauseSpotify() {
    const resp = await this.postSpotify('/api/spotify/player/pause', {
      deviceId: this.getTargetSpotifyDeviceId(),
    });
    if (!resp.ok && resp.reason !== 'NO_ACTIVE_DEVICE') {
      this.state = { ...this.state, spotifyError: resp.error || null };
    }
    this.state = { ...this.state, isPlaying: false };
    this.emit();
  }

  private async postSpotify(
    url: string,
    body: Record<string, unknown>
  ): Promise<{ ok: boolean; error?: string; reason?: string; status?: number }> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) return { ok: true, status: res.status };
      const err = await readSpotifyError(res);
      if (res.status === 401) {
        this.handleUnauthorized(err.message);
      }
      return { ok: false, error: err.message, reason: err.reason, status: res.status };
    } catch {
      return { ok: false, error: 'Netzwerkfehler bei der Spotify-Anfrage.' };
    }
  }

  async refreshSpotifyPlaybackState() {
    if (!this.state.spotifyConnected) return;
    try {
      const res = await fetch('/api/spotify/player/state', { credentials: 'include' });
      if (res.status === 401) {
        const err = await readSpotifyError(res);
        this.handleUnauthorized(err.message);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        active?: boolean;
        is_playing?: boolean;
        progress_ms?: number;
        device?: {
          id?: string;
          name?: string;
        };
        item?: {
          id?: string;
          uri?: string;
          name?: string;
          duration_ms?: number;
          artists?: Array<{ name: string }>;
          album?: { images?: Array<{ url: string }> };
        } | null;
      };
      if (data.device?.id) {
        this.state = {
          ...this.state,
          spotifyActiveDeviceId: data.device.id,
          spotifyActiveDeviceName: data.device.name || this.state.spotifyActiveDeviceName,
        };
      }
      if (!data.item) {
        if (this.state.source === 'spotify' && data.active === false && this.state.isPlaying) {
          this.state = { ...this.state, isPlaying: false };
          this.emit();
        }
        return;
      }
      if (this.state.source !== 'spotify') {
        this.emit();
        return;
      }
      this.state = {
        ...this.state,
        isPlaying: Boolean(data.is_playing),
        currentTrackId: data.item.uri || data.item.id || null,
        trackTitle: data.item.name || null,
        trackArtist: (data.item.artists || []).map((a) => a.name).join(', '),
        coverUrl: data.item.album?.images?.[0]?.url || null,
        positionSec: (data.progress_ms || 0) / 1000,
        durationSec: (data.item.duration_ms || 0) / 1000,
      };
      this.emit();
    } catch {
      // ignore transient polling hiccups
    }
  }

  private initSpotifyWebPlaybackSdk() {
    if (this.sdkRequested || typeof window === 'undefined') return;
    // Skip browser Web Playback SDK only if we definitely know user is Free
    if (this.state.spotifyUser && this.state.spotifyUser.product !== 'premium') return;
    this.sdkRequested = true;

    const createPlayer = () => {
      if (!window.Spotify || this.spotifyPlayer) return;
      const player = new window.Spotify.Player({
        name: 'SCOOTERLAB X Garage Player',
        volume: this.state.volume,
        getOAuthToken: (cb) => {
          void fetch('/api/spotify/token', { credentials: 'include' })
            .then(async (r) => {
              if (r.status === 401) {
                const err = await readSpotifyError(r);
                this.handleUnauthorized(err.message);
                return null;
              }
              return r.ok ? r.json() : null;
            })
            .then((d: { accessToken?: string } | null) => {
              if (d?.accessToken) cb(d.accessToken);
            })
            .catch(() => {});
        },
      });

      player.addListener('ready', (payload) => {
        const deviceId = (payload as { device_id?: string })?.device_id || null;
        this.state = {
          ...this.state,
          spotifyDeviceId: deviceId,
          spotifySdkReady: Boolean(deviceId),
          ...(!this.state.spotifyActiveDeviceId && deviceId
            ? {
                spotifyActiveDeviceId: deviceId,
                spotifyActiveDeviceName: 'SCOOTERLAB X Garage Player',
              }
            : {}),
        };
        this.emit();
        void this.loadSpotifyDevices();
      });

      player.addListener('not_ready', () => {
        this.state = { ...this.state, spotifyDeviceId: null, spotifySdkReady: false };
        this.emit();
      });

      player.addListener('player_state_changed', (raw) => {
        const st = raw as Awaited<ReturnType<SpotifyWebPlayerInstance['getCurrentState']>>;
        if (!st || this.state.source !== 'spotify') return;
        const ct = st.track_window?.current_track;
        this.state = {
          ...this.state,
          isPlaying: !st.paused,
          positionSec: (st.position || 0) / 1000,
          durationSec: (st.duration || 0) / 1000,
          ...(ct
            ? {
                currentTrackId: ct.uri || ct.id,
                trackTitle: ct.name,
                trackArtist: (ct.artists || []).map((a) => a.name).join(', '),
                coverUrl: ct.album?.images?.[0]?.url || null,
              }
            : {}),
        };
        this.emit();
      });

      player.addListener('initialization_error', (payload) => {
        const msg = (payload as { message?: string })?.message;
        this.state = {
          ...this.state,
          spotifySdkReady: false,
          spotifyError: msg
            ? `Browser-Player nicht verfügbar (${msg}). Nutze stattdessen die Spotify-App per Geräteauswahl.`
            : 'Browser-Player wird von diesem Browser nicht unterstützt. Nutze Spotify Connect.',
        };
        this.emit();
      });

      player.addListener('authentication_error', (payload) => {
        const msg = (payload as { message?: string })?.message;
        this.handleUnauthorized(
          msg ? `Spotify-Authentifizierung fehlgeschlagen: ${msg}` : undefined
        );
      });

      player.addListener('account_error', () => {
        this.state = {
          ...this.state,
          spotifySdkReady: false,
          spotifyError:
            'Direkte Browser-Wiedergabe erfordert Spotify Premium. Du kannst weiterhin suchen und verbundene Geräte nutzen.',
        };
        this.emit();
      });

      player.addListener('playback_error', (payload) => {
        const msg = (payload as { message?: string })?.message;
        this.state = {
          ...this.state,
          spotifyError: msg
            ? `Spotify Wiedergabefehler: ${msg}`
            : 'Spotify Wiedergabefehler aufgetreten.',
        };
        this.emit();
      });

      this.spotifyPlayer = player;
      void player.connect();
    };

    if (window.Spotify) {
      createPlayer();
      return;
    }

    window.onSpotifyWebPlaybackSDKReady = createPlayer;
    if (!document.getElementById('spotify-sdk-script')) {
      const script = document.createElement('script');
      script.id = 'spotify-sdk-script';
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      document.body.appendChild(script);
    }
  }

  private startSpotifyPolling() {
    this.stopSpotifyPolling();
    this.spotifyTickTimer = window.setInterval(() => {
      if (this.state.source === 'spotify' && this.state.isPlaying && this.state.durationSec > 0) {
        const nextPos = Math.min(this.state.durationSec, this.state.positionSec + 0.5);
        this.state = { ...this.state, positionSec: nextPos };
        this.emit();
      }
    }, 500);
    this.spotifyPollTimer = window.setInterval(() => {
      if (this.state.source === 'spotify' && this.state.spotifyConnected) {
        void this.refreshSpotifyPlaybackState();
      }
    }, 3500);
  }

  private stopSpotifyPolling() {
    if (this.spotifyTickTimer !== null) {
      window.clearInterval(this.spotifyTickTimer);
      this.spotifyTickTimer = null;
    }
    if (this.spotifyPollTimer !== null) {
      window.clearInterval(this.spotifyPollTimer);
      this.spotifyPollTimer = null;
    }
  }
}

export const musicPlayer = new BackgroundMusicController();
