import { API_URL, createIdempotencyKey } from './requests';
import { fetchWithTimeout, readResponse } from './http';
import { registerOfflineMutationHandler, runMutationWithQueue } from './offline-mutation-queue';

export type SupportAction = 'report' | 'block';
export type SupportReason = 'unsafe' | 'no_show' | 'wrong_details' | 'inappropriate' | 'other';

export type SupportTicket = {
  id: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
};

async function rawSubmitUserReport(input: {
  reporterId: string;
  reportedUserId?: string | null;
  action: SupportAction;
  reason: SupportReason;
  details?: string;
}, idempotencyKey: string): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/support/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
  await readResponse<void>(response, 'Could not send your report. Please try again.');
}

export async function submitUserReport(input: {
  reporterId: string;
  reportedUserId?: string | null;
  action: SupportAction;
  reason: SupportReason;
  details?: string;
}): Promise<void> {
  const key = createIdempotencyKey('support-report.create');
  return runMutationWithQueue({
    operation: 'support-report.create',
    payload: input,
    idempotencyKey: key,
    ownerId: input.reporterId,
    action: (retryKey) => rawSubmitUserReport(input, retryKey),
  });
}

async function rawCreateSupportTicket(input: { requesterId: string; subject: string; message: string }, idempotencyKey: string): Promise<SupportTicket> {
  const response = await fetchWithTimeout(`${API_URL}/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
  return readResponse<SupportTicket>(response, 'Could not send your support request. Please try again.');
}

export async function createSupportTicket(input: { requesterId: string; subject: string; message: string }): Promise<SupportTicket> {
  const key = createIdempotencyKey('support-ticket.create');
  return runMutationWithQueue({
    operation: 'support-ticket.create',
    payload: input,
    idempotencyKey: key,
    ownerId: input.requesterId,
    action: (retryKey) => rawCreateSupportTicket(input, retryKey),
  });
}

export async function fetchSupportTickets(userId: string): Promise<SupportTicket[]> {
  const response = await fetchWithTimeout(`${API_URL}/support/tickets/${encodeURIComponent(userId)}`);
  return readResponse<SupportTicket[]>(response, 'Could not load your support requests. Please try again.');
}

registerOfflineMutationHandler('support-report.create', (payload, key) =>
  rawSubmitUserReport(payload as Parameters<typeof submitUserReport>[0], key),
);
registerOfflineMutationHandler('support-ticket.create', (payload, key) =>
  rawCreateSupportTicket(payload as Parameters<typeof createSupportTicket>[0], key),
);
