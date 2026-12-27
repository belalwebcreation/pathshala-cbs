import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();
const { requireRoles } = await import('../src/middlewares/rbac.middleware.js');
const { ADMIN_ROLES, ROLES } = await import('../src/constants/index.js');

function run(mw, user) {
  let r = 'not-called';
  mw({ user }, {}, (e) => { r = e || null; });
  return r;
}

test('members directory: admin roles allowed, member 403', () => {
  const guard = requireRoles(...ADMIN_ROLES);
  for (const role of ADMIN_ROLES) assert.equal(run(guard, { role }), null, role);
  assert.equal(run(guard, { role: 'member' }).statusCode, 403);
  assert.equal(run(guard, undefined).statusCode, 401);
});

test('users directory route is admin-guarded, profile stays public', () => {
  const src = readFileSync(new URL('../src/routes/users.routes.js', import.meta.url), 'utf8');
  assert.match(src, /router\.get\(\s*'\/',\s*requireAuth,\s*requireRoles\(\.\.\.ADMIN_ROLES\)/);
  assert.match(src, /router\.get\(\s*'\/:id',\s*optionalAuth/);
});

test('role change route is super_admin only', () => {
  const src = readFileSync(new URL('../src/routes/admin.routes.js', import.meta.url), 'utf8');
  assert.match(src, /'\/members\/:id\/role',\s*requireRoles\(ROLES\.SUPER_ADMIN\)/);
  const guard = requireRoles(ROLES.SUPER_ADMIN);
  assert.equal(run(guard, { role: 'super_admin' }), null);
  assert.equal(run(guard, { role: 'admin' }).statusCode, 403);
});

test('last super_admin cannot be demoted (service guard present)', () => {
  const src = readFileSync(new URL('../src/services/admin.service.js', import.meta.url), 'utf8');
  assert.match(src, /LAST_SUPER_ADMIN/);
  assert.match(src, /Only a super admin can change roles/);
  assert.match(src, /You cannot change your own role/);
});
