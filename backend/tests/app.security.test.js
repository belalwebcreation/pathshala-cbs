import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { setTestEnv, startTestServer } from './helpers.js';

setTestEnv();

// Boots the real Express app on an ephemeral port. No DB is connected, so
// these tests only cover paths that resolve before any MongoDB query:
// health, headers, CORS, validation, and auth guards.
let server;

before(async () => {
  server = await startTestServer();
});
after(async () => {
  await server.close();
});

test('health endpoints report degraded (503) without a DB connection', async () => {
  for (const path of ['/api/health', '/api/v1/health']) {
    const res = await fetch(`${server.baseUrl}${path}`);
    const body = await res.json();
    assert.equal(res.status, 503, path);
    assert.equal(body.status, 'degraded');
    assert.equal(body.service, 'pathshala-cbs-api');
    assert.equal(body.database, 'disconnected');
    assert.ok(body.timestamp);
  }
});

test('security headers are present and x-powered-by is hidden', async () => {
  const res = await fetch(`${server.baseUrl}/api/health`);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(
    res.headers.get('x-frame-options') ||
      res.headers.get('content-security-policy'),
    'frame/clickjacking protection header present'
  );
  assert.ok(res.headers.get('referrer-policy'));
});

test('protected routes return 401 when unauthenticated', async () => {
  const protectedRoutes = [
    ['GET', '/api/v1/auth/me'],
    ['GET', '/api/v1/admin/dashboard'],
    ['GET', '/api/v1/admin/members'],
    ['GET', '/api/v1/admin/reports'],
    ['GET', '/api/v1/conversations'],
    ['GET', '/api/v1/notifications'],
    ['GET', '/api/v1/storage/google/status'],
    ['POST', '/api/v1/reports'],
    ['POST', '/api/v1/conversations'],
    ['POST', '/api/v1/groups'],
  ];
  for (const [method, path] of protectedRoutes) {
    const res = await fetch(`${server.baseUrl}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined,
    });
    const body = await res.json();
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.equal(body.code, 'AUTH_REQUIRED', `${method} ${path}`);
  }
});

test('invalid Bearer token is rejected with 401 before any DB lookup', async () => {
  const res = await fetch(`${server.baseUrl}/api/v1/auth/me`, {
    headers: { Authorization: 'Bearer not-a-real-token' },
  });
  const body = await res.json();
  assert.equal(res.status, 401);
  assert.equal(body.code, 'ACCESS_TOKEN_INVALID');
});

test('CORS allows listed origins with credentials, blocks others', async () => {
  const allowed = await fetch(`${server.baseUrl}/api/health`, {
    headers: { Origin: 'http://localhost:5173' },
  });
  assert.equal(
    allowed.headers.get('access-control-allow-origin'),
    'http://localhost:5173'
  );
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');

  const blocked = await fetch(`${server.baseUrl}/api/health`, {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(blocked.status, 403);
  const body = await blocked.json();
  assert.equal(body.code, 'CORS_BLOCKED');
});

test('auth validation errors return structured 400 before hitting the DB', async () => {
  const weak = await fetch(`${server.baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Test Reader',
      email: 'reader@example.com',
      password: 'weak',
      acceptGuidelines: true,
    }),
  });
  assert.equal(weak.status, 400);
  const weakBody = await weak.json();
  assert.equal(weakBody.code, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(weakBody.details));

  const badLogin = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email', password: '' }),
  });
  assert.equal(badLogin.status, 400);
});

test('unknown routes return structured JSON 404', async () => {
  const res = await fetch(`${server.baseUrl}/api/v1/nope`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.code, 'NOT_FOUND');
});
