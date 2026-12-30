import { API_URL, createIdempotencyKey } from './requests';
import { fetchWithTimeout, readResponse as readApiResponse } from './http';
import { registerOfflineMutationHandler, runMutationWithQueue } from './offline-mutation-queue';
import { Platform } from 'react-native';
import type { ImagePickerAsset } from 'expo-image-picker';

export type FarmLocation = {
  id: string;
  name: string;
  acres?: number | null;
  crop?: string | null;
  landmark?: string | null;
  areaName?: string | null;
  address: string;
  mapLink: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export function hasFarmPin(farm: FarmLocation): boolean {
  return typeof farm.latitude === 'number' && Number.isFinite(farm.latitude)
    && Math.abs(farm.latitude) <= 90 && typeof farm.longitude === 'number'
    && Number.isFinite(farm.longitude) && Math.abs(farm.longitude) <= 180;
}

export type TractorModelOption = { name: string; horsepower: string };
export type TractorBrandOption = { name: string };
export type TractorManualBlock = { id: string; startAt: string; durationHours: number; farmerName: string };

export type UserProfile = {
  id: string;
  phone: string;
  firstName: string;
  lastName: string;
  email: string | null;
  homeAddress: string;
  homeAddressMapLink: string | null;
  homeLatitude: number | null;
  homeLongitude: number | null;
  profileImageUrl: string | null;
  roles: Array<'farmer' | 'labour' | 'sprayer'>;
  preferredLanguage: 'en' | 'te';
  onboardingComplete: boolean;
  labourSkills: string[];
  labourArea: string;
  labourDailyRate: number | null;
  labourTravelRadius: number | null;
  labourLatitude: number | null;
  labourLongitude: number | null;
  labourLocationSet: boolean;
  labourAvailable: boolean;
  labourAvailableDates: string[];
  labourAvailablePeopleByDate?: Record<string, number>;
  labourWorkPreferencesByDate?: Record<string, { workTypes: string[]; expectedPay: number | null }>;
  labourShift: 'morning' | 'full_day';
  farms: FarmLocation[];
  tractorServiceMode: 'tractor_driver' | 'driver_only' | null;
  tractorOnline: boolean;
  tractorOnlineStartTime: string;
  tractorOnlineEndTime: string;
  tractorAvailableDates: string[];
  tractorManualBlocks?: TractorManualBlock[];
  tractorTravelBufferMinutes: number;
  tractorInRepair: boolean;
  tractorBrand: string;
  tractorModel: string;
  tractorHorsepower: string;
  tractorAttachments: string[];
  tractorRateType: 'hour' | 'acre' | 'day' | null;
  tractorRate: number | null;
  tractorTravelRadius: number | null;
  tractorLicenceStatus: 'not_added' | 'pending' | 'approved';
  tractorIdStatus: 'not_added' | 'pending' | 'approved';
  createdAt: string;
};

export type ProfileDetails = Pick<UserProfile, 'firstName' | 'lastName' | 'email' | 'homeAddress' | 'homeAddressMapLink' | 'homeLatitude' | 'homeLongitude' | 'profileImageUrl' | 'roles' | 'preferredLanguage' | 'onboardingComplete' | 'labourSkills' | 'labourArea' | 'labourTravelRadius' | 'labourLatitude' | 'labourLongitude' | 'labourAvailable' | 'labourAvailableDates' | 'labourShift' | 'farms'> & Partial<Pick<UserProfile, 'labourDailyRate' | 'tractorServiceMode' | 'tractorOnline' | 'tractorOnlineStartTime' | 'tractorOnlineEndTime' | 'tractorAvailableDates' | 'tractorTravelBufferMinutes' | 'tractorInRepair' | 'tractorBrand' | 'tractorModel' | 'tractorHorsepower' | 'tractorAttachments' | 'tractorRateType' | 'tractorRate' | 'tractorTravelRadius' | 'tractorLicenceStatus' | 'tractorIdStatus'>> & {
  labourAvailablePeopleByDate?: Record<string, number>;
  labourWorkPreferencesByDate?: Record<string, { workTypes: string[]; expectedPay: number | null }>;
};
export type UpdateProfileInput = Partial<ProfileDetails>;

export async function fetchProfile(userId: string): Promise<UserProfile> {
  const response = await fetchWithTimeout(`${API_URL}/users/${encodeURIComponent(userId)}`);
  return readApiResponse<UserProfile>(response, 'Could not load your profile. Please try again.');
}

export async function fetchTractorModels(brand?: string): Promise<TractorModelOption[]> {
  const query = brand ? `?brand=${encodeURIComponent(brand)}` : '';
  const response = await fetchWithTimeout(`${API_URL}/users/tractor-models${query}`);
  return readApiResponse<TractorModelOption[]>(response, 'Could not load tractor models. Please try again.');
}

export async function fetchTractorBrands(): Promise<TractorBrandOption[]> {
  const response = await fetchWithTimeout(`${API_URL}/users/tractor-brands`);
  return readApiResponse<TractorBrandOption[]>(response, 'Could not load tractor companies. Please try again.');
}

async function rawUpdateProfile(userId: string, input: UpdateProfileInput, idempotencyKey: string): Promise<UserProfile> {
  const response = await fetchWithTimeout(`${API_URL}/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
  return readApiResponse<UserProfile>(response, 'Could not save your profile. Please try again.');
}

export async function updateProfile(userId: string, input: UpdateProfileInput, idempotencyKey?: string): Promise<UserProfile> {
  const key = idempotencyKey ?? createIdempotencyKey('profile.update');
  return runMutationWithQueue({
    operation: 'profile.update',
    payload: { userId, input },
    idempotencyKey: key,
    ownerId: userId,
    action: (retryKey) => rawUpdateProfile(userId, input, retryKey),
  });
}

export async function updateTractorLocation(userId: string, latitude: number, longitude: number): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/users/${encodeURIComponent(userId)}/tractor-location`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': createIdempotencyKey('tractor.location') },
    body: JSON.stringify({ latitude, longitude }),
  });
  await readApiResponse<{ updated: true }>(response, 'Could not update your live location.');
}

export async function addTractorManualBlock(userId: string, input: Omit<TractorManualBlock, 'id'>): Promise<TractorManualBlock[]> {
  const response = await fetchWithTimeout(`${API_URL}/users/${encodeURIComponent(userId)}/tractor-manual-blocks`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': createIdempotencyKey('tractor.manual.add') },
    body: JSON.stringify(input),
  });
  return readApiResponse<TractorManualBlock[]>(response, 'Could not reserve this time. Please try again.');
}

export async function removeTractorManualBlock(userId: string, blockId: string): Promise<TractorManualBlock[]> {
  const response = await fetchWithTimeout(`${API_URL}/users/${encodeURIComponent(userId)}/tractor-manual-blocks/${encodeURIComponent(blockId)}`, {
    method: 'DELETE', headers: { 'Idempotency-Key': createIdempotencyKey('tractor.manual.remove') },
  });
  return readApiResponse<TractorManualBlock[]>(response, 'Could not remove this reservation. Please try again.');
}

export async function uploadProfileImage(userId: string, asset: ImagePickerAsset): Promise<string> {
  const formData = new FormData();
  if (Platform.OS === 'web') {
    const image = await fetch(asset.uri).then((response) => response.blob());
    formData.append('file', image, asset.fileName ?? 'profile-image.jpg');
  } else {
    formData.append('file', {
      uri: asset.uri,
      name: asset.fileName ?? 'profile-image.jpg',
      type: asset.mimeType ?? 'image/jpeg',
    } as unknown as Blob);
  }

  const response = await fetchWithTimeout(`${API_URL}/users/${encodeURIComponent(userId)}/profile-image`, {
    method: 'POST',
    body: formData,
  });
  const result = await readApiResponse<{ url: string }>(response, 'Could not save your profile photo. Please try again.');
  return new URL(result.url, API_URL).toString();
}

export async function deleteAccount(userId: string): Promise<void> {
  const response = await fetchWithTimeout(`${API_URL}/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { 'Idempotency-Key': createIdempotencyKey('account.delete') },
  });
  await readApiResponse<{ deleted: true }>(response, 'Could not delete your account. Please try again.');
}

registerOfflineMutationHandler('profile.update', (payload, key) => {
  const value = payload as { userId: string; input: UpdateProfileInput };
  return rawUpdateProfile(value.userId, value.input, key);
});
