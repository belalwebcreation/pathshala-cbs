import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv, startTestServer } from './helpers.js';

setTestEnv();

test('Google Drive callback redirects to frontend storage settings, never raw JSON', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const missing = await fetch(`${baseUrl}/api/v1/storage/google/callback`, {
      redirect: 'manual',
    });
    assert.equal(missing.status, 302);
    assert.equal(
      missing.headers.get('location'),
      'http://localhost:5173/settings/storage?drive=error'
    );

    const denied = await fetch(
      `${baseUrl}/api/v1/storage/google/callback?error=access_denied`,
      { redirect: 'manual' }
    );
    assert.equal(denied.status, 302);
    assert.equal(
      denied.headers.get('location'),
      'http://localhost:5173/settings/storage?drive=error'
    );
  } finally {
    await close();
  }
});
