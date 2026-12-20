import { API_URL } from './requests';
import { fetchWithTimeout, readResponse } from './http';

export type SupportAction = 'report' | 'block';
export type SupportReason = 'unsafe' | 'no_show' | 'wrong_details' | 'inappropriate' | 'other';

export type SupportTicket = {
  id: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
};

export async function submitUserReport(input: {
  reporterId: string;
  reportedUserId?: string | null;
  action: SupportAction;
  reason: SupportReason;
  details?: string;
}): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/support/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  await readResponse<void>(response, 'Could not send your report. Please try again.');
}

export async function createSupportTicket(input: { requesterId: string; subject: string; message: string }): Promise<SupportTicket> {
  const response = await fetchWithTimeout(`${API_URL}/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readResponse<SupportTicket>(response, 'Could not send your support request. Please try again.');
}

export async function fetchSupportTickets(userId: string): Promise<SupportTicket[]> {
  const response = await fetchWithTimeout(`${API_URL}/support/tickets/${encodeURIComponent(userId)}`);
  return readResponse<SupportTicket[]>(response, 'Could not load your support requests. Please try again.');
}
