import { fetchWithTimeout, readResponse } from './http';
import { API_URL } from './config';

export async function revokeSession(): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/auth/logout`, { method: 'POST' });
  await readResponse<{ revoked: true }>(response, 'Could not sign out on the server.');
}
