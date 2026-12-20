import { fetchWithTimeout, readResponse } from './http';
import { API_URL } from './requests';

export async function registerExpoPushToken(userId: string, token: string): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/notifications/${encodeURIComponent(userId)}/push-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  await readResponse<{ registered: true }>(response, 'Could not register push notifications.');
}

export async function unregisterExpoPushToken(userId: string, token: string): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/notifications/${encodeURIComponent(userId)}/push-token`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  await readResponse<{ deleted: true }>(response, 'Could not unregister push notifications.');
}
