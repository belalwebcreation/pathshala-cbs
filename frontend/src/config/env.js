export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  socketUrl: import.meta.env.VITE_SOCKET_URL || '',
  googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID || '',
  facebookAppId: import.meta.env.VITE_FACEBOOK_APP_ID || '',
  appName: import.meta.env.VITE_APP_NAME || 'পাঠশালা CBS',
  appNameEn: import.meta.env.VITE_APP_NAME_EN || 'Pathshala CBS',
  defaultLang: 'en', // English by default for new visitors; saved choice wins
};
