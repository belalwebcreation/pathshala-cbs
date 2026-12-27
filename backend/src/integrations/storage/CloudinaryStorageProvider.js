import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { StorageProviderInterface } from './StorageProvider.interface.js';

/**
 * Optional alternative storage provider adapter (Cloudinary).
 * Used ONLY when configured by admins and explicitly permitted by the user.
 */
export class CloudinaryStorageProvider extends StorageProviderInterface {
  isConfigured() {
    return Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
    );
  }

  async uploadFile() {
    if (!this.isConfigured()) {
      throw ApiError.internal(
        'Cloudinary alternative storage is not configured',
        'CLOUDINARY_NOT_CONFIGURED'
      );
    }
    throw ApiError.internal(
      `Cloudinary signed upload adapter placeholder (${env.NODE_ENV}) — configure Cloudinary credentials before enabling fallback`,
      'CLOUDINARY_ADAPTER_PENDING'
    );
  }

  async getFileMetadata() {
    throw ApiError.internal('Cloudinary adapter not active');
  }

  async getAuthorizedFileAccess() {
    throw ApiError.internal('Cloudinary adapter not active');
  }

  async shareFile() {
    return { skipped: true };
  }

  async revokeFileAccess() {
    return { skipped: true };
  }

  async deleteFile() {
    throw ApiError.internal('Cloudinary adapter not active');
  }

  async checkStorageAvailability() {
    return { configured: this.isConfigured() };
  }
}
