import { fetchWithTimeout, readResponse as readApiResponse } from './http';
import { API_URL } from './config';
import { registerOfflineMutationHandler, runMutationWithQueue } from './offline-mutation-queue';

export { API_URL };

let idempotencyCounter = 0;

/** Create one key per user action and reuse it when the same action is retried. */
export function createIdempotencyKey(scope: string): string {
  idempotencyCounter = (idempotencyCounter + 1) % 1000000;
  return `${scope}-${Date.now().toString(36)}-${idempotencyCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

function mutationHeaders(idempotencyKey?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
  };
}

async function runQueuedMutation<T>(
  operation: string,
  payload: unknown,
  idempotencyKey: string | undefined,
  action: (key: string) => Promise<T>,
): Promise<T> {
  const key = idempotencyKey ?? createIdempotencyKey(operation);
  return runMutationWithQueue({ operation, payload, idempotencyKey: key, ownerId: getMutationOwner(operation, payload), action });
}

function getMutationOwner(operation: string, payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const value = payload as Record<string, unknown>;
  if (typeof value.farmerId === 'string') return value.farmerId;
  if (typeof value.userId === 'string') return value.userId;
  if (operation === 'request.respond' && typeof value.workerId === 'string') return value.workerId;
  return undefined;
}

export type CreateRequestInput = {
  serviceType?: 'labour' | 'tractor';
  title: string;
  workType: string;
  tractorServiceMode?: 'tractor_driver' | 'driver_only';
  crop: string;
  farmLocationId?: string | null;
  farmLocation?: { address: string; latitude: number; longitude: number; mapLink?: string | null; areaName?: string };
  area: string;
  startDate: string;
  endDate: string;
  peopleNeeded: number;
  payPerDay: number;
  startAt?: string;
  durationHours?: number;
  farmerId: string;
  workerIds: string[];
  imageUrl?: string | null;
};

export type RequestOptions = {
  workTypes: string[];
  crops: string[];
  farms: Array<{ id: string; name: string; address: string; crop: string }>;
};

export async function fetchRequestOptions(farmerId: string): Promise<RequestOptions> {
  const response = await fetchWithTimeout(`${API_URL}/requests/options?farmerId=${encodeURIComponent(farmerId)}`);
  const options = await readApiResponse<RequestOptions>(response, 'Could not load work and crop options. Please try again.');
  if (!Array.isArray(options.workTypes) || !Array.isArray(options.crops) || !Array.isArray(options.farms)) {
    throw new Error('Request options response was invalid.');
  }
  return options;
}

async function rawCreateRequest(input: CreateRequestInput, idempotencyKey: string): Promise<LabourRequest> {
  const response = await fetchWithTimeout(`${API_URL}/requests`, {
    method: 'POST',
    headers: mutationHeaders(idempotencyKey),
    body: JSON.stringify(input),
  });
  return readApiResponse<LabourRequest>(response, 'Could not send the work request. Please try again.');
}

export async function createRequest(input: CreateRequestInput, idempotencyKey?: string): Promise<LabourRequest> {
  return runQueuedMutation('request.create', input, idempotencyKey, (key) => rawCreateRequest(input, key));
}

export type LabourRequest = Omit<CreateRequestInput, 'serviceType' | 'startAt' | 'durationHours' | 'tractorServiceMode'> & {
  id: string;
  serviceType: 'labour' | 'tractor';
  tractorServiceMode: 'tractor_driver' | 'driver_only' | null;
  startAt: string | null;
  durationHours: number | null;
  status: 'open' | 'filled' | 'closed' | 'expired';
  createdAt: string;
  expiresAt: string;
  imageUrl: string | null;
  farmerId: string | null;
  workerIds: string[];
};

export type WorkerRequestBucket = 'new' | 'accepted' | 'past';
export type RequestDeclineReason =
  | 'already_booked'
  | 'too_far'
  | 'pay_too_low'
  | 'not_available'
  | 'tractor_needs_repair'
  | 'field_not_suitable';
export type WorkerRequest = {
  request: Pick<LabourRequest, 'id' | 'title' | 'workType' | 'crop' | 'area' | 'startDate' | 'endDate' | 'peopleNeeded' | 'payPerDay' | 'status' | 'serviceType' | 'startAt' | 'durationHours' | 'tractorServiceMode'>;
  responseStatus: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  distanceKm: number | null;
  distanceIsApproximate?: boolean;
  declineReason: RequestDeclineReason | null;
  maxAcceptingPeople: number;
  respondedAt: string | null;
  bookingStatus: 'confirmed' | 'cancelled' | 'completed' | null;
  tractorProgress: TractorBookingProgress | null;
  reviewReminderDue: boolean;
  expiresAt: string;
  farmer: { id: string; name: string; profileImageUrl: string | null; phone?: string | null } | null;
};

export type BookingBucket = 'upcoming' | 'pending' | 'past';
export type BookingCancellationReason =
  | 'plans_changed'
  | 'found_another_worker'
  | 'dates_changed'
  | 'field_not_ready'
  | 'tractor_broke_down'
  | 'emergency'
  | 'booked_by_mistake'
  | 'other';
export type TractorBookingProgress = 'accepted' | 'on_the_way' | 'arrived' | 'working' | 'done';
export type BookingListItem = {
  type: 'booking' | 'request' | 'expired';
  request: Pick<LabourRequest, 'id' | 'title' | 'workType' | 'crop' | 'area' | 'farmLocationId' | 'startDate' | 'endDate' | 'peopleNeeded' | 'payPerDay' | 'status' | 'expiresAt' | 'serviceType' | 'tractorServiceMode' | 'startAt' | 'durationHours'> & {
    confirmedPeople?: number;
    pendingInvitations?: number;
  };
  booking?: {
    requestId: string;
    workerId: string;
    status: 'confirmed' | 'cancelled' | 'completed';
    peopleCount?: number;
    tractorProgress: TractorBookingProgress | null;
    tractorProgressUpdatedAt?: string | null;
    confirmedAt: string;
    cancellationReason: BookingCancellationReason | null;
    cancelledAt: string | null;
  };
  responseStatus: 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled';
  declineReason?: RequestDeclineReason | null;
  expiresAt?: string;
  worker: { id: string; name: string; profileImageUrl: string | null; area: string; phone?: string | null } | null;
  farmer: { id: string; name: string; profileImageUrl: string | null; area: string; phone?: string | null } | null;
};

export type BookingDetails = {
  request: BookingListItem['request'];
  booking: NonNullable<BookingListItem['booking']>;
  worker: NonNullable<BookingListItem['worker']> & { phone: string | null };
  farmer: NonNullable<BookingListItem['farmer']> & { phone: string | null; farmMapLink: string | null };
  tractorLiveLocation: {
    trackingActive: boolean;
    driverLocation: { latitude: number; longitude: number; updatedAt: string } | null;
    farmLocation: { latitude: number; longitude: number } | null;
    routePolyline: string | null;
    routeDistanceKm: number | null;
    routeDurationSeconds: number | null;
  } | null;
};

export type BookingMessage = {
  id: string;
  senderId: string;
  senderName: string;
  message: string;
  createdAt: string;
};

if (process.env.NODE_ENV !== 'production') {
  console.info('[Farmhands] API base URL:', API_URL);
}

export async function fetchWorkerRequests(workerId: string, bucket: WorkerRequestBucket): Promise<WorkerRequest[]> {
  const response = await fetchWithTimeout(
    `${API_URL}/requests/worker/${encodeURIComponent(workerId)}?bucket=${bucket}`,
  );
  return readApiResponse<WorkerRequest[]>(response, 'Could not load work requests. Please try again.');
}

async function rawRespondToRequest(
  requestId: string,
  workerId: string,
  status: 'accepted' | 'declined',
  declineReason: RequestDeclineReason | undefined,
  idempotencyKey: string,
): Promise<{ requestId: string; workerId: string; status: string }> {
  const response = await fetchWithTimeout(`${API_URL}/requests/${encodeURIComponent(requestId)}/respond`, {
    method: 'POST',
    headers: mutationHeaders(idempotencyKey),
    body: JSON.stringify({ workerId, status, declineReason }),
  });
  return readApiResponse<{ requestId: string; workerId: string; status: string }>(response, 'Could not save your response. Please try again.');
}

export async function respondToRequest(
  requestId: string,
  workerId: string,
  status: 'accepted' | 'declined',
  declineReason?: RequestDeclineReason,
  idempotencyKey?: string,
): Promise<{ requestId: string; workerId: string; status: string }> {
  const payload = { requestId, workerId, status, declineReason };
  return runQueuedMutation('request.respond', payload, idempotencyKey, (key) =>
    rawRespondToRequest(requestId, workerId, status, declineReason, key),
  );
}

export async function fetchBookings(userId: string, role: 'farmer' | 'labour', bucket: BookingBucket): Promise<BookingListItem[]> {
  const response = await fetchWithTimeout(
    `${API_URL}/requests/bookings/${encodeURIComponent(userId)}?role=${role}&bucket=${bucket}`,
  );
  const bookings = await readApiResponse<BookingListItem[]>(response, 'Could not load bookings. Please try again.');
  if (!Array.isArray(bookings)) {
    throw new Error('Bookings response was invalid. Please refresh and try again.');
  }
  return bookings;
}

export async function fetchBookingDetails(requestId: string, workerId: string, userId: string): Promise<BookingDetails> {
  const response = await fetchWithTimeout(
    `${API_URL}/requests/bookings/${encodeURIComponent(requestId)}/${encodeURIComponent(workerId)}?userId=${encodeURIComponent(userId)}`,
  );
  return readApiResponse<BookingDetails>(response, 'Could not load booking details. Please try again.');
}

export async function fetchBookingMessages(requestId: string, workerId: string, userId: string): Promise<BookingMessage[]> {
  const response = await fetchWithTimeout(
    `${API_URL}/requests/bookings/${encodeURIComponent(requestId)}/${encodeURIComponent(workerId)}/messages?userId=${encodeURIComponent(userId)}`,
  );
  const messages = await readApiResponse<BookingMessage[]>(response, 'Could not load booking messages. Please try again.');
  if (!Array.isArray(messages)) throw new Error('Booking messages response was invalid.');
  return messages;
}

async function rawSendBookingMessage(requestId: string, workerId: string, userId: string, message: string, idempotencyKey: string): Promise<BookingMessage> {
  const response = await fetchWithTimeout(
    `${API_URL}/requests/bookings/${encodeURIComponent(requestId)}/${encodeURIComponent(workerId)}/messages`,
    {
      method: 'POST',
      headers: mutationHeaders(idempotencyKey),
      body: JSON.stringify({ userId, message }),
    },
  );
  return readApiResponse<BookingMessage>(response, 'Could not send your message. Please try again.');
}

export async function sendBookingMessage(requestId: string, workerId: string, userId: string, message: string, idempotencyKey?: string): Promise<BookingMessage> {
  const payload = { requestId, workerId, userId, message };
  return runQueuedMutation('booking.message', payload, idempotencyKey, (key) =>
    rawSendBookingMessage(requestId, workerId, userId, message, key),
  );
}

async function rawCancelBooking(
  requestId: string,
  workerId: string,
  userId: string,
  reason: BookingCancellationReason,
  idempotencyKey: string,
): Promise<void> {
  const response = await fetchWithTimeout(
    `${API_URL}/requests/bookings/${encodeURIComponent(requestId)}/${encodeURIComponent(workerId)}/cancel`,
    {
      method: 'POST',
      headers: mutationHeaders(idempotencyKey),
      body: JSON.stringify({ userId, reason }),
    },
  );
  await readApiResponse<{ requestId: string; workerId: string; status: string }>(response, 'Could not cancel this booking. Please try again.');
}

export async function cancelBooking(
  requestId: string,
  workerId: string,
  userId: string,
  reason: BookingCancellationReason,
  idempotencyKey?: string,
): Promise<void> {
  const payload = { requestId, workerId, userId, reason };
  return runQueuedMutation('booking.cancel', payload, idempotencyKey, (key) =>
    rawCancelBooking(requestId, workerId, userId, reason, key),
  );
}

async function rawUpdateTractorBookingProgress(
  requestId: string,
  workerId: string,
  userId: string,
  progress: TractorBookingProgress,
  idempotencyKey: string,
): Promise<{ requestId: string; workerId: string; status: 'confirmed' | 'completed'; tractorProgress: TractorBookingProgress }> {
  const response = await fetchWithTimeout(
    `${API_URL}/requests/bookings/${encodeURIComponent(requestId)}/${encodeURIComponent(workerId)}/progress`,
    {
      method: 'POST',
      headers: mutationHeaders(idempotencyKey),
      body: JSON.stringify({ userId, progress }),
    },
  );
  return readApiResponse(
    response,
    'Could not update the tractor booking. Please try again.',
  );
}

export async function updateTractorBookingProgress(
  requestId: string,
  workerId: string,
  userId: string,
  progress: TractorBookingProgress,
  idempotencyKey?: string,
): Promise<{ requestId: string; workerId: string; status: 'confirmed' | 'completed'; tractorProgress: TractorBookingProgress }> {
  const payload = { requestId, workerId, userId, progress };
  return runQueuedMutation('tractor.progress', payload, idempotencyKey, (key) =>
    rawUpdateTractorBookingProgress(requestId, workerId, userId, progress, key),
  );
}

async function rawCancelRequest(
  requestId: string,
  userId: string,
  reason: BookingCancellationReason | undefined,
  idempotencyKey: string,
): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/requests/${encodeURIComponent(requestId)}/cancel`, {
    method: 'POST',
    headers: mutationHeaders(idempotencyKey),
    body: JSON.stringify({ userId, reason }),
  });
  await readApiResponse<{ requestId: string; status: string }>(response, 'Could not cancel this request. Please try again.');
}

export async function cancelRequest(
  requestId: string,
  userId: string,
  reason?: BookingCancellationReason,
  idempotencyKey?: string,
): Promise<void> {
  const payload = { requestId, userId, reason };
  return runQueuedMutation('request.cancel', payload, idempotencyKey, (key) =>
    rawCancelRequest(requestId, userId, reason, key),
  );
}

registerOfflineMutationHandler('request.create', (payload, key) =>
  rawCreateRequest(payload as CreateRequestInput, key),
);
registerOfflineMutationHandler('request.respond', (payload, key) => {
  const value = payload as { requestId: string; workerId: string; status: 'accepted' | 'declined'; declineReason?: RequestDeclineReason };
  return rawRespondToRequest(value.requestId, value.workerId, value.status, value.declineReason, key);
});
registerOfflineMutationHandler('booking.message', (payload, key) => {
  const value = payload as { requestId: string; workerId: string; userId: string; message: string };
  return rawSendBookingMessage(value.requestId, value.workerId, value.userId, value.message, key);
});
registerOfflineMutationHandler('booking.cancel', (payload, key) => {
  const value = payload as { requestId: string; workerId: string; userId: string; reason: BookingCancellationReason };
  return rawCancelBooking(value.requestId, value.workerId, value.userId, value.reason, key);
});
registerOfflineMutationHandler('tractor.progress', (payload, key) => {
  const value = payload as { requestId: string; workerId: string; userId: string; progress: TractorBookingProgress };
  return rawUpdateTractorBookingProgress(value.requestId, value.workerId, value.userId, value.progress, key);
});
registerOfflineMutationHandler('request.cancel', (payload, key) => {
  const value = payload as { requestId: string; userId: string; reason?: BookingCancellationReason };
  return rawCancelRequest(value.requestId, value.userId, value.reason, key);
});

