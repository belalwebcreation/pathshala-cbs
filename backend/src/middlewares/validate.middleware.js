import { ApiError } from '../utils/ApiError.js';

export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(
        ApiError.badRequest('Validation failed', details, 'VALIDATION_ERROR')
      );
    }
    // Express 5 defines req.query as a getter-only property, so a plain
    // assignment throws "Cannot set property query ... only a getter"
    // and every query-validated route 500s (admin analytics included).
    // Redefine the property instead of assigning to it.
    Object.defineProperty(req, source, {
      value: parsed.data,
      writable: true,
      configurable: true,
      enumerable: true,
    });
    return next();
  };
}
