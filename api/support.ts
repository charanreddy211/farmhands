import { API_URL } from './requests';
import { readResponse } from './http';

export type SupportAction = 'report' | 'block';
export type SupportReason = 'unsafe' | 'no_show' | 'wrong_details' | 'inappropriate' | 'other';

export async function submitUserReport(input: {
  reporterId: string;
  reportedUserId?: string | null;
  action: SupportAction;
  reason: SupportReason;
  details?: string;
}): Promise<void> {
  const response = await fetch(`${API_URL}/support/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  await readResponse<void>(response, 'Could not send your report. Please try again.');
}
