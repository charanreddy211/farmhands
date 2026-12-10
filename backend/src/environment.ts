export const USE_LOCAL_SERVICES: boolean = true;

const LOCAL_API_URL = 'http://localhost:3000/api';
const RENDER_API_URL = 'https://farmhands-73ad.onrender.com/api';

export const API_URL = USE_LOCAL_SERVICES ? LOCAL_API_URL : RENDER_API_URL;
