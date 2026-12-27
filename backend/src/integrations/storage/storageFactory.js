import { ApiError } from '../../utils/ApiError.js';
import { CloudinaryStorageProvider } from './CloudinaryStorageProvider.js';
import { GoogleDriveStorageProvider } from './GoogleDriveStorageProvider.js';

const providers = {
  google_drive: new GoogleDriveStorageProvider(),
  cloudinary: new CloudinaryStorageProvider(),
};

export function getStorageProvider(name = 'google_drive') {
  const provider = providers[name];
  if (!provider) {
    throw ApiError.badRequest(`Unsupported storage provider: ${name}`, null, 'UNSUPPORTED_PROVIDER');
  }
  return provider;
}

export function listSupportedProviders() {
  return [
    {
      id: 'google_drive',
      name: 'Personal Google Drive',
      isPrimary: true,
      requiresUserConnection: true,
      scope: 'https://www.googleapis.com/auth/drive.file',
    },
    {
      id: 'cloudinary',
      name: 'Cloudinary (Optional Fallback)',
      isPrimary: false,
      requiresUserConnection: false,
      configured: providers.cloudinary.isConfigured(),
    },
  ];
}
