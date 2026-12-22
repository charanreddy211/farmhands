import { BadGatewayException, BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { distanceInKm } from '../common/distance';

type PlacePrediction = {
  placeId: string;
  text: string;
};

type PlaceDetails = {
  address: string;
  area?: string;
  mapLink: string;
  latitude: number;
  longitude: number;
};

export type Coordinates = { latitude: number; longitude: number };
export type DistanceResult = { distanceKm: number | null; isApproximate: boolean };
export type DrivingRouteResult = { encodedPolyline: string; distanceKm: number | null; durationSeconds: number | null };

type RouteMatrixElement = {
  originIndex?: number;
  destinationIndex?: number;
  distanceMeters?: number;
  condition?: 'ROUTE_EXISTS' | 'ROUTE_NOT_FOUND';
  status?: { code?: number; message?: string };
};

@Injectable()
export class PlacesService {
  private readonly logger = new Logger(PlacesService.name);
  private readonly apiKey = process.env.GOOGLE_MAPS_API_KEY;
  private readonly routeMatrixUrl = 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix';
  private readonly routesUrl = 'https://routes.googleapis.com/directions/v2:computeRoutes';
  private readonly drivingDistanceCache = new Map<string, DistanceResult & { expiresAt: number }>();
  private readonly drivingRouteCache = new Map<string, DrivingRouteResult & { expiresAt: number }>();

  async autocomplete(input: string): Promise<PlacePrediction[]> {
    if (!input?.trim()) return [];
    if (input.length > 200) throw new BadGatewayException('Search text is too long.');
    const response = await this.googleRequest('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text' },
      body: JSON.stringify({ input: input.trim(), includedRegionCodes: ['in'] }),
    });
    const result = await response.json() as {
      suggestions?: Array<{ placePrediction?: { placeId?: string; text?: { text?: string } } }>;
    };
    return (result.suggestions ?? []).flatMap(({ placePrediction }) => {
      const placeId = placePrediction?.placeId;
      const text = placePrediction?.text?.text;
      return placeId && text ? [{ placeId, text }] : [];
    });
  }

  async getPlace(placeId: string): Promise<PlaceDetails> {
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(placeId)) throw new BadGatewayException('Invalid place selection.');
    const response = await this.googleRequest(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      method: 'GET',
      headers: { 'X-Goog-FieldMask': 'formattedAddress,googleMapsUri,location,addressComponents.longText,addressComponents.types' },
    });
    const result = await response.json() as {
      formattedAddress?: string;
      googleMapsUri?: string;
      location?: { latitude?: number; longitude?: number };
      addressComponents?: Array<{ longText?: string; types?: string[] }>;
    };
    if (!result.formattedAddress || !result.googleMapsUri
      || result.location?.latitude === undefined || result.location.longitude === undefined) {
      throw new BadGatewayException('Google Places did not return an address, map link, and coordinates.');
    }
    const areaTypes = ['locality', 'sublocality_level_1', 'administrative_area_level_3', 'administrative_area_level_2'];
    const area = areaTypes
      .map((type) => result.addressComponents?.find((component) => component.types?.includes(type))?.longText)
      .find((value): value is string => Boolean(value?.trim()));
    return {
      address: result.formattedAddress,
      area: area ?? result.formattedAddress.split(',')[0].trim(),
      mapLink: result.googleMapsUri,
      latitude: result.location.latitude,
      longitude: result.location.longitude,
    };
  }

  async reverseGeocode(latitude: number, longitude: number): Promise<PlaceDetails> {
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new BadRequestException('Valid coordinates are required.');
    }
    const query = new URLSearchParams({ latlng: `${latitude},${longitude}`, language: 'en', region: 'in' });
    // The legacy Geocoding endpoint does not read the Places API
    // X-Goog-Api-Key header; it requires the key in the query string.
    if (this.apiKey) query.set('key', this.apiKey);
    const response = await this.googleRequest(`https://maps.googleapis.com/maps/api/geocode/json?${query.toString()}`, { method: 'GET' });
    const result = await response.json() as {
      status?: string;
      error_message?: string;
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{ long_name?: string; types?: string[] }>;
      }>;
    };
    const firstResult = result.results?.[0];
    const formattedAddress = firstResult?.formatted_address;
    if (result.status !== 'OK' || !firstResult || !formattedAddress) {
      this.logger.warn(`Google reverse geocoding returned ${result.status ?? 'unknown'}: ${result.error_message ?? 'no address'}`);
      throw new BadGatewayException('Google could not find a readable place name.');
    }
    const areaTypes = ['locality', 'sublocality', 'administrative_area_level_3', 'administrative_area_level_2'];
    const area = areaTypes
      .map((type) => firstResult.address_components?.find((component) => component.types?.includes(type))?.long_name)
      .find((value): value is string => Boolean(value?.trim()));
    return {
      address: formattedAddress,
      area,
      mapLink: `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
      latitude,
      longitude,
    };
  }

  async drivingDistances(origin: Coordinates, destinations: Coordinates[]): Promise<DistanceResult[]> {
    if (!destinations.length) return [];
    for (const point of [origin, ...destinations]) {
      if (!Number.isFinite(point.latitude) || point.latitude < -90 || point.latitude > 90
        || !Number.isFinite(point.longitude) || point.longitude < -180 || point.longitude > 180) {
        throw new BadRequestException('Valid coordinates are required for distance calculations.');
      }
    }
    const apiKey = this.apiKey;

    const distances: DistanceResult[] = Array.from(
      { length: destinations.length },
      () => ({ distanceKm: null, isApproximate: false }),
    );
    let cacheHits = 0;
    const pendingByKey = new Map<string, { indexes: number[]; destination: Coordinates }>();
    destinations.forEach((destination, index) => {
      const key = `${origin.latitude},${origin.longitude}>${destination.latitude},${destination.longitude}`;
      const cached = this.drivingDistanceCache.get(key);
      if (cached && cached.expiresAt > Date.now()) {
        cacheHits += 1;
        distances[index] = { distanceKm: cached.distanceKm, isApproximate: cached.isApproximate };
        return;
      }
      if (cached) this.drivingDistanceCache.delete(key);
      const pending = pendingByKey.get(key);
      if (pending) pending.indexes.push(index);
      else pendingByKey.set(key, { indexes: [index], destination });
    });
    const uncached = [...pendingByKey.entries()].map(([key, value]) => ({ key, ...value }));
    this.logger.log(JSON.stringify({
      event: 'route_distance_lookup',
      destinations: destinations.length,
      cacheHits,
      uncached: uncached.length,
      providerCalls: apiKey ? Math.ceil(uncached.length / 625) : 0,
      providerConfigured: Boolean(apiKey),
    }));
    const cacheDistance = (key: string, result: DistanceResult, ttl: number) => {
      this.drivingDistanceCache.set(key, { ...result, expiresAt: Date.now() + ttl });
      while (this.drivingDistanceCache.size > 10000) {
        const oldestKey = this.drivingDistanceCache.keys().next().value;
        if (typeof oldestKey !== 'string') break;
        this.drivingDistanceCache.delete(oldestKey);
      }
    };
    const setIndexes = (indexes: number[], result: DistanceResult) => {
      for (const index of indexes) distances[index] = result;
    };
    const fallbackDistance = (destination: Coordinates): DistanceResult => ({
      distanceKm: distanceInKm(origin, destination),
      isApproximate: true,
    });

    if (!apiKey) {
      if (uncached.length) {
        this.logger.warn('Google Routes is not configured; using straight-line distance estimates.');
        for (const { key, indexes, destination } of uncached) {
          const result = fallbackDistance(destination);
          setIndexes(indexes, result);
          cacheDistance(key, result, 5 * 60 * 1000);
        }
      }
      return distances;
    }

    const batchSize = 625;
    for (let start = 0; start < uncached.length; start += batchSize) {
      const batch = uncached.slice(start, start + batchSize);
      try {
        const response = await fetch(this.routeMatrixUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'originIndex,destinationIndex,distanceMeters,condition,status',
          },
          body: JSON.stringify({
            origins: [{ waypoint: { location: { latLng: origin } } }],
            destinations: batch.map(({ destination }) => ({ waypoint: { location: { latLng: destination } } })),
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_UNAWARE',
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
          const body = await response.text();
          throw new Error(`Google Routes request failed (${response.status}): ${body}`);
        }

        const elements = await response.json() as RouteMatrixElement[];
        if (!Array.isArray(elements) || elements.length !== batch.length) {
          throw new Error('Google Routes returned an incomplete distance matrix.');
        }
        const batchDistances: DistanceResult[] = Array.from(
          { length: batch.length },
          () => ({ distanceKm: null, isApproximate: false }),
        );
        const seenIndexes = new Set<number>();
        for (const element of elements) {
          const index = element.destinationIndex;
          if (element.originIndex !== 0 || typeof index !== 'number'
            || !Number.isInteger(index) || index < 0 || index >= batch.length) {
            throw new Error('Google Routes returned an invalid distance matrix.');
          }
          if (seenIndexes.has(index)) throw new Error('Google Routes returned a duplicate distance result.');
          seenIndexes.add(index);
          if (element.condition === 'ROUTE_NOT_FOUND') {
            batchDistances[index] = fallbackDistance(batch[index].destination);
            continue;
          }
          if (element.status?.code && element.status.code !== 0) {
            throw new Error(`Google Routes could not calculate a distance: ${element.status.message ?? 'unknown route error'}`);
          }
          if (element.condition === 'ROUTE_EXISTS' && typeof element.distanceMeters === 'number'
            && Number.isFinite(element.distanceMeters) && element.distanceMeters >= 0) {
            batchDistances[index] = { distanceKm: element.distanceMeters / 1000, isApproximate: false };
          } else {
            throw new Error('Google Routes returned an invalid route result.');
          }
        }
        if (seenIndexes.size !== batch.length) {
          throw new Error('Google Routes returned an incomplete distance matrix.');
        }
        for (let index = 0; index < batch.length; index += 1) {
          const { indexes, key } = batch[index];
          const result = batchDistances[index];
          setIndexes(indexes, result);
          cacheDistance(key, result, 60 * 60 * 1000);
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Google Routes unavailable (${reason}); using straight-line distance estimates.`);
        for (const { key, indexes, destination } of batch) {
          const result = fallbackDistance(destination);
          setIndexes(indexes, result);
          cacheDistance(key, result, 5 * 60 * 1000);
        }
      }
    }
    return distances;
  }

  async drivingRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRouteResult | null> {
    const key = `${origin.latitude},${origin.longitude}>${destination.latitude},${destination.longitude}`;
    const cached = this.drivingRouteCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached;
    if (cached) this.drivingRouteCache.delete(key);

    try {
      const response = await this.googleRequest(this.routesUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-FieldMask': 'routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration',
        },
        body: JSON.stringify({
          origin: { location: { latLng: origin } },
          destination: { location: { latLng: destination } },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
          polylineQuality: 'OVERVIEW',
          polylineEncoding: 'ENCODED_POLYLINE',
        }),
        signal: AbortSignal.timeout(10000),
      });
      const result = await response.json() as {
        routes?: Array<{
          polyline?: { encodedPolyline?: string };
          distanceMeters?: number;
          duration?: string;
        }>;
      };
      const route = result.routes?.[0];
      const encodedPolyline = route?.polyline?.encodedPolyline;
      if (!encodedPolyline) return null;
      const durationSeconds = route.duration?.endsWith('s') ? Number.parseFloat(route.duration.slice(0, -1)) : null;
      const value: DrivingRouteResult & { expiresAt: number } = {
        encodedPolyline,
        distanceKm: typeof route.distanceMeters === 'number' ? route.distanceMeters / 1000 : null,
        durationSeconds: durationSeconds !== null && Number.isFinite(durationSeconds) ? durationSeconds : null,
        expiresAt: Date.now() + 60 * 1000,
      };
      this.drivingRouteCache.set(key, value);
      while (this.drivingRouteCache.size > 1000) {
        const oldestKey = this.drivingRouteCache.keys().next().value;
        if (typeof oldestKey !== 'string') break;
        this.drivingRouteCache.delete(oldestKey);
      }
      return value;
    } catch (error) {
      this.logger.warn(`Google route preview unavailable: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  private async googleRequest(url: string, init: RequestInit): Promise<Response> {
    if (!this.apiKey) {
      throw new ServiceUnavailableException('Google Places is not configured. Set GOOGLE_MAPS_API_KEY on the backend.');
    }
    const response = await fetch(url, {
      ...init,
      headers: { ...init.headers, 'X-Goog-Api-Key': this.apiKey },
    });
    if (!response.ok) {
      const body = await response.text();
      this.logger.warn(`Google Places request failed (${response.status}): ${body}`);
      throw new BadGatewayException('Google location service is temporarily unavailable. Please try again.');
    }
    return response;
  }
}
