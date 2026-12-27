import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

test('direct upload routes exist and require auth (bytes bypass server)', async () => {
  const { createApp } = await import('../src/app.js');
  const server = createApp().listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/v1/storage/files/direct`;
    for (const path of ['init', 'complete']) {
      const res = await fetch(`${base}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: '507f1f77bcf86cd799439011' }),
      });
      assert.equal(res.status, 401, `${path} must require auth`);
    }
  } finally {
    server.close();
  }
});

test('resumable session request targets Google upload endpoint with origin', async () => {
  const { GoogleDriveStorageProvider } = await import(
    '../src/integrations/storage/GoogleDriveStorageProvider.js'
  );
  const provider = new GoogleDriveStorageProvider();
  const originalFetch = global.fetch;
  let seen;
  global.fetch = async (url, opts) => {
    seen = { url, opts };
    return {
      ok: true,
      headers: { get: (h) => (h === 'location' ? 'https://upload.googleapis.com/session/abc' : null) },
      json: async () => ({}),
    };
  };
  try {
    const { uploadUrl } = await provider.createResumableUploadSession({
      accessToken: 'token',
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1234,
      origin: 'https://pathshala-cbs.pages.dev',
    });
    assert.equal(uploadUrl, 'https://upload.googleapis.com/session/abc');
    assert.match(seen.url, /uploadType=resumable/);
    assert.equal(seen.opts.headers.Origin, 'https://pathshala-cbs.pages.dev');
    assert.equal(seen.opts.headers['X-Upload-Content-Length'], '1234');
  } finally {
    global.fetch = originalFetch;
  }
});

test('attachment mime allowlist covers gif and recorded voice', async () => {
  const { ALLOWED_MEDIA_MIME_TYPES } = await import('../src/middlewares/upload.middleware.js');
  for (const mime of ['image/gif', 'audio/webm', 'image/jpeg', 'application/pdf']) {
    assert.ok(ALLOWED_MEDIA_MIME_TYPES.has(mime), mime);
  }
});
