import { API_URL, createIdempotencyKey } from './requests';
import { fetchWithTimeout, readResponse as readApiResponse } from './http';
import { registerOfflineMutationHandler, runMutationWithQueue } from './offline-mutation-queue';

export type WorkerProfile = {
  id: string;
  name: string;
  groupName?: string | null;
  groupSize?: number;
  area: string;
  skills: string[];
  dailyRate: number | null;
  travelRadius: number | null;
  distanceKm: number | null;
  distanceIsApproximate?: boolean;
  available: boolean;
  availableDates: string[];
  nextAvailableDate?: string | null;
  nextAvailableTime?: string | null;
  currentJobInProgress?: boolean;
  nextFreeSlot?: { startAt: string; endAt: string } | null;
  availableIntervals?: Array<{ startAt: string; endAt: string }>;
  labourWorkPreferencesByDate?: Record<string, { workTypes: string[]; expectedPay: number | null }>;
  labourShift: 'morning' | 'full_day';
  rating: number | null;
  reviewCount: number;
  myReviewCount: number;
  latestReview: {
    rating: number;
    comment: string;
    farmerName: string;
    createdAt: string;
  } | null;
  tractorServiceMode?: 'tractor_driver' | 'driver_only' | null;
  tractorBrand?: string;
  tractorModel?: string;
  tractorHorsepower?: string;
  tractorAttachments?: string[];
  tractorRateType?: 'hour' | 'acre' | 'day' | null;
  tractorRate?: number | null;
  tractorLicenceStatus?: 'not_added' | 'pending' | 'approved';
  mapPosition?: { x: number; y: number } | null;
};

export type WorkerSearchParams = {
  from: string;
  to: string;
  latitude?: number;
  longitude?: number;
  maxDistanceKm?: number | null;
  minRating?: number | null;
  skill?: string | null;
  query?: string;
  farmerId?: string;
  workedWithMe?: boolean;
  serviceType?: 'labour' | 'tractor';
  tractorMode?: 'with_tractor' | 'driver_only' | 'all';
  durationHours?: number;
  startAt?: string;
  page?: number;
  pageSize?: number;
};

export type WorkerSearchResponse = {
  workers: WorkerProfile[];
  total: number;
  availableCount: number;
  availablePeopleCount: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  nextPage: number | null;
  rangeCounts: Record<3 | 5 | 7 | 10 | 15 | 20, number>;
  unlocatedCount: number;
  availabilityByDate: Array<{ date: string; workerCount: number; peopleCount: number }>;
  bookedWorkerIds: string[];
  suggestions: Array<{ date: string; workerCount: number; peopleCount: number }>;
  skills: string[];
  tractorSearchMode?: 'live' | 'scheduled';
  distanceExclusions?: {
    farmerRadius: number;
    driverTravelRadius: number;
  };
  searchTruncated: boolean;
};

export type TractorTimeSlot = {
  time: string;
  status: 'available' | 'booked' | 'travel' | 'unavailable';
};

export async function fetchTractorAvailability(driverId: string, date: string, durationHours: number, signal?: AbortSignal) {
  const query = new URLSearchParams({ date, durationHours: String(durationHours) });
  const response = await fetchWithTimeout(
    `${API_URL}/workers/tractor-availability/${encodeURIComponent(driverId)}?${query}`, { signal },
  );
  return readApiResponse<{ date: string; slots: TractorTimeSlot[] }>(response, 'Could not load the driver’s time slots.');
}

export type WorkerAttendanceStatus = 'all_attended' | 'fewer_attended' | 'nobody_showed' | 'came_late' | 'everything_fine';
export type WorkerReviewTag = 'on_time' | 'hard_working' | 'careful' | 'good_with_tools';

export type WorkerReviewInput = {
  requestId: string;
  workerId: string;
  farmerId: string;
  rating: number;
  attendanceStatus: WorkerAttendanceStatus;
  peopleAttended: number;
  comment?: string;
  tags: WorkerReviewTag[];
  saveWorker: boolean;
};

export type FarmerReviewInput = {
  requestId: string;
  workerId: string;
  farmerId: string;
  rating: number;
  comment: string;
  paymentStatus: FarmerPaymentStatus;
  tags: FarmerReviewTag[];
};

export type FarmerPaymentStatus = 'paid' | 'not_paid';
export type FarmerReviewTag = 'clear_instructions' | 'good_farm' | 'late_payment';

export type BookingFarmerReview = {
  canRate: boolean;
  review: {
    id: string;
    rating: number;
    comment: string;
    paymentStatus: FarmerPaymentStatus | null;
    tags: FarmerReviewTag[];
    createdAt: string;
  } | null;
};

export type FarmerRatingSummary = {
  averageRating: number | null;
  reviewCount: number;
  reviews: Array<{ id: string; rating: number; comment: string; createdAt: string; workerName: string }>;
};

export type BookingWorkerReview = {
  canRate: boolean;
  review: {
    id: string;
    rating: number;
    attendanceStatus: WorkerAttendanceStatus | null;
    peopleNeeded: number | null;
    peopleAttended: number | null;
    tags: WorkerReviewTag[];
    createdAt: string;
  } | null;
};

export type SavedWorkerProfile = WorkerProfile & {
  profileImageUrl: string | null;
  saved: boolean;
  notifyWhenAvailable: boolean;
  bookedThrough: string | null;
  lastWorkedAt: string | null;
};

export type FarmerAlert = {
  id: string;
  type: 'accepted' | 'cancelled' | 'completed' | 'expired' | 'availability' | 'review';
  title: string;
  message: string;
  createdAt: string;
  requestId?: string;
  workerId?: string;
  from?: string;
  to?: string;
};

export type ReceivedReview = {
  id: string;
  rating: number;
  comment: string;
  tags: string[];
  paymentStatus?: 'paid' | 'not_paid' | null;
  createdAt: string;
  reviewerName: string;
};

export type ReceivedReviews = {
  averageRating: number | null;
  reviewCount: number;
  reviews: ReceivedReview[];
};

export async function fetchReceivedReviews(userId: string, role: 'farmer' | 'labour'): Promise<ReceivedReviews> {
  const response = await fetchWithTimeout(`${API_URL}/workers/reviews-received/${encodeURIComponent(userId)}?role=${role}`);
  return readApiResponse<ReceivedReviews>(response, 'Could not load your reviews. Please try again.');
}

export async function fetchWorkers(params: WorkerSearchParams, signal?: AbortSignal): Promise<WorkerSearchResponse> {
  const query = new URLSearchParams({
    from: params.from,
    to: params.to,
    ...(params.latitude !== undefined ? { latitude: String(params.latitude) } : {}),
    ...(params.longitude !== undefined ? { longitude: String(params.longitude) } : {}),
    ...(params.maxDistanceKm ? { maxDistanceKm: String(params.maxDistanceKm) } : {}),
    ...(params.minRating ? { minRating: String(params.minRating) } : {}),
    ...(params.skill ? { skill: params.skill } : {}),
    ...(params.query?.trim() ? { query: params.query.trim() } : {}),
    ...(params.farmerId ? { farmerId: params.farmerId } : {}),
    ...(params.workedWithMe ? { workedWithMe: 'true' } : {}),
    ...(params.serviceType ? { serviceType: params.serviceType } : {}),
    ...(params.tractorMode && params.tractorMode !== 'all' ? { tractorMode: params.tractorMode } : {}),
    ...(params.durationHours !== undefined ? { durationHours: String(params.durationHours) } : {}),
    ...(params.startAt ? { startAt: params.startAt } : {}),
    ...(params.page !== undefined ? { page: String(params.page) } : {}),
    ...(params.pageSize !== undefined ? { pageSize: String(params.pageSize) } : {}),
  });
  if (process.env.NODE_ENV !== 'production') {
    console.info('[Farmhands] worker search started', {
      from: params.from,
      to: params.to,
      maxDistanceKm: params.maxDistanceKm ?? null,
      hasSearchLocation: params.latitude !== undefined && params.longitude !== undefined,
    });
  }

  try {
    const response = await fetchWithTimeout(`${API_URL}/workers?${query}`, { signal }, 20000);
    const result = await readApiResponse<WorkerSearchResponse>(response, 'We could not check worker distance right now. Try again.');
    if (process.env.NODE_ENV !== 'production') {
      console.info('[Farmhands] worker search succeeded', {
        status: response.status,
        total: result.total,
        availableCount: result.availableCount,
      });
    }
    return result;
  } catch (error) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('[Farmhands] worker search failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
    throw error;
  }
}

async function rawSaveWorkerSearchAlert(params: WorkerSearchParams & { farmerId: string }, idempotencyKey: string): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/workers/alerts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(params),
  });
  await readApiResponse<{ saved: boolean }>(response, 'Could not save your worker alert. Please try again.');
}

export async function saveWorkerSearchAlert(params: WorkerSearchParams & { farmerId: string }): Promise<void> {
  const key = createIdempotencyKey('worker-search-alert.create');
  return runMutationWithQueue({
    operation: 'worker-search-alert.create',
    payload: params,
    idempotencyKey: key,
    ownerId: params.farmerId,
    action: (retryKey) => rawSaveWorkerSearchAlert(params, retryKey),
  });
}

export async function fetchBookingWorkerReview(
  requestId: string,
  workerId: string,
  farmerId: string,
): Promise<BookingWorkerReview> {
  const query = new URLSearchParams({ farmerId });
  const response = await fetchWithTimeout(
    `${API_URL}/workers/reviews/${encodeURIComponent(requestId)}/${encodeURIComponent(workerId)}?${query}`,
  );
  return readApiResponse<BookingWorkerReview>(response, 'Could not load worker feedback. Please try again.');
}

async function rawSubmitWorkerReview(input: WorkerReviewInput, idempotencyKey: string): Promise<{ id: string; saved: boolean }> {
  const response = await fetchWithTimeout(`${API_URL}/workers/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
  return readApiResponse<{ id: string; saved: boolean }>(response, 'Could not save worker feedback. Please try again.');
}

export async function submitWorkerReview(input: WorkerReviewInput): Promise<{ id: string; saved: boolean }> {
  const key = createIdempotencyKey('worker-review.create');
  return runMutationWithQueue({
    operation: 'worker-review.create',
    payload: input,
    idempotencyKey: key,
    ownerId: input.farmerId,
    action: (retryKey) => rawSubmitWorkerReview(input, retryKey),
  });
}

export async function fetchBookingFarmerReview(
  requestId: string,
  workerId: string,
  actorId: string,
): Promise<BookingFarmerReview> {
  const query = new URLSearchParams({ workerId: actorId });
  const response = await fetchWithTimeout(
    `${API_URL}/workers/farmer-reviews/booking/${encodeURIComponent(requestId)}/${encodeURIComponent(workerId)}?${query}`,
  );
  return readApiResponse<BookingFarmerReview>(response, 'Could not load farmer feedback. Please try again.');
}

async function rawSubmitFarmerReview(input: FarmerReviewInput, idempotencyKey: string): Promise<{ id: string }> {
  const response = await fetchWithTimeout(`${API_URL}/workers/farmer-reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
  return readApiResponse<{ id: string }>(response, 'Could not save farmer feedback. Please try again.');
}

export async function submitFarmerReview(input: FarmerReviewInput): Promise<{ id: string }> {
  const key = createIdempotencyKey('farmer-review.create');
  return runMutationWithQueue({
    operation: 'farmer-review.create',
    payload: input,
    idempotencyKey: key,
    ownerId: input.workerId,
    action: (retryKey) => rawSubmitFarmerReview(input, retryKey),
  });
}

export async function fetchFarmerRatingSummary(farmerId: string): Promise<FarmerRatingSummary> {
  const response = await fetchWithTimeout(`${API_URL}/workers/farmer-reviews/${encodeURIComponent(farmerId)}/summary`);
  return readApiResponse<FarmerRatingSummary>(response, 'Could not load farmer ratings. Please try again.');
}

export async function fetchSavedWorkers(farmerId: string, freeToday = false): Promise<SavedWorkerProfile[]> {
  const query = freeToday ? '?freeToday=true' : '';
  const response = await fetchWithTimeout(`${API_URL}/workers/${encodeURIComponent(farmerId)}/saved${query}`);
  return readApiResponse<SavedWorkerProfile[]>(response, 'Could not load saved workers. Please try again.');
}

async function rawSaveWorker(
  farmerId: string,
  workerId: string,
  notifyWhenAvailable: boolean,
  idempotencyKey: string,
): Promise<void> {
  const response = await fetchWithTimeout(
    `${API_URL}/workers/${encodeURIComponent(farmerId)}/saved/${encodeURIComponent(workerId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ notifyWhenAvailable }),
    },
  );
  await readApiResponse<{ saved: boolean; workerId: string }>(response, 'Could not save this worker. Please try again.');
}

export async function saveWorker(
  farmerId: string,
  workerId: string,
  notifyWhenAvailable = false,
): Promise<void> {
  const payload = { farmerId, workerId, notifyWhenAvailable };
  const key = createIdempotencyKey('saved-worker.create');
  return runMutationWithQueue({
    operation: 'saved-worker.create',
    payload,
    idempotencyKey: key,
    ownerId: farmerId,
    action: (retryKey) => rawSaveWorker(farmerId, workerId, notifyWhenAvailable, retryKey),
  });
}

async function rawSetWorkerAvailabilityAlert(
  farmerId: string,
  workerId: string,
  notifyWhenAvailable: boolean,
  idempotencyKey: string,
): Promise<void> {
  const response = await fetchWithTimeout(
    `${API_URL}/workers/${encodeURIComponent(farmerId)}/saved/${encodeURIComponent(workerId)}/alerts`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ notifyWhenAvailable }),
    },
  );
  await readApiResponse<{ workerId: string; notifyWhenAvailable: boolean }>(response, 'Could not update this alert. Please try again.');
}

export async function setWorkerAvailabilityAlert(
  farmerId: string,
  workerId: string,
  notifyWhenAvailable: boolean,
): Promise<void> {
  const payload = { farmerId, workerId, notifyWhenAvailable };
  const key = createIdempotencyKey('saved-worker.alert');
  return runMutationWithQueue({
    operation: 'saved-worker.alert',
    payload,
    idempotencyKey: key,
    ownerId: farmerId,
    action: (retryKey) => rawSetWorkerAvailabilityAlert(farmerId, workerId, notifyWhenAvailable, retryKey),
  });
}

async function rawRemoveSavedWorker(farmerId: string, workerId: string, idempotencyKey: string): Promise<void> {
  const response = await fetchWithTimeout(
    `${API_URL}/workers/${encodeURIComponent(farmerId)}/saved/${encodeURIComponent(workerId)}`,
    { method: 'DELETE', headers: { 'Idempotency-Key': idempotencyKey } },
  );
  await readApiResponse<{ saved: boolean; workerId: string }>(response, 'Could not remove this worker. Please try again.');
}

export async function removeSavedWorker(farmerId: string, workerId: string): Promise<void> {
  const payload = { farmerId, workerId };
  const key = createIdempotencyKey('saved-worker.remove');
  return runMutationWithQueue({
    operation: 'saved-worker.remove',
    payload,
    idempotencyKey: key,
    ownerId: farmerId,
    action: (retryKey) => rawRemoveSavedWorker(farmerId, workerId, retryKey),
  });
}

export async function fetchFarmerAlerts(farmerId: string): Promise<FarmerAlert[]> {
  const response = await fetchWithTimeout(`${API_URL}/workers/${encodeURIComponent(farmerId)}/alerts`);
  return readApiResponse<FarmerAlert[]>(response, 'Could not load alerts. Please try again.');
}

registerOfflineMutationHandler('worker-search-alert.create', (payload, key) =>
  rawSaveWorkerSearchAlert(payload as WorkerSearchParams & { farmerId: string }, key),
);
registerOfflineMutationHandler('worker-review.create', (payload, key) =>
  rawSubmitWorkerReview(payload as WorkerReviewInput, key),
);
registerOfflineMutationHandler('farmer-review.create', (payload, key) =>
  rawSubmitFarmerReview(payload as FarmerReviewInput, key),
);
registerOfflineMutationHandler('saved-worker.create', (payload, key) => {
  const value = payload as { farmerId: string; workerId: string; notifyWhenAvailable: boolean };
  return rawSaveWorker(value.farmerId, value.workerId, value.notifyWhenAvailable, key);
});
registerOfflineMutationHandler('saved-worker.alert', (payload, key) => {
  const value = payload as { farmerId: string; workerId: string; notifyWhenAvailable: boolean };
  return rawSetWorkerAvailabilityAlert(value.farmerId, value.workerId, value.notifyWhenAvailable, key);
});
registerOfflineMutationHandler('saved-worker.remove', (payload, key) => {
  const value = payload as { farmerId: string; workerId: string };
  return rawRemoveSavedWorker(value.farmerId, value.workerId, key);
});
