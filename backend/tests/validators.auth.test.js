import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const { registerSchema, loginSchema, googleAuthSchema } = await import(
  '../src/validators/auth.validator.js'
);

const validRegister = {
  fullName: 'Test Reader',
  email: 'reader@example.com',
  password: 'booklover42',
  acceptGuidelines: true,
};

test('registerSchema accepts a valid payload and trims fields', () => {
  const parsed = registerSchema.parse({
    ...validRegister,
    fullName: '  Test Reader  ',
    email: '  reader@example.com ',
  });
  assert.equal(parsed.fullName, 'Test Reader');
  assert.equal(parsed.email, 'reader@example.com');
});

test('registerSchema strips unknown fields (no mass assignment of role)', () => {
  const parsed = registerSchema.parse({ ...validRegister, role: 'super_admin' });
  assert.equal('role' in parsed, false);
});

test('registerSchema rejects weak / malformed passwords', () => {
  for (const password of ['short1', 'onlyletters', '12345678', '']) {
    assert.equal(
      registerSchema.safeParse({ ...validRegister, password }).success,
      false,
      `password ${JSON.stringify(password)} should be rejected`
    );
  }
});

test('registerSchema rejects bad email, short name, unaccepted guidelines', () => {
  assert.equal(
    registerSchema.safeParse({ ...validRegister, email: 'not-an-email' }).success,
    false
  );
  assert.equal(
    registerSchema.safeParse({ ...validRegister, fullName: 'A' }).success,
    false
  );
  assert.equal(
    registerSchema.safeParse({ ...validRegister, acceptGuidelines: false }).success,
    false
  );
  const { acceptGuidelines, ...withoutGuidelines } = validRegister;
  assert.equal(registerSchema.safeParse(withoutGuidelines).success, false);
});

test('loginSchema requires a valid email and a non-empty password', () => {
  assert.equal(
    loginSchema.safeParse({ email: 'reader@example.com', password: 'x' }).success,
    true
  );
  assert.equal(
    loginSchema.safeParse({ email: 'nope', password: 'x' }).success,
    false
  );
  assert.equal(
    loginSchema.safeParse({ email: 'reader@example.com', password: '' }).success,
    false
  );
  assert.equal(loginSchema.safeParse({}).success, false);
});

test('googleAuthSchema requires a plausible ID token', () => {
  assert.equal(googleAuthSchema.safeParse({ idToken: 'x'.repeat(20) }).success, true);
  assert.equal(googleAuthSchema.safeParse({ idToken: 'short' }).success, false);
  assert.equal(googleAuthSchema.safeParse({}).success, false);
});
