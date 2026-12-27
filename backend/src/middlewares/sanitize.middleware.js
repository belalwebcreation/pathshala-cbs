import { ApiError } from '../utils/ApiError.js';

function hasDangerousKeys(obj) {
  if (!obj || typeof obj !== 'object') return false;
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) {
      return true;
    }
    if (hasDangerousKeys(obj[key])) {
      return true;
    }
  }
  return false;
}

/**
 * Rejects MongoDB operator injection attempts (`$ne`, `$where`, dotted keys)
 * in request bodies, params, and query objects.
 */
export function sanitizeRequest(req, _res, next) {
  if (
    hasDangerousKeys(req.body) ||
    hasDangerousKeys(req.params) ||
    hasDangerousKeys(req.query)
  ) {
    return next(
      ApiError.badRequest(
        'Invalid input keys detected in request payload',
        null,
        'INVALID_INPUT_KEYS'
      )
    );
  }
  return next();
}
