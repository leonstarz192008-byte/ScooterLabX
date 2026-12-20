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
  spotifyConfigured: boolean;
  spotifyConnected: boolean;
  spotifyUser: SpotifyUserInfo | null;
  spotifyDeviceId: string | null;
  spotifySdkReady: boolean;
  spotifyError: string | null;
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
    spotifyConfigured: false,
    spotifyConnected: false,
    spotifyUser: null,
    spotifyDeviceId: null,
    spotifySdkReady: false,
    spotifyError: null,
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

  private emit() {
    const snap = { ...this.state };
    for (const listener of this.listeners) {
      listener(snap);
    }
    this.syncMediaSession();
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
      void this.refreshSpotifyPlaybackState();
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
    if (this.spotifyPlayer) {
      void this.spotifyPlayer.setVolume(clamped).catch(() => {});
    } else if (this.state.source === 'spotify' && this.state.spotifyConnected) {
      void fetch('/api/spotify/player/volume', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          volumePercent: Math.round(clamped * 100),
          deviceId: this.state.spotifyDeviceId || undefined,
        }),
      }).catch(() => {});
    }
    this.state = { ...this.state, volume: clamped };
    this.emit();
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
    if (this.spotifyPlayer) {
      await this.spotifyPlayer.togglePlay().catch(() => {});
      return;
    }
    if (this.state.isPlaying) {
      await this.pauseSpotify();
    } else {
      await this.postSpotify('/api/spotify/player/play', {
        deviceId: this.state.spotifyDeviceId || undefined,
      });
      this.state = { ...this.state, isPlaying: true };
      this.emit();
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
    if (this.spotifyPlayer) {
      await this.spotifyPlayer.seek(posMs).catch(() => {});
    } else {
      await this.postSpotify('/api/spotify/player/seek', {
        positionMs: posMs,
        deviceId: this.state.spotifyDeviceId || undefined,
      });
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
    if (this.spotifyPlayer) {
      await this.spotifyPlayer.nextTrack().catch(() => {});
    } else {
      await this.postSpotify('/api/spotify/player/next', {
        deviceId: this.state.spotifyDeviceId || undefined,
      });
      window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 350);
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
    if (this.spotifyPlayer) {
      await this.spotifyPlayer.previousTrack().catch(() => {});
    } else {
      await this.postSpotify('/api/spotify/player/previous', {
        deviceId: this.state.spotifyDeviceId || undefined,
      });
      window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 350);
    }
  }

  // ==================== SPOTIFY INTEGRATION ====================

  async refreshSpotifyStatus(): Promise<boolean> {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      if (!res.ok) return false;
      const data = (await res.json()) as {
        connected?: boolean;
        configured?: boolean;
      };
      const connected = Boolean(data.connected);
      const configured = Boolean(data.configured);
      this.state = {
        ...this.state,
        spotifyConfigured: configured,
        spotifyConnected: connected,
      };
      this.emit();

      if (connected) {
        await Promise.all([
          this.loadSpotifyProfile(),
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
      return false;
    }
  }

  private async loadSpotifyProfile() {
    try {
      const res = await fetch('/api/spotify/me', { credentials: 'include' });
      if (!res.ok) return;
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
      // ignore
    }
  }

  async loadSpotifyPlaylists() {
    try {
      const res = await fetch('/api/spotify/playlists', { credentials: 'include' });
      if (!res.ok) return;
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
      this.state = { ...this.state, spotifyPlaylists: playlists };
      this.emit();
      if (playlists.length > 0 && this.state.spotifyTracks.length === 0) {
        await this.selectSpotifyPlaylist(playlists[0].id);
      }
    } catch {
      // ignore
    }
  }

  async selectSpotifyPlaylist(playlistId: string) {
    this.state = { ...this.state, activePlaylistId: playlistId, spotifyError: null };
    this.emit();
    try {
      const res = await fetch(`/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks`, {
        credentials: 'include',
      });
      if (!res.ok) return;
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
      this.state = { ...this.state, spotifyTracks: tracks };
      this.emit();
    } catch {
      // ignore
    }
  }

  async searchSpotifyTracks(query: string) {
    if (!query.trim()) return;
    this.state = { ...this.state, activePlaylistId: null, spotifyError: null };
    this.emit();
    try {
      const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(query.trim())}`, {
        credentials: 'include',
      });
      if (!res.ok) return;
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
      this.state = { ...this.state, spotifyTracks: tracks };
      this.emit();
    } catch {
      // ignore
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

    const resp = await this.postSpotify('/api/spotify/player/play', {
      uris: [track.uri],
      deviceId: this.state.spotifyDeviceId || undefined,
    });
    if (!resp.ok) {
      this.state = {
        ...this.state,
        spotifyError:
          resp.error ||
          'Kein aktives Spotify-Gerät gefunden. Bitte Spotify Premium aktivieren oder Spotify-App öffnen.',
      };
      this.emit();
    } else {
      this.state = { ...this.state, isPlaying: true };
      this.emit();
      window.setTimeout(() => void this.refreshSpotifyPlaybackState(), 400);
    }
  }

  async disconnectSpotify() {
    this.stopSpotifyPolling();
    if (this.spotifyPlayer) {
      this.spotifyPlayer.disconnect();
      this.spotifyPlayer = null;
    }
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    this.state = {
      ...this.state,
      spotifyConnected: false,
      spotifyUser: null,
      spotifyDeviceId: null,
      spotifySdkReady: false,
      spotifyPlaylists: [],
      spotifyTracks: [],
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
    await this.postSpotify('/api/spotify/player/pause', {
      deviceId: this.state.spotifyDeviceId || undefined,
    });
    this.state = { ...this.state, isPlaying: false };
    this.emit();
  }

  private async postSpotify(url: string, body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) return { ok: true };
      const errData = (await res.json().catch(() => ({}))) as { error?: { message?: string } | string };
      const msg =
        typeof errData.error === 'string'
          ? errData.error
          : errData.error?.message || `Spotify Fehler (${res.status})`;
      return { ok: false, error: msg };
    } catch {
      return { ok: false, error: 'Netzwerkfehler bei Spotify-Anfrage.' };
    }
  }

  private async refreshSpotifyPlaybackState() {
    if (!this.state.spotifyConnected) return;
    try {
      const res = await fetch('/api/spotify/player/state', { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        is_playing?: boolean;
        progress_ms?: number;
        item?: {
          id?: string;
          uri?: string;
          name?: string;
          duration_ms?: number;
          artists?: Array<{ name: string }>;
          album?: { images?: Array<{ url: string }> };
        };
      };
      if (!data.item || this.state.source !== 'spotify') return;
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
      // ignore polling hiccups
    }
  }

  private initSpotifyWebPlaybackSdk() {
    if (this.sdkRequested || typeof window === 'undefined') return;
    this.sdkRequested = true;

    const createPlayer = () => {
      if (!window.Spotify || this.spotifyPlayer) return;
      const player = new window.Spotify.Player({
        name: 'SCOOTERLAB X Garage Player',
        volume: this.state.volume,
        getOAuthToken: (cb) => {
          void fetch('/api/spotify/token', { credentials: 'include' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d: { accessToken?: string } | null) => {
              if (d?.accessToken) cb(d.accessToken);
            })
            .catch(() => {});
        },
      });

      player.addListener('ready', (payload) => {
        const deviceId = (payload as { device_id?: string })?.device_id || null;
        this.state = { ...this.state, spotifyDeviceId: deviceId, spotifySdkReady: true };
        this.emit();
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

      player.addListener('account_error', () => {
        this.state = {
          ...this.state,
          spotifyError: 'Web Playback im Browser erfordert Spotify Premium. Du kannst aber über Spotify Connect steuern.',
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
