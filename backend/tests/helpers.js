// Shared test bootstrap. No real DB or secrets: dummy values only.
// Must run BEFORE importing anything from src/ (env.js validates on import
// and calls process.exit(1) on invalid config).
export function setTestEnv(overrides = {}) {
  process.env.NODE_ENV = 'test';
  process.env.MONGO_URI =
    overrides.MONGO_URI || 'mongodb://127.0.0.1:27017/pathshala-test';
  process.env.JWT_ACCESS_SECRET =
    'test-access-secret-at-least-32-characters-long';
  process.env.JWT_REFRESH_SECRET =
    'test-refresh-secret-at-least-32-characters-long';
  process.env.CLIENT_URLS = 'http://localhost:5173';
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) process.env[key] = value;
  }
}

/** Boot the real Express app on an ephemeral port (no DB connection). */
export async function startTestServer() {
  const { createApp } = await import('../src/app.js');
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

export const VALID_OBJECT_ID = '507f1f77bcf86cd799439011';
