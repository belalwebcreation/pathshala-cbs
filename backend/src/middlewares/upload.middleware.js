import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
  // Images
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  // Videos
  'video/mp4',
  'video/webm',
  // Audio
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/x-m4a',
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

export const POST_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp',
  'image/gif', 'image/gif']);

/** News feed post photos: max 4 images, 10 MB each (Cloudinary). */
export const uploadPostImages = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 4 },
  fileFilter(_req, file, callback) {
    if (!POST_IMAGE_MIME_TYPES.has(file.mimetype)) {
      return callback(
        ApiError.badRequest(`Unsupported image type: ${file.mimetype}`, null, 'UNSUPPORTED_MIME_TYPE')
      );
    }
    return callback(null, true);
  },
}).array('images', 4);

/**
 * Profile avatar/cover: one image, max 5 MB (Cloudinary resizes it on
 * upload). Accepts any single file field name ('file', 'image',
 * 'avatar', 'cover') so clients are not coupled to one name; the
 * target slot comes from the `kind` body field (avatar|cover).
 */
export const uploadProfileImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, callback) {
    if (!POST_IMAGE_MIME_TYPES.has(file.mimetype)) {
      return callback(
        ApiError.badRequest(`Unsupported image type: ${file.mimetype}`, null, 'UNSUPPORTED_MIME_TYPE')
      );
    }
    return callback(null, true);
  },
}).any();
