import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const { requireRoles, requirePermission } = await import(
  '../src/middlewares/rbac.middleware.js'
);
const {
  ALL_ROLES,
  ROLE_DEFINITIONS,
  PERMISSION_DEFINITIONS,
  ROLE_PERMISSIONS,
  PERMISSIONS,
  ROLES,
} = await import('../src/constants/index.js');

/** Run a middleware with a fake req; return the error passed to next(), if any. */
function run(middleware, user) {
  let result = 'not-called';
  middleware({ user }, {}, (err) => {
    result = err || null;
  });
  return result;
}

test('RBAC defines exactly 6 roles, definitions in sync with permissions', () => {
  assert.equal(ALL_ROLES.length, 6);
  assert.deepEqual(
    ROLE_DEFINITIONS.map((r) => r.key).sort(),
    [...ALL_ROLES].sort()
  );
  for (const role of ALL_ROLES) {
    assert.ok(Array.isArray(ROLE_PERMISSIONS[role]), `${role} has permissions`);
    for (const permission of ROLE_PERMISSIONS[role]) {
      assert.ok(
        PERMISSION_DEFINITIONS.some((p) => p.key === permission),
        `${permission} is a defined permission`
      );
    }
  }
});

test('requireRoles allows a listed role and denies others with 403', () => {
  const guard = requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN);
  assert.equal(run(guard, { role: 'admin' }), null);
  assert.equal(run(guard, { role: 'super_admin' }), null);
  const denied = run(guard, { role: 'member' });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.code, 'ROLE_FORBIDDEN');
});

test('requireRoles rejects unauthenticated requests with 401', () => {
  const err = run(requireRoles(ROLES.ADMIN), undefined);
  assert.equal(err.statusCode, 401);
});

test('requirePermission: super_admin has every permission', () => {
  for (const permission of Object.values(PERMISSIONS)) {
    assert.equal(
      run(requirePermission(permission), { role: 'super_admin' }),
      null,
      `super_admin should have ${permission}`
    );
  }
});

test('requirePermission: member can only create posts', () => {
  assert.equal(
    run(requirePermission(PERMISSIONS.CREATE_POSTS), { role: 'member' }),
    null
  );
  for (const permission of [
    PERMISSIONS.MANAGE_ROLES,
    PERMISSIONS.MANAGE_MEMBERS,
    PERMISSIONS.MODERATE_CONTENT,
    PERMISSIONS.MANAGE_SETTINGS,
    PERMISSIONS.VIEW_AUDIT_LOGS,
  ]) {
    const err = run(requirePermission(permission), { role: 'member' });
    assert.equal(err.statusCode, 403, `member must not have ${permission}`);
    assert.equal(err.code, 'PERMISSION_FORBIDDEN');
  }
});

test('requirePermission: admin lacks manage_roles (super_admin only)', () => {
  const err = run(requirePermission(PERMISSIONS.MANAGE_ROLES), { role: 'admin' });
  assert.equal(err.statusCode, 403);
  assert.equal(
    run(requirePermission(PERMISSIONS.MANAGE_MEMBERS), { role: 'admin' }),
    null
  );
});

test('requirePermission: scoped moderator roles stay in their lane', () => {
  // content_moderator moderates content but does not manage members
  assert.equal(
    run(requirePermission(PERMISSIONS.MODERATE_CONTENT), {
      role: 'content_moderator',
    }),
    null
  );
  assert.equal(
    run(requirePermission(PERMISSIONS.MANAGE_MEMBERS), {
      role: 'content_moderator',
    }).statusCode,
    403
  );
  // community_manager pins announcements but does not moderate content
  assert.equal(
    run(requirePermission(PERMISSIONS.PIN_ANNOUNCEMENTS), {
      role: 'community_manager',
    }),
    null
  );
  assert.equal(
    run(requirePermission(PERMISSIONS.MODERATE_CONTENT), {
      role: 'community_manager',
    }).statusCode,
    403
  );
});

test('requirePermission rejects unauthenticated and unknown roles', () => {
  assert.equal(
    run(requirePermission(PERMISSIONS.CREATE_POSTS), undefined).statusCode,
    401
  );
  assert.equal(
    run(requirePermission(PERMISSIONS.CREATE_POSTS), { role: 'hacker' })
      .statusCode,
    403
  );
});
