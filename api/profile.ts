import { API_URL } from './requests';
import { readResponse as readApiResponse } from './http';
import { Platform } from 'react-native';
import type { ImagePickerAsset } from 'expo-image-picker';

export type FarmLocation = {
  id: string;
  name: string;
  acres: number;
  crop: string;
  address: string;
  mapLink: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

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
  roles: Array<'farmer' | 'labour'>;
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
  labourShift: 'morning' | 'full_day';
  farms: FarmLocation[];
  createdAt: string;
};

export type ProfileDetails = Pick<UserProfile, 'firstName' | 'lastName' | 'email' | 'homeAddress' | 'homeAddressMapLink' | 'homeLatitude' | 'homeLongitude' | 'profileImageUrl' | 'roles' | 'preferredLanguage' | 'onboardingComplete' | 'labourSkills' | 'labourArea' | 'labourDailyRate' | 'labourTravelRadius' | 'labourLatitude' | 'labourLongitude' | 'labourAvailable' | 'labourAvailableDates' | 'labourShift' | 'farms'> & {
  labourAvailablePeopleByDate?: Record<string, number>;
};
export type UpdateProfileInput = Partial<ProfileDetails>;

export async function fetchProfile(userId: string): Promise<UserProfile> {
  const response = await fetch(`${API_URL}/users/${encodeURIComponent(userId)}`);
  return readApiResponse<UserProfile>(response, 'Could not load your profile. Please try again.');
}

export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfile> {
  const response = await fetch(`${API_URL}/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return readApiResponse<UserProfile>(response, 'Could not save your profile. Please try again.');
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

  const response = await fetch(`${API_URL}/users/${encodeURIComponent(userId)}/profile-image`, {
    method: 'POST',
    body: formData,
  });
  const result = await readApiResponse<{ url: string }>(response, 'Could not save your profile photo. Please try again.');
  return new URL(result.url, API_URL).toString();
}

export async function deleteAccount(userId: string): Promise<void> {
  const response = await fetch(`${API_URL}/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  await readApiResponse<{ deleted: true }>(response, 'Could not delete your account. Please try again.');
}
