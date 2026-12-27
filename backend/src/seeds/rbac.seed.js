import { connectDatabase, disconnectDatabase } from '../config/db.js';
import {
  ALL_ROLES,
  PERMISSION_DEFINITIONS,
  ROLE_DEFINITIONS,
  ROLE_PERMISSIONS,
} from '../constants/index.js';
import { Permission } from '../models/Permission.js';
import { Role } from '../models/Role.js';
import { logger } from '../utils/logger.js';

export async function seedRolesAndPermissions() {
  if (ROLE_DEFINITIONS.length !== 6 || ALL_ROLES.length !== 6) {
    throw new Error('RBAC must define exactly 6 roles');
  }
  for (const permission of PERMISSION_DEFINITIONS) {
    await Permission.updateOne({ key: permission.key }, { $set: permission }, { upsert: true });
  }
  for (const role of ROLE_DEFINITIONS) {
    await Role.updateOne(
      { key: role.key },
      { $set: { ...role, permissions: ROLE_PERMISSIONS[role.key] || [], isSystem: true } },
      { upsert: true }
    );
  }
  return { roles: ROLE_DEFINITIONS.length, permissions: PERMISSION_DEFINITIONS.length };
}

const isDirectRun = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isDirectRun) {
  connectDatabase()
    .then(seedRolesAndPermissions)
    .then(async (result) => {
      logger.info(`RBAC seed complete: ${result.roles} roles, ${result.permissions} permissions`);
      await disconnectDatabase();
    })
    .catch(async (error) => {
      logger.error('RBAC seed failed:', error);
      await disconnectDatabase().catch(() => {});
      process.exit(1);
    });
}
