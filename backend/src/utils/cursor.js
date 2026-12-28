import { ApiError } from './ApiError.js';

/**
 * Opaque keyset (cursor) pagination helpers.
 *
 * A cursor is base64url(JSON { v: 1, k: [sortKeyValues...] }) where the
 * values are the last returned row's sort keys, in sort order. Clients
 * must treat it as opaque and pass it back unchanged.
 */
export function encodeCursor(keyValues) {
  return Buffer.from(JSON.stringify({ v: 1, k: keyValues }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor, expectedLength) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
  }
  if (
    !parsed ||
    parsed.v !== 1 ||
    !Array.isArray(parsed.k) ||
    parsed.k.length !== expectedLength ||
    parsed.k.some((v) => v === null || v === undefined || typeof v === 'object')
  ) {
    throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
  }
  return parsed.k;
}

/**
 * Mongo condition for "rows strictly after the cursor" for an all-descending
 * sort. `fields` are sort field names in order, `values` the cursor values
 * (already converted to Mongo-comparable types: Date, ObjectId, number...).
 * Example fields [isPinned, createdAt, _id], values [true, date, id] ->
 *   { $or: [
 *     { isPinned: { $lt: true } },
 *     { isPinned: true, createdAt: { $lt: date } },
 *     { isPinned: true, createdAt: date, _id: { $lt: id } },
 *   ] }
 */
export function keysetCondition(fields, values) {
  const branches = fields.map((field, i) => {
    const branch = {};
    for (let j = 0; j < i; j += 1) branch[fields[j]] = values[j];
    branch[field] = { $lt: values[i] };
    return branch;
  });
  return { $or: branches };
}
