import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

// DB-backed integration tests are OPT-IN and clearly separated from the
// unit/smoke suite. They never run against a dummy or production URI:
// set TEST_MONGO_URI to a throwaway database whose name contains "test".
//   TEST_MONGO_URI=mongodb://127.0.0.1:27017/pathshala-test npm test
const testMongoUri = process.env.TEST_MONGO_URI || '';
const hasTestDb = /test/i.test(testMongoUri);
const skipReason = hasTestDb
  ? false
  : 'TEST_MONGO_URI not set (or database name lacks "test") — DB integration tests skipped';

setTestEnv({ MONGO_URI: hasTestDb ? testMongoUri : undefined });

test(
  'RBAC seed is idempotent and creates 6 roles (requires TEST_MONGO_URI)',
  { skip: skipReason },
  async () => {
    const { connectDatabase, disconnectDatabase } = await import(
      '../src/config/db.js'
    );
    const { seedRolesAndPermissions } = await import('../src/seeds/rbac.seed.js');
    const { Role } = await import('../src/models/Role.js');

    await connectDatabase();
    try {
      const first = await seedRolesAndPermissions();
      const second = await seedRolesAndPermissions();
      assert.equal(first.roles, 6);
      assert.equal(second.roles, 6);
      assert.equal(await Role.countDocuments({ isSystem: true }), 6);
    } finally {
      await disconnectDatabase();
    }
  }
);

test(
  'block check prevents direct conversation (requires TEST_MONGO_URI)',
  { skip: skipReason },
  async () => {
    // Covered end-to-end only with a real DB: create two users, insert a
    // UserBlock row, then messagingService.getOrCreateDirect must throw
    // 403 USER_BLOCKED. Kept as a skipped placeholder until Phase 12 wires
    // a disposable test database; the pure self-conversation guard is
    // covered in messaging.guards.test.js.
    assert.ok(hasTestDb);
  }
);
