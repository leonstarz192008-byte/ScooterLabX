import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  formatSpotifyApiError,
  formatSpotifyOAuthError,
  getExpectedOrigin,
  getMissingSpotifySecretMessage,
  getRedirectUri,
  getSpotifyCredentialStatus,
  getSpotifySession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSpotifySession,
} from './server/oauthHelpers.ts';
import {
  isValidTrackDistance,
  sanitizeTuningSetup,
  validateRaceResult,
} from './src/multiplayer/dragPhysics.ts';

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const SPOTIFY_SCOPE = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
].join(' ');

const app = express();
// Trust Nginx reverse proxy TLS termination so Secure cookies work behind proxy
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function getSpotifyCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env['SPOTIFY_CLIENT_ID']?.trim() || '';
  const clientSecret = process.env['SPOTIFY_CLIENT_SECRET']?.trim() || '';
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

async function parseJsonSafely(resp: Response): Promise<unknown> {
  const text = await resp.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

interface TokenLookupResult {
  accessToken: string | null;
  error?: string;
  reason?: string;
}

async function getValidSpotifyAccessToken(
  sessionId: string | undefined,
  forceRefresh = false
): Promise<TokenLookupResult> {
  const session = getSpotifySession(sessionId);
  if (!session) {
    return { accessToken: null, error: 'Nicht mit Spotify verbunden.', reason: 'NOT_CONNECTED' };
  }
  if (!forceRefresh && Date.now() < session.tokenExpiresAt) {
    return { accessToken: session.accessToken };
  }

  const creds = getSpotifyCredentials();
  if (!creds) {
    const msg = getMissingSpotifySecretMessage(getSpotifyCredentialStatus());
    return { accessToken: null, error: msg, reason: 'SECRETS_MISSING' };
  }
  if (!session.refreshToken || !sessionId) {
    deleteSessionToken(sessionId);
    return {
      accessToken: null,
      error: 'Spotify-Sitzung ist abgelaufen (kein Refresh-Token). Bitte neu verbinden.',
      reason: 'SESSION_EXPIRED',
    };
  }

  try {
    const basicAuth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
      }),
      signal: AbortSignal.timeout(10000),
    });
    const data = (await parseJsonSafely(resp)) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!resp.ok || !data.access_token) {
      if (resp.status === 400 || resp.status === 401) {
        deleteSessionToken(sessionId);
      }
      const formatted = formatSpotifyOAuthError(resp.status, data);
      console.warn('Spotify token refresh failed:', resp.status, formatted.reason || 'UNKNOWN');
      return { accessToken: null, error: formatted.error, reason: formatted.reason };
    }
    saveSpotifySession(
      sessionId,
      data.access_token,
      data.refresh_token || session.refreshToken,
      data.expires_in ?? 3600
    );
    return { accessToken: data.access_token };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unbekannter Netzwerkfehler';
    console.warn('Spotify token refresh network error:', msg);
    return {
      accessToken: null,
      error: 'Spotify Token-Aktualisierung fehlgeschlagen (Netzwerk/Timeout).',
      reason: 'REFRESH_NETWORK_ERROR',
    };
  }
}

async function spotifyFetch(
  sessionId: string | undefined,
  apiPath: string,
  init: RequestInit = {},
  context?: string
): Promise<{ status: number; data: unknown }> {
  const tokenResult = await getValidSpotifyAccessToken(sessionId);
  if (!tokenResult.accessToken) {
    return {
      status: 401,
      data: {
        error: tokenResult.error || 'Nicht mit Spotify verbunden.',
        reason: tokenResult.reason || 'UNAUTHORIZED',
      },
    };
  }

  const doRequest = async (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(`${SPOTIFY_API_BASE}${apiPath}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(12000),
    });
  };

  try {
    let resp = await doRequest(tokenResult.accessToken);
    // Automatic single refresh + retry if Spotify rejects token with 401
    if (resp.status === 401) {
      const refreshed = await getValidSpotifyAccessToken(sessionId, true);
      if (refreshed.accessToken) {
        resp = await doRequest(refreshed.accessToken);
      } else {
        return {
          status: 401,
          data: {
            error:
              refreshed.error ||
              'Spotify-Sitzung abgelaufen oder widerrufen. Bitte neu verbinden.',
            reason: refreshed.reason || 'UNAUTHORIZED',
          },
        };
      }
    }

    if (resp.status === 204) {
      return { status: 200, data: { ok: true, active: false } };
    }

    const parsed = await parseJsonSafely(resp);
    if (!resp.ok) {
      const formatted = formatSpotifyApiError(resp.status, parsed, context);
      return {
        status: resp.status,
        data: formatted,
      };
    }
    return { status: resp.status, data: parsed };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    return {
      status: 500,
      data: {
        error: isTimeout
          ? 'Zeitüberschreitung bei der Anfrage an Spotify. Bitte erneut versuchen.'
          : 'Verbindung zur Spotify API fehlgeschlagen.',
        reason: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      },
    };
  }
}

// 1. Return Spotify authorize URL with browser-bound state nonce cookie
app.get('/api/auth/url', (_req, res) => {
  const credStatus = getSpotifyCredentialStatus();
  const creds = getSpotifyCredentials();
  if (!creds) {
    res.status(500).json({
      error: getMissingSpotifySecretMessage(credStatus),
      hasClientId: credStatus.hasClientId,
      hasClientSecret: credStatus.hasClientSecret,
    });
    return;
  }

  const redirectUri = getRedirectUri('/auth/callback');
  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SPOTIFY_SCOPE,
    state,
    show_dialog: 'true',
  });
  res.json({
    url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`,
    redirectUri,
  });
});

// 2. Callback handler (both with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error) {
    const formatted = formatSpotifyOAuthError(400, { error });
    res.status(400).type('html').send(renderOAuthCallbackHtml(false, formatted.error));
    return;
  }
  if (!code) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Spotify hat keinen Anmeldecode zurückgesendet.'));
    return;
  }
  if (!stateNonce) {
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          'OAuth-Sicherheits-Cookie fehlt (Drittanbieter-Cookies blockiert oder Sitzung abgelaufen). Bitte erlaube Cookies für diese Seite und teste auf der *.run.app-URL.'
        )
      );
    return;
  }
  if (!consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          'Ungültiger oder abgelaufener OAuth-Status (CSRF-Prüfung fehlgeschlagen). Bitte Anmeldung erneut starten.'
        )
      );
    return;
  }

  const credStatus = getSpotifyCredentialStatus();
  const creds = getSpotifyCredentials();
  if (!creds) {
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, getMissingSpotifySecretMessage(credStatus)));
    return;
  }

  try {
    const redirectUri = getRedirectUri('/auth/callback');
    const basicAuth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const tokenResp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const tokenData = (await parseJsonSafely(tokenResp)) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      const formatted = formatSpotifyOAuthError(tokenResp.status, tokenData);
      console.error('Spotify token exchange failed:', tokenResp.status, formatted.reason || 'UNKNOWN');
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, formatted.error));
      return;
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSpotifySession(
      sessionId,
      tokenData.access_token,
      tokenData.refresh_token || '',
      tokenData.expires_in ?? 3600
    );
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    const msg = isTimeout
      ? 'Zeitüberschreitung beim Spotify-Token-Austausch. Bitte erneut versuchen.'
      : 'Technischer Fehler beim Spotify-Token-Austausch. Bitte erneut versuchen.';
    console.error('Spotify OAuth callback exception:', err instanceof Error ? err.name : 'UnknownError');
    // Never return 502/503/504 from /auth/callback (Nginx intercepts them with warmup.html)
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, msg));
  }
});

app.get('/api/auth/status', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const credStatus = getSpotifyCredentialStatus();
  const tokenResult = await getValidSpotifyAccessToken(sid);
  const session = getSpotifySession(sid);
  const tokenExpiresInSec =
    session && tokenResult.accessToken
      ? Math.max(0, Math.round((session.tokenExpiresAt - Date.now()) / 1000))
      : 0;
  res.json({
    connected: Boolean(tokenResult.accessToken),
    configured: credStatus.configured,
    hasClientId: credStatus.hasClientId,
    hasClientSecret: credStatus.hasClientSecret,
    redirectUri: getRedirectUri('/auth/callback'),
    expectedOrigin: getExpectedOrigin(),
    tokenExpiresInSec,
    ...(sid && !tokenResult.accessToken && tokenResult.error
      ? { authError: tokenResult.error }
      : {}),
  });
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 3. Spotify Web API & Web Playback SDK endpoints
app.get('/api/spotify/token', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const tokenResult = await getValidSpotifyAccessToken(sid);
  if (!tokenResult.accessToken) {
    res.status(401).json({
      error: tokenResult.error || 'Nicht mit Spotify verbunden.',
      reason: tokenResult.reason || 'UNAUTHORIZED',
    });
    return;
  }
  const session = getSpotifySession(sid);
  const expiresInSec = session
    ? Math.max(0, Math.round((session.tokenExpiresAt - Date.now()) / 1000))
    : 0;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ accessToken: tokenResult.accessToken, expiresInSec });
});

app.get('/api/spotify/me', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const result = await spotifyFetch(sid, '/me', {}, 'Profil');
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/devices', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const result = await spotifyFetch(sid, '/me/player/devices', {}, 'Geräte');
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/playlists', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const result = await spotifyFetch(sid, '/me/playlists?limit=20', {}, 'Playlists');
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/playlists/:id/tracks', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const playlistId = encodeURIComponent(req.params['id'] || '');
  const result = await spotifyFetch(
    sid,
    `/playlists/${playlistId}/tracks?limit=30`,
    {},
    'Playlist-Titel'
  );
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/search', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  if (!q) {
    res.json({ tracks: { items: [] } });
    return;
  }
  const result = await spotifyFetch(
    sid,
    `/search?type=track&limit=15&q=${encodeURIComponent(q)}`,
    {},
    'Suche'
  );
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/player/state', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const result = await spotifyFetch(sid, '/me/player', {}, 'Wiedergabestatus');
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/transfer', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
  if (!deviceId) {
    res.status(400).json({ error: 'Keine Geräte-ID angegeben.' });
    return;
  }
  const play = Boolean(req.body?.play);
  const result = await spotifyFetch(
    sid,
    '/me/player',
    {
      method: 'PUT',
      body: JSON.stringify({ device_ids: [deviceId], play }),
    },
    'Gerätewechsel'
  );
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/play', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const body = (req.body || {}) as {
    deviceId?: string;
    uris?: string[];
    context_uri?: string;
    offset?: { position?: number; uri?: string };
    position_ms?: number;
  };
  const qs = body.deviceId ? `?device_id=${encodeURIComponent(body.deviceId)}` : '';
  const payload: Record<string, unknown> = {};
  if (body.uris) payload['uris'] = body.uris;
  if (body.context_uri) payload['context_uri'] = body.context_uri;
  if (body.offset) payload['offset'] = body.offset;
  if (typeof body.position_ms === 'number') payload['position_ms'] = body.position_ms;

  const result = await spotifyFetch(
    sid,
    `/me/player/play${qs}`,
    {
      method: 'PUT',
      body: Object.keys(payload).length > 0 ? JSON.stringify(payload) : undefined,
    },
    'Wiedergabe'
  );
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/pause', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(sid, `/me/player/pause${qs}`, { method: 'PUT' }, 'Pause');
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/next', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(
    sid,
    `/me/player/next${qs}`,
    { method: 'POST' },
    'Nächster Titel'
  );
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/previous', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(
    sid,
    `/me/player/previous${qs}`,
    { method: 'POST' },
    'Vorheriger Titel'
  );
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/seek', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const posMs = Math.max(0, Math.round(Number(req.body?.positionMs ?? 0)));
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(
    sid,
    `/me/player/seek?position_ms=${posMs}${qs}`,
    { method: 'PUT' },
    'Spulen'
  );
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/volume', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft (CSRF-Schutz).' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const vol = Math.min(100, Math.max(0, Math.round(Number(req.body?.volumePercent ?? 70))));
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(
    sid,
    `/me/player/volume?volume_percent=${vol}${qs}`,
    { method: 'PUT' },
    'Lautstärke'
  );
  res.status(result.status).json(result.data);
});

// 4. Authoritative Drag Race physics validation endpoint (prevents tampered times/speeds)
app.post('/api/multiplayer/validate-race', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Ungültige Anfrage-Herkunft.' });
    return;
  }

  const body = (req.body || {}) as {
    trackDistanceM?: unknown;
    host?: Record<string, unknown>;
    guest?: Record<string, unknown>;
    claimedWinnerUid?: unknown;
  };

  if (!body.host || !body.guest || typeof body.host !== 'object' || typeof body.guest !== 'object') {
    res.status(400).json({ error: 'Fehlende Renn-Daten für Host oder Gegner.' });
    return;
  }

  const hostUid = typeof body.host['uid'] === 'string' ? body.host['uid'].trim().slice(0, 128) : '';
  const guestUid = typeof body.guest['uid'] === 'string' ? body.guest['uid'].trim().slice(0, 128) : '';
  if (!hostUid || !guestUid || hostUid === guestUid) {
    res.status(400).json({ error: 'Ungültige Teilnehmer-IDs.' });
    return;
  }

  const dist = isValidTrackDistance(body.trackDistanceM) ? body.trackDistanceM : 200;
  const parseParticipant = (raw: Record<string, unknown>, uid: string) => ({
    uid,
    setup: sanitizeTuningSetup(raw['setup']),
    claimedTimeS: Math.min(999, Math.max(0, Number(raw['claimedTimeS'] ?? 999))),
    claimedTopSpeedKmh: Math.min(300, Math.max(0, Number(raw['claimedTopSpeedKmh'] ?? 0))),
    reactionMs: Math.min(5000, Math.max(0, Math.round(Number(raw['reactionMs'] ?? 0)))),
    falseStart: Boolean(raw['falseStart']),
  });

  const claimedWinnerUid =
    typeof body.claimedWinnerUid === 'string' && body.claimedWinnerUid.trim().length > 0
      ? body.claimedWinnerUid.trim().slice(0, 128)
      : null;

  try {
    const result = validateRaceResult({
      trackDistanceM: dist,
      host: parseParticipant(body.host, hostUid),
      guest: parseParticipant(body.guest, guestUid),
      claimedWinnerUid,
    });
    res.json(result);
  } catch (err) {
    console.error('Race validation failed:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ error: 'Renn-Validierung fehlgeschlagen.' });
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
