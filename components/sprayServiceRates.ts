import type { SprayOperator } from '../api/spray';

export type SprayServiceType = 'drone' | 'petrolPump';

export type SprayOperatorRates = SprayOperator & {
  serviceRates?: { drone?: number; petrolPump?: number };
};

export type SprayServiceRate = {
  serviceType?: SprayServiceType;
  ratePerAcre: number;
};

export function sprayServiceLabel(serviceType?: SprayServiceType): string {
  if (serviceType === 'drone') return 'Drone';
  if (serviceType === 'petrolPump') return 'Petrol pump';
  return 'Spraying';
}

function validRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isInteger(rate) && rate >= 1 && rate <= 100000;
}

export function sprayServiceRates(operator: SprayOperatorRates): SprayServiceRate[] {
  if (operator.serviceRates != null) {
    const rates: SprayServiceRate[] = [];
    for (const serviceType of ['drone', 'petrolPump'] as const) {
      const ratePerAcre = operator.serviceRates[serviceType];
      if (validRate(ratePerAcre)) rates.push({ serviceType, ratePerAcre });
    }
    return rates;
  }

  if (!validRate(operator.ratePerAcre)) return [];
  const equipment = operator.equipment ?? '';
  // Match the server's interpretation of legacy equipment and its default.
  const pump = /\b(?:pumps?|petrol[\s_-]*pumps?)\b/i.test(equipment);
  const drone = /drone/i.test(equipment);
  const types: SprayServiceType[] = [];
  if (!pump || drone) types.push('drone');
  if (pump) types.push('petrolPump');
  return types.map((serviceType) => ({ serviceType, ratePerAcre: operator.ratePerAcre }));
}

export function selectedSprayRate(rates: SprayServiceRate[], serviceType: SprayServiceType | null): SprayServiceRate | undefined {
  if (rates.length === 1) return rates[0];
  return serviceType ? rates.find((rate) => rate.serviceType === serviceType) : undefined;
}
