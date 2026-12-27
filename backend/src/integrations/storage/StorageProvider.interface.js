/**
 * Provider-independent storage contract for Pathshala CBS.
 * Any storage backend (Google Drive, Cloudinary, future S3/Cloudflare R2)
 * implements these 7 methods so messaging controllers stay decoupled.
 */
export class StorageProviderInterface {
  async uploadFile(_ctx) {
    throw new Error('uploadFile() not implemented');
  }

  async getFileMetadata(_ctx) {
    throw new Error('getFileMetadata() not implemented');
  }

  async getAuthorizedFileAccess(_ctx) {
    throw new Error('getAuthorizedFileAccess() not implemented');
  }

  async shareFile(_ctx) {
    throw new Error('shareFile() not implemented');
  }

  async revokeFileAccess(_ctx) {
    throw new Error('revokeFileAccess() not implemented');
  }

  async deleteFile(_ctx) {
    throw new Error('deleteFile() not implemented');
  }

  async checkStorageAvailability(_ctx) {
    throw new Error('checkStorageAvailability() not implemented');
  }
}
