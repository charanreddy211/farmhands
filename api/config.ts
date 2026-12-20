const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL;
const defaultApiUrl = process.env.NODE_ENV === 'development'
  ? 'http://localhost:3000/api'
  : 'https://farmhands-73ad.onrender.com/api';

export const API_URL = (configuredApiUrl?.trim() || defaultApiUrl).replace(/\/+$/, '');
// test