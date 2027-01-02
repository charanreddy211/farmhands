import { BadRequestException } from '@nestjs/common';

export const SPRAY_SERVICE_TYPES = ['drone', 'petrolPump'] as const;
export type SprayServiceType = typeof SPRAY_SERVICE_TYPES[number];
export type SprayServiceRates = Partial<Record<SprayServiceType, number>>;

// Legacy equipment was free text. Preserve both advertised services at the
// common rate. Unknown equipment defaults to drone.
export function legacySprayRates(rate: number, equipment: string): SprayServiceRates {
  const pump = /\b(?:pumps?|petrol[\s_-]*pumps?)\b/i.test(equipment);
  const drone = /drone/i.test(equipment);
  return { ...(!pump || drone ? { drone: rate } : {}), ...(pump ? { petrolPump: rate } : {}) };
}

export function validateSprayRates(rates: SprayServiceRates): SprayServiceRates {
  if (!rates || typeof rates !== 'object' || Array.isArray(rates)
    || Object.keys(rates).some((key) => !SPRAY_SERVICE_TYPES.includes(key as SprayServiceType))) {
    throw new BadRequestException('Provide valid spray service rates.');
  }
  const result: SprayServiceRates = {};
  for (const type of SPRAY_SERVICE_TYPES) {
    const rate = rates[type];
    if (rate === undefined) continue;
    if (!Number.isInteger(rate) || rate < 1 || rate > 100000) {
      throw new BadRequestException('Service rates must be whole amounts from 1 to 100000.');
    }
    result[type] = rate;
  }
  if (!Object.keys(result).length) throw new BadRequestException('Set at least one spray service rate.');
  return result;
}

export function resolveSprayRate(rates: SprayServiceRates, requested?: SprayServiceType) {
  const valid = validateSprayRates(rates);
  const types = SPRAY_SERVICE_TYPES.filter((type) => valid[type] !== undefined);
  if (requested !== undefined && !SPRAY_SERVICE_TYPES.includes(requested)) {
    throw new BadRequestException('Choose a valid spray service.');
  }
  if (!requested && types.length !== 1) throw new BadRequestException('Choose a spray service.');
  const serviceType = requested ?? types[0];
  const ratePerAcre = valid[serviceType];
  if (ratePerAcre === undefined) throw new BadRequestException('This operator does not offer the selected spray service.');
  return { serviceType, ratePerAcre };
}
