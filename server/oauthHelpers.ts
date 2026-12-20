import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

export interface SpotifySessionEntry {
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: number;
  expiresAt: number;
}

export interface SpotifyCredentialStatus {
  configured: boolean;
  hasClientId: boolean;
  hasClientSecret: boolean;
}

export interface FormattedSpotifyError {
  error: string;
  reason?: string;
  rawMessage?: string;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthSessions?: Map<string, SpotifySessionEntry>;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const sessions = (globalStore.__oauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  return Boolean(originHeader && originHeader === getExpectedOrigin());
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  const normalizedPath = callbackPath.startsWith('/') ? callbackPath : `/${callbackPath}`;
  return `${getAppUrl()}${normalizedPath}`;
}

export function getSpotifyCredentialStatus(
  env: Record<string, string | undefined> = process.env
): SpotifyCredentialStatus {
  const hasClientId = Boolean(env['SPOTIFY_CLIENT_ID']?.trim());
  const hasClientSecret = Boolean(env['SPOTIFY_CLIENT_SECRET']?.trim());
  return {
    configured: hasClientId && hasClientSecret,
    hasClientId,
    hasClientSecret,
  };
}

export function getMissingSpotifySecretMessage(status: SpotifyCredentialStatus): string {
  if (!status.hasClientId && !status.hasClientSecret) {
    return 'SPOTIFY_CLIENT_ID und SPOTIFY_CLIENT_SECRET sind auf dem Server nicht verfügbar.';
  }
  if (!status.hasClientId) {
    return 'SPOTIFY_CLIENT_ID ist auf dem Server nicht verfügbar.';
  }
  if (!status.hasClientSecret) {
    return 'SPOTIFY_CLIENT_SECRET ist auf dem Server nicht verfügbar.';
  }
  return '';
}

export function formatSpotifyOAuthError(
  status: number,
  payload: unknown
): FormattedSpotifyError {
  const obj = (payload && typeof payload === 'object' ? payload : {}) as {
    error?: unknown;
    error_description?: unknown;
    raw?: unknown;
  };
  const errCode = typeof obj.error === 'string' ? obj.error : '';
  const errDesc = typeof obj.error_description === 'string' ? obj.error_description : '';
  const rawMsg = errDesc || errCode || (typeof obj.raw === 'string' ? obj.raw.slice(0, 180) : '');
  const lowered = `${errCode} ${errDesc}`.toLowerCase();

  if (errCode === 'access_denied') {
    return {
      error: 'Spotify-Anmeldung wurde abgebrochen.',
      reason: 'ACCESS_DENIED',
      rawMessage: rawMsg || undefined,
    };
  }
  if (errCode === 'invalid_client' || lowered.includes('invalid client')) {
    return {
      error:
        'Spotify hat SPOTIFY_CLIENT_ID oder SPOTIFY_CLIENT_SECRET abgelehnt (invalid_client). Bitte prüfe beide Werte in den Secrets und im Spotify Developer Dashboard.',
      reason: 'INVALID_CLIENT',
      rawMessage: rawMsg || undefined,
    };
  }
  if (lowered.includes('redirect_uri') || lowered.includes('redirect uri')) {
    return {
      error:
        'Die Redirect-URI stimmt nicht mit dem Spotify Developer Dashboard überein. Trage exakt die angezeigte Callback-URL ein.',
      reason: 'REDIRECT_URI_MISMATCH',
      rawMessage: rawMsg || undefined,
    };
  }
  if (errCode === 'invalid_grant') {
    return {
      error:
        'Der Spotify-Anmeldecode oder das Refresh-Token ist abgelaufen bzw. ungültig. Bitte erneut mit Spotify verbinden.',
      reason: 'INVALID_GRANT',
      rawMessage: rawMsg || undefined,
    };
  }
  return {
    error: rawMsg
      ? `Spotify OAuth-Fehler (${status}): ${rawMsg}`
      : `Spotify OAuth-Fehler (${status}).`,
    reason: errCode ? errCode.toUpperCase() : undefined,
    rawMessage: rawMsg || undefined,
  };
}

export function formatSpotifyApiError(
  status: number,
  payload: unknown,
  context?: string
): FormattedSpotifyError {
  const obj = (payload && typeof payload === 'object' ? payload : {}) as {
    error?: unknown;
    raw?: unknown;
  };
  let message = '';
  let reason: string | undefined;

  if (typeof obj.error === 'string') {
    message = obj.error;
  } else if (obj.error && typeof obj.error === 'object') {
    const inner = obj.error as { message?: unknown; reason?: unknown };
    if (typeof inner.message === 'string') message = inner.message;
    if (typeof inner.reason === 'string') reason = inner.reason;
  } else if (typeof obj.raw === 'string') {
    message = obj.raw.trim().slice(0, 180);
  }

  const lower = `${reason || ''} ${message}`.toLowerCase();

  if (reason === 'NO_ACTIVE_DEVICE' || lower.includes('no active device')) {
    return {
      error:
        'Kein aktives Spotify-Gerät gefunden. Wähle ein Gerät aus oder öffne kurz die Spotify-App auf Handy/PC.',
      reason: 'NO_ACTIVE_DEVICE',
      rawMessage: message || undefined,
    };
  }
  if (reason === 'PREMIUM_REQUIRED' || lower.includes('premium required')) {
    return {
      error:
        'Wiedergabesteuerung über die Spotify API erfordert ein aktives Spotify-Premium-Abo.',
      reason: 'PREMIUM_REQUIRED',
      rawMessage: message || undefined,
    };
  }
  if (
    reason === 'VOLUME_CONTROL_DISALLOWED' ||
    lower.includes('volume') && lower.includes('cannot')
  ) {
    return {
      error: 'Dieses Spotify-Gerät erlaubt keine Lautstärkeregelung per API.',
      reason: 'VOLUME_CONTROL_DISALLOWED',
      rawMessage: message || undefined,
    };
  }
  if (status === 401) {
    return {
      error: 'Spotify-Sitzung ist abgelaufen oder ungültig. Bitte erneut verbinden.',
      reason: 'UNAUTHORIZED',
      rawMessage: message || undefined,
    };
  }
  if (status === 403) {
    if (
      lower.includes('not registered') ||
      lower.includes('development mode') ||
      lower.includes('developer.spotify.com') ||
      lower.includes('allowlist') ||
      lower.includes('user may not be registered')
    ) {
      return {
        error:
          'Zugriff von Spotify verweigert (403): Diese App ist im Development Mode. Füge deine Spotify-E-Mail im Spotify Developer Dashboard unter „User Management“ hinzu.',
        reason: 'DEV_MODE_ALLOWLIST',
        rawMessage: message || undefined,
      };
    }
    if (lower.includes('restriction violated')) {
      return {
        error:
          'Spotify erlaubt diese Aktion für den aktuellen Zustand nicht (z. B. bereits pausiert oder Gerät unterstützt den Befehl nicht).',
        reason: 'RESTRICTION_VIOLATED',
        rawMessage: message || undefined,
      };
    }
    if (lower.includes('insufficient client scope') || lower.includes('scope')) {
      return {
        error:
          'Fehlende Spotify-Berechtigung (Scope). Bitte trenne Spotify und verbinde das Konto neu.',
        reason: 'INSUFFICIENT_SCOPE',
        rawMessage: message || undefined,
      };
    }
    return {
      error: message
        ? `Spotify-Zugriff verweigert (403): ${message}. Prüfe ggf. User Management im Spotify Dashboard oder Spotify Premium.`
        : 'Spotify-Zugriff verweigert (403). Prüfe im Spotify Dashboard unter „User Management“, ob dein Konto freigeschaltet ist.',
      reason: reason || 'FORBIDDEN',
      rawMessage: message || undefined,
    };
  }
  if (status === 429) {
    return {
      error: 'Zu viele Anfragen an Spotify (429). Bitte einen Moment warten.',
      reason: 'RATE_LIMITED',
      rawMessage: message || undefined,
    };
  }
  const suffix = context ? ` (${context})` : '';
  return {
    error: message
      ? `Spotify-Fehler ${status}${suffix}: ${message}`
      : `Spotify-Anfrage fehlgeschlagen (HTTP ${status}${suffix}).`,
    reason,
    rawMessage: message || undefined,
  };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveSpotifySession(
  sessionId: string,
  accessToken: string,
  refreshToken: string,
  expiresInSec: number
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken,
    refreshToken,
    tokenExpiresAt: now + Math.max(60, expiresInSec - 60) * 1000,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getSpotifySession(sessionId: string | undefined): SpotifySessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteSessionToken(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Spotify-Anmeldung fehlgeschlagen.' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const escapeHtml = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const statusText = success
    ? 'Spotify erfolgreich verbunden. Dieses Fenster schließt automatisch.'
    : escapeHtml(errorMessage || 'Spotify-Verbindung fehlgeschlagen. Du kannst dieses Fenster schließen.');

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Spotify OAuth</title></head>
  <body style="background:#0f1115;color:#f1f5f9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          if (msg.type === 'OAUTH_AUTH_SUCCESS') {
            window.close();
          } else {
            setTimeout(function () { window.close(); }, 600);
          }
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p style="max-width:420px;line-height:1.5;">${statusText}</p>
  </body>
</html>`;
}
