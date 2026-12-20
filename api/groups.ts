import { API_URL } from './requests';
import { fetchWithTimeout, readResponse as readApiResponse } from './http';

export type LabourGroup = {
  leaderId: string;
  name: string;
  memberNames: string[];
  availableMemberNames: string[];
  workAsGroup: boolean;
  size: number;
  updatedAt: string;
};

export async function fetchLabourGroup(leaderId: string): Promise<LabourGroup | null> {
  const response = await fetchWithTimeout(`${API_URL}/groups/${encodeURIComponent(leaderId)}`);
  return readApiResponse<LabourGroup | null>(response, 'Could not load your work group. Please try again.');
}

export async function fetchSuggestedLabourGroupName(leaderId: string): Promise<string> {
  const response = await fetchWithTimeout(`${API_URL}/groups/${encodeURIComponent(leaderId)}/suggested-name`);
  const result = await readApiResponse<{ name: string }>(response, 'Could not suggest a unique group name.');
  return result.name;
}

export async function saveLabourGroup(leaderId: string, input: Pick<LabourGroup, 'name' | 'memberNames' | 'availableMemberNames' | 'workAsGroup'>): Promise<LabourGroup> {
  const response = await fetchWithTimeout(`${API_URL}/groups/${encodeURIComponent(leaderId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readApiResponse<LabourGroup>(response, 'Could not save your work group. Please try again.');
}
