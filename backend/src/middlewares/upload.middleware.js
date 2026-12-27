import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
  // Images
  'image/jpeg',
  'image/png',
  'image/webp',
  // Videos
  'video/mp4',
  'video/webm',
  // Audio
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  // Documents
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
]);

const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

export const uploadSingleMedia = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: DEFAULT_MAX_FILE_BYTES,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    if (!ALLOWED_MEDIA_MIME_TYPES.has(file.mimetype)) {
      return callback(
        ApiError.badRequest(
          `Unsupported file type: ${file.mimetype}`,
          null,
          'UNSUPPORTED_MIME_TYPE'
        )
      );
    }
    return callback(null, true);
  },
}).single('file');
