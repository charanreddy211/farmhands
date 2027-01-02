import { API_URL } from './config';
import { fetchWithTimeout, readResponse } from './http';

export type SprayLocation = { address: string; latitude: number; longitude: number; areaName?: string };
export type SprayServiceType = 'drone' | 'petrolPump';
export type SprayServiceRates = Partial<Record<SprayServiceType, number>>;
export function sprayServiceName(type?: SprayServiceType): string | undefined {
  return type === 'drone' ? 'Drone' : type === 'petrolPump' ? 'Petrol pump' : undefined;
}
export type SprayOperator = {
  id: string;
  name: string;
  area: string;
  serviceRadiusKm: number;
  ratePerAcre: number;
  serviceRates?: SprayServiceRates;
  rating: number | null;
  reviewCount: number;
  equipment: string;
  available: boolean;
};
export type SpraySlot = { id: string; startAt: string; endAt: string; available: boolean };
export type SprayBookingInput = {
  operatorId: string;
  slotId: string;
  durationMinutes?: number;
  serviceType?: SprayServiceType;
  expectedRatePerAcre?: number;
  areaAcres: number;
  location: SprayLocation;
  crop: string;
  notes?: string;
};
export type SprayBookingStatus = 'pending' | 'confirmed' | 'declined' | 'expired' | 'cancelled';
export type SprayBooking = {
  id: string;
  operatorId: string;
  farmerId?: string;
  farmerName?: string;
  farmerPhone?: string | null;
  operatorPhone?: string | null;
  operatorName?: string | null;
  startAt: string;
  endAt: string;
  areaAcres: number;
  status: SprayBookingStatus;
  expiresAt?: string | null;
  location: SprayLocation;
  crop: string;
  notes?: string;
  ratePerAcre?: number;
  serviceType?: SprayServiceType;
};
export type SprayOperatorInput = Pick<SprayOperator, 'serviceRadiusKm' | 'ratePerAcre' | 'equipment' | 'available'> & {
  serviceRates?: SprayServiceRates;
  /** Compatibility with older API versions. The server uses the account location. */
  area?: string;
};
export type SprayOperatorHomeData = { profile: SprayOperator | null; bookings: SprayBooking[] };

export async function fetchSprayOperators(location?: SprayLocation | null, radiusKm?: number, date?: string, signal?: AbortSignal) {
  const query = new URLSearchParams();
  if (location) {
    query.set('latitude', String(location.latitude));
    query.set('longitude', String(location.longitude));
  }
  if (radiusKm !== undefined) query.set('radiusKm', String(radiusKm));
  if (date) query.set('date', date);
  const response = await fetchWithTimeout(`${API_URL}/spray/operators${query.toString() ? `?${query}` : ''}`, { signal });
  return readResponse<{ operators: SprayOperator[] }>(response, 'Could not load spray operators.');
}

export async function fetchSprayOperator(id: string, signal?: AbortSignal) {
  const response = await fetchWithTimeout(`${API_URL}/spray/operators/${encodeURIComponent(id)}`, { signal });
  return readResponse<SprayOperator>(response, 'Could not load this operator.');
}

export async function fetchSpraySlots(id: string, date: string, signal?: AbortSignal, durationMinutes?: number) {
  const query = new URLSearchParams({ date });
  if (durationMinutes !== undefined) query.set('durationMinutes', String(durationMinutes));
  const response = await fetchWithTimeout(`${API_URL}/spray/operators/${encodeURIComponent(id)}/slots?${query}`, { signal });
  return readResponse<{ slots: SpraySlot[] }>(response, 'Could not load available times.');
}

export async function createSprayBooking(input: SprayBookingInput, idempotencyKey: string) {
  const response = await fetchWithTimeout(`${API_URL}/spray/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
  return readResponse<SprayBooking>(response, 'Could not send your spray request.');
}

export async function fetchSprayOperatorProfile(signal?: AbortSignal) {
  const response = await fetchWithTimeout(`${API_URL}/spray/operator-profile`, { signal });
  return (await readResponse<SprayOperator | null | undefined>(response, 'Could not load your spray profile.')) ?? null;
}

export async function saveSprayOperatorProfile(input: SprayOperatorInput, idempotencyKey: string) {
  const response = await fetchWithTimeout(`${API_URL}/spray/operator-profile`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
  return readResponse<SprayOperator>(response, 'Could not save your spray profile.');
}

export async function fetchSprayOperatorHome(signal?: AbortSignal) {
  const response = await fetchWithTimeout(`${API_URL}/spray/operator-home`, { signal });
  return readResponse<SprayOperatorHomeData>(response, 'Could not load your spray dashboard.');
}

export async function fetchFarmerSprayBookings(signal?: AbortSignal) {
  const response = await fetchWithTimeout(`${API_URL}/spray/bookings`, { signal });
  return readResponse<{ bookings: SprayBooking[] }>(response, 'Could not load your spray bookings.');
}

export async function cancelSprayBooking(id: string, idempotencyKey: string) {
  const response = await fetchWithTimeout(`${API_URL}/spray/bookings/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return readResponse<SprayBooking>(response, 'Could not cancel this spray booking.');
}

export async function respondToSprayBooking(id: string, status: 'accepted' | 'declined', idempotencyKey: string) {
  const response = await fetchWithTimeout(`${API_URL}/spray/bookings/${encodeURIComponent(id)}/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ status }),
  });
  return readResponse<SprayBooking>(response, 'Could not save your response.');
}
