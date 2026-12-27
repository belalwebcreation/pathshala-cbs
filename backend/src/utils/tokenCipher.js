import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ApiError } from './ApiError.js';

const ALGORITHM = 'aes-256-gcm';

function getKeyBuffer() {
  const hex = env.TOKEN_ENCRYPTION_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw ApiError.internal(
      'TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes) to store OAuth tokens safely',
      'ENCRYPTION_KEY_MISSING'
    );
  }
  return Buffer.from(hex, 'hex');
}

/**
 * Encrypts sensitive OAuth credentials at rest using AES-256-GCM.
 * Format: `<ivHex>:<authTagHex>:<ciphertextHex>`
 */
export function encryptSecret(plaintext) {
  if (!plaintext) return '';
  const key = getKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload) {
  if (!payload) return '';
  const parts = String(payload).split(':');
  if (parts.length !== 3) {
    throw ApiError.internal('Malformed encrypted credential payload', 'DECRYPT_FAILED');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getKeyBuffer();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
