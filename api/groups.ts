import { API_URL } from './requests';
import { readResponse as readApiResponse } from './http';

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
  const response = await fetch(`${API_URL}/groups/${encodeURIComponent(leaderId)}`);
  return readApiResponse<LabourGroup | null>(response, 'Could not load your work group. Please try again.');
}

export async function saveLabourGroup(leaderId: string, input: Pick<LabourGroup, 'name' | 'memberNames' | 'availableMemberNames' | 'workAsGroup'>): Promise<LabourGroup> {
  const response = await fetch(`${API_URL}/groups/${encodeURIComponent(leaderId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readApiResponse<LabourGroup>(response, 'Could not save your work group. Please try again.');
}
