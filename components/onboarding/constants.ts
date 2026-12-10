import type { TractorModelOption } from '../../api/profile';

export const TRACTOR_BRAND_FALLBACKS = [
  'Mahindra',
  'Swaraj',
  'John Deere',
  'Sonalika',
  'New Holland',
  'Other company',
];

export const TRACTOR_ATTACHMENT_OPTIONS = [
  'Plough',
  'Rotavator',
  'Harrow',
  'Trailer',
  'Seed drill',
  'Other',
  'All',
];

const modelOptions = (names: string[]): TractorModelOption[] => names.map((name) => ({ name, horsepower: '' }));

export const FALLBACK_TRACTOR_MODELS: Record<string, TractorModelOption[]> = {
  Mahindra: modelOptions(['575 DI', '475 DI', '585 DI Power Plus', '265 DI', '575 DI XP Plus', '475 DI XP Plus', '275 DI TU', '415 DI', '585 DI Power Plus BP', 'Arjun Novo 605 DI']),
  Swaraj: modelOptions(['744 FE', '735 FE', '855 FE', '742 XT', '744 XT', '834 XM', '855 XM', '843 XM', '963 FE', '717']),
  'John Deere': modelOptions(['5310', '5050D', '5075E', '5405', '5105', '5210', '5038D', '5060E', '5405 Trem IV', '5310 Trem IV']),
  Sonalika: modelOptions(['DI 35', 'DI 745 III', 'DI 750 III', 'DI 60', 'DI 740 III', '42 RX', 'DI 50', 'DI 55', '35 RX', 'DI 47']),
  'New Holland': modelOptions(['3630 TX', '3600 TX', '3037 TX', '3230 TX', '3630 TX Super', '3510', '3600-2 TX', '5620 TX', '4510', '3600 TX Heritage']),
};

export const OTHER_MODEL: TractorModelOption = { name: 'Other model', horsepower: '' };

