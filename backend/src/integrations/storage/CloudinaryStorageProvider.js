import { v2 as cloudinary } from 'cloudinary';
import { ApiError } from '../../utils/ApiError.js';
import { StorageProviderInterface } from './StorageProvider.interface.js';

/**
 * Cloudinary storage — used ONLY for news feed post photos and profile
 * avatar/cover images, served straight from Cloudinary's CDN (never
 * proxied through the Render backend, to protect its bandwidth).
 * Messaging attachments stay on each member's personal Google Drive.
 */
export class CloudinaryStorageProvider extends StorageProviderInterface {
  isConfigured() {
    return Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
    );
  }

  #client() {
    if (!this.isConfigured()) {
      throw ApiError.serviceUnavailable(
        'Cloudinary is not configured on the server. Post photos are unavailable; text posts still work.',
        'CLOUDINARY_NOT_CONFIGURED'
      );
    }
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    return cloudinary;
  }

  async uploadFile({ buffer, folder = 'pathshala-cbs/posts', transformation } = {}) {
    const client = this.#client();
    if (!buffer?.length) throw ApiError.badRequest('Empty file', null, 'EMPTY_FILE');
    const result = await new Promise((resolve, reject) => {
      const stream = client.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
          // Incoming transformation (profile avatar/cover): Cloudinary
          // stores only the resized/cropped version, so a 10 MB phone
          // photo never becomes the stored/served asset.
          ...(transformation ? { transformation } : {}),
        },
        (error, uploaded) => (error ? reject(error) : resolve(uploaded))
      );
      stream.end(buffer);
    }).catch((error) => {
      throw ApiError.serviceUnavailable(
        `Cloudinary upload failed: ${error?.message || 'unknown error'}`,
        'CLOUDINARY_UPLOAD_FAILED'
      );
    });
    return {
      provider: 'cloudinary',
      providerFileId: result.public_id,
      publicId: result.public_id,
      url: result.secure_url,
      mimeType: `image/${result.format}`,
      sizeBytes: result.bytes,
      width: result.width,
      height: result.height,
    };
  }

  async deleteFile({ publicId, providerFileId } = {}) {
    const id = publicId || providerFileId;
    if (!id || !this.isConfigured()) return { skipped: true };
    const result = await this.#client().uploader.destroy(id, { resource_type: 'image' });
    return { deleted: result?.result === 'ok' || result?.result === 'not found' };
  }

  async getFileMetadata({ publicId } = {}) {
    return this.#client().api.resource(publicId, { resource_type: 'image' });
  }

  async getAuthorizedFileAccess({ url } = {}) {
    return { url, isPublic: true };
  }

  async shareFile() {
    return { skipped: true };
  }

  async revokeFileAccess() {
    return { skipped: true };
  }

  async checkStorageAvailability() {
    return { configured: this.isConfigured() };
  }
}

export const cloudinaryProvider = new CloudinaryStorageProvider();
