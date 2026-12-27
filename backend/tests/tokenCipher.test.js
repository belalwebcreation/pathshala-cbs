import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/pathshala-test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-must-be-at-least-32-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-must-be-at-least-32-chars';
process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { encryptSecret, decryptSecret } = await import('../src/utils/tokenCipher.js');

test('AES-256-GCM tokenCipher round-trips and detects tampering', () => {
  const sample = 'ya29.sample-oauth-refresh-token-value';
  const encrypted = encryptSecret(sample);
  assert.notEqual(encrypted, sample);
  assert.equal(encrypted.split(':').length, 3);
  assert.equal(decryptSecret(encrypted), sample);

  // Tamper with ciphertext
  const [iv, tag, data] = encrypted.split(':');
  const flipped = data.slice(0, -1) + (data.endsWith('0') ? '1' : '0');
  assert.throws(() => decryptSecret(`${iv}:${tag}:${flipped}`));
});
