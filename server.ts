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
  getRedirectUri,
  getSpotifySession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSpotifySession,
} from './server/oauthHelpers.ts';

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

async function getValidSpotifyAccessToken(sessionId: string | undefined): Promise<string | null> {
  const session = getSpotifySession(sessionId);
  if (!session) return null;
  if (Date.now() < session.tokenExpiresAt) {
    return session.accessToken;
  }
  const creds = getSpotifyCredentials();
  if (!creds || !session.refreshToken || !sessionId) {
    return session.accessToken;
  }
  try {
    const basicAuth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    saveSpotifySession(
      sessionId,
      data.access_token,
      data.refresh_token || session.refreshToken,
      data.expires_in ?? 3600
    );
    return data.access_token;
  } catch {
    return null;
  }
}

async function spotifyFetch(
  sessionId: string | undefined,
  apiPath: string,
  init: RequestInit = {}
): Promise<{ status: number; data: unknown }> {
  const token = await getValidSpotifyAccessToken(sessionId);
  if (!token) {
    return { status: 401, data: { error: 'Nicht mit Spotify verbunden.' } };
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(`${SPOTIFY_API_BASE}${apiPath}`, { ...init, headers });
  if (resp.status === 204) {
    return { status: 200, data: { ok: true } };
  }
  const text = await resp.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  return { status: resp.status, data: parsed };
}

// 1. Return Spotify authorize URL with browser-bound state nonce cookie
app.get('/api/auth/url', (_req, res) => {
  const creds = getSpotifyCredentials();
  if (!creds) {
    res.status(500).json({
      error: 'SPOTIFY_CLIENT_ID und SPOTIFY_CLIENT_SECRET sind noch nicht in Settings > Secrets gesetzt.',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: SPOTIFY_SCOPE,
    state,
    show_dialog: 'true',
  });
  res.json({ url: `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}` });
});

// 2. Callback handler (both with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res.status(400).type('html').send(renderOAuthCallbackHtml(false, error || 'Ungültiger OAuth-Status'));
    return;
  }

  const creds = getSpotifyCredentials();
  if (!creds) {
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Spotify-Secrets fehlen'));
    return;
  }

  try {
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
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token-Austausch fehlgeschlagen');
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
    console.error('Spotify OAuth callback error:', err);
    res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Spotify-Anmeldung fehlgeschlagen'));
  }
});

app.get('/api/auth/status', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const creds = getSpotifyCredentials();
  const token = await getValidSpotifyAccessToken(sid);
  res.json({
    connected: Boolean(token),
    configured: Boolean(creds),
    redirectUri: getRedirectUri('/auth/callback'),
  });
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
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
  const accessToken = await getValidSpotifyAccessToken(sid);
  if (!accessToken) {
    res.status(401).json({ error: 'Nicht mit Spotify verbunden.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ accessToken });
});

app.get('/api/spotify/me', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const result = await spotifyFetch(sid, '/me');
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/playlists', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const result = await spotifyFetch(sid, '/me/playlists?limit=20');
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/playlists/:id/tracks', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const playlistId = encodeURIComponent(req.params['id'] || '');
  const result = await spotifyFetch(sid, `/playlists/${playlistId}/tracks?limit=30`);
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
    `/search?type=track&limit=15&q=${encodeURIComponent(q)}`
  );
  res.status(result.status).json(result.data);
});

app.get('/api/spotify/player/state', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const result = await spotifyFetch(sid, '/me/player');
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/play', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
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

  const result = await spotifyFetch(sid, `/me/player/play${qs}`, {
    method: 'PUT',
    body: Object.keys(payload).length > 0 ? JSON.stringify(payload) : undefined,
  });
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/pause', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(sid, `/me/player/pause${qs}`, { method: 'PUT' });
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/next', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(sid, `/me/player/next${qs}`, { method: 'POST' });
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/previous', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(sid, `/me/player/previous${qs}`, { method: 'POST' });
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/seek', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const posMs = Math.max(0, Math.round(Number(req.body?.positionMs ?? 0)));
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(sid, `/me/player/seek?position_ms=${posMs}${qs}`, {
    method: 'PUT',
  });
  res.status(result.status).json(result.data);
});

app.post('/api/spotify/player/volume', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const vol = Math.min(100, Math.max(0, Math.round(Number(req.body?.volumePercent ?? 70))));
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : '';
  const qs = deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : '';
  const result = await spotifyFetch(sid, `/me/player/volume?volume_percent=${vol}${qs}`, {
    method: 'PUT',
  });
  res.status(result.status).json(result.data);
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
