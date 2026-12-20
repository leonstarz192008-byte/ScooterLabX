import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeOAuthState,
  createOAuthState,
  formatSpotifyApiError,
  formatSpotifyOAuthError,
  getMissingSpotifySecretMessage,
  getSpotifyCredentialStatus,
  isAllowedRequestOrigin,
} from './oauthHelpers.ts';

test('getSpotifyCredentialStatus reports granular boolean flags without values', () => {
  assert.deepEqual(getSpotifyCredentialStatus({}), {
    configured: false,
    hasClientId: false,
    hasClientSecret: false,
  });
  assert.deepEqual(getSpotifyCredentialStatus({ SPOTIFY_CLIENT_ID: 'abc' }), {
    configured: false,
    hasClientId: true,
    hasClientSecret: false,
  });
  assert.deepEqual(
    getSpotifyCredentialStatus({ SPOTIFY_CLIENT_ID: 'abc', SPOTIFY_CLIENT_SECRET: 'xyz' }),
    { configured: true, hasClientId: true, hasClientSecret: true }
  );
  assert.match(
    getMissingSpotifySecretMessage({ configured: false, hasClientId: true, hasClientSecret: false }),
    /SPOTIFY_CLIENT_SECRET/
  );
});

test('createOAuthState and consumeOAuthState enforce single-use and nonce binding', () => {
  const { state, nonce } = createOAuthState();
  assert.equal(consumeOAuthState(state, 'wrong-nonce'), false);
  // Already deleted after failed attempt (single-use)
  assert.equal(consumeOAuthState(state, nonce), false);

  const pair = createOAuthState();
  assert.equal(consumeOAuthState(pair.state, pair.nonce), true);
  // Replay must fail
  assert.equal(consumeOAuthState(pair.state, pair.nonce), false);
});

test('formatSpotifyOAuthError maps common Spotify OAuth errors clearly', () => {
  assert.equal(
    formatSpotifyOAuthError(400, { error: 'access_denied' }).reason,
    'ACCESS_DENIED'
  );
  assert.equal(
    formatSpotifyOAuthError(400, { error: 'invalid_client', error_description: 'Invalid client' }).reason,
    'INVALID_CLIENT'
  );
  assert.equal(
    formatSpotifyOAuthError(400, { error: 'invalid_grant', error_description: 'Invalid redirect_uri' }).reason,
    'REDIRECT_URI_MISMATCH'
  );
});

test('formatSpotifyApiError maps NO_ACTIVE_DEVICE, PREMIUM_REQUIRED, 403 allowlist, and 429', () => {
  assert.equal(
    formatSpotifyApiError(404, { error: { reason: 'NO_ACTIVE_DEVICE', message: 'Player command failed: No active device found' } }).reason,
    'NO_ACTIVE_DEVICE'
  );
  assert.equal(
    formatSpotifyApiError(403, { error: { reason: 'PREMIUM_REQUIRED', message: 'Premium required' } }).reason,
    'PREMIUM_REQUIRED'
  );
  assert.equal(
    formatSpotifyApiError(403, { error: { message: 'User may not be registered. Check settings on developer.spotify.com' } }).reason,
    'DEV_MODE_ALLOWLIST'
  );
  assert.equal(
    formatSpotifyApiError(429, { error: { message: 'Too many requests' } }).reason,
    'RATE_LIMITED'
  );
});

test('isAllowedRequestOrigin checks exact APP_URL origin only', () => {
  const prev = process.env['APP_URL'];
  process.env['APP_URL'] = 'https://example-app.run.app/';
  try {
    assert.equal(isAllowedRequestOrigin('https://example-app.run.app'), true);
    assert.equal(isAllowedRequestOrigin('https://evil-app.run.app'), false);
    assert.equal(isAllowedRequestOrigin(undefined), false);
  } finally {
    if (prev === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = prev;
  }
});
