import { ROLE_PERMISSIONS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';

export function requireRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        ApiError.forbidden('You do not have the required role for this action', 'ROLE_FORBIDDEN')
      );
    }
    return next();
  };
}

export function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required'));
    }
    const granted = ROLE_PERMISSIONS[req.user.role] || [];
    if (!granted.includes(permission)) {
      return next(
        ApiError.forbidden(
          `Missing required permission: ${permission}`,
          'PERMISSION_FORBIDDEN'
        )
      );
    }
    return next();
  };
}
