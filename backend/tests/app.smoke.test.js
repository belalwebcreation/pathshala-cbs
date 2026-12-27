import assert from 'node:assert/strict';
import test from 'node:test';

// Provide safe test env values before importing app.js
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/pathshala-test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-must-be-at-least-32-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-must-be-at-least-32-chars';

const { createApp } = await import('../src/app.js');

test('Express foundation smoke test (health, NoSQL guard, auth guard, 404)', async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    // 1. Health endpoint returns degraded 503 cleanly when MongoDB is not connected
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthBody = await healthRes.json();
    assert.equal(healthRes.status, 503);
    assert.equal(healthBody.service, 'pathshala-cbs-api');
    assert.equal(healthBody.database, 'disconnected');

    // 2. NoSQL operator injection guard rejects $-prefixed keys
    const nosqlRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: { $ne: '' }, password: 'secret' }),
    });
    const nosqlBody = await nosqlRes.json();
    assert.equal(nosqlRes.status, 400);
    assert.equal(nosqlBody.code, 'INVALID_INPUT_KEYS');

    // 3. Protected route rejects unauthenticated access
    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`);
    const meBody = await meRes.json();
    assert.equal(meRes.status, 401);
    assert.equal(meBody.code, 'AUTH_REQUIRED');

    // 4. Unknown route returns structured JSON 404
    const notFoundRes = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    const notFoundBody = await notFoundRes.json();
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundBody.code, 'NOT_FOUND');

    // 5. Security headers set by Helmet
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    assert.ok(healthRes.headers.get('x-content-type-options'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
