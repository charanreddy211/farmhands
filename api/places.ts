import { API_URL } from './requests';
import { fetchWithTimeout, readResponse as readApiResponse } from './http';

export type PlacePrediction = {
  placeId: string;
  text: string;
};

export type PlaceDetails = {
  address: string;
  area?: string;
  mapLink: string;
  latitude: number;
  longitude: number;
};

export async function autocompletePlaces(input: string, signal?: AbortSignal): Promise<PlacePrediction[]> {
  const response = await fetchWithTimeout(`${API_URL}/places/autocomplete?input=${encodeURIComponent(input)}`, { signal });
  return readApiResponse<PlacePrediction[]>(response, 'Could not search places. Try again.');
}

export async function fetchPlaceDetails(placeId: string): Promise<PlaceDetails> {
  const response = await fetchWithTimeout(`${API_URL}/places/${encodeURIComponent(placeId)}`);
  return readApiResponse<PlaceDetails>(response, 'Could not load this location. Try again.');
}

export async function reverseGeocode(latitude: number, longitude: number): Promise<PlaceDetails> {
  const response = await fetchWithTimeout(`${API_URL}/places/reverse-geocode?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}`);
  return readApiResponse<PlaceDetails>(response, 'Could not find the village name. Search for your village instead.');
}
