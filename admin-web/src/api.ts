const configuredUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/$/, '');
const baseUrl = configuredUrl || (import.meta.env.DEV ? 'http://localhost:3000/api' : '');

let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!baseUrl) throw new ApiError(0, 'Set VITE_API_URL to connect to the admin API.');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (options.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  try {
    const response = await fetch(`${baseUrl}${path}`, { ...options, headers, signal: controller.signal });
    if (!response.ok) {
      if (response.status === 401) throw new ApiError(401, 'Your session has ended. Sign in again.');
      if (response.status === 403) throw new ApiError(403, 'Your staff role cannot access this area.');
      throw new ApiError(response.status, 'The server could not complete this request. Try again.');
    }
    if (response.status === 204) return undefined as T;
    const body = await response.text();
    if (!body.trim()) return undefined as T;
    try { return JSON.parse(body) as T; }
    catch { throw new ApiError(response.status, 'The server returned an unexpected response.'); }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'Cannot reach the admin API. Check the connection and try again.');
  } finally {
    window.clearTimeout(timeout);
  }
}
