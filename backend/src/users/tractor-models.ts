export const TRACTOR_BRANDS = [
  'Mahindra',
  'Swaraj',
  'John Deere',
  'Sonalika',
  'New Holland',
  'Other company',
] as const;

export type TractorModelOption = { name: string; horsepower: string };

export const TRACTOR_MODELS_BY_BRAND: Record<string, TractorModelOption[]> = {
  Mahindra: [{ name: '575 DI', horsepower: '50 HP' }, { name: '475 DI', horsepower: '42 HP' }, { name: '585 DI Power Plus', horsepower: '50 HP' }, { name: '265 DI', horsepower: '30 HP' }, { name: '575 DI XP Plus', horsepower: '50 HP' }, { name: '475 DI XP Plus', horsepower: '44 HP' }, { name: '275 DI TU', horsepower: '39 HP' }, { name: '415 DI', horsepower: '42 HP' }, { name: '585 DI Power Plus BP', horsepower: '50 HP' }, { name: 'Arjun Novo 605 DI', horsepower: '57 HP' }],
  Swaraj: [{ name: '744 FE', horsepower: '48 HP' }, { name: '735 FE', horsepower: '39 HP' }, { name: '855 FE', horsepower: '55 HP' }, { name: '742 XT', horsepower: '45 HP' }, { name: '744 XT', horsepower: '50 HP' }, { name: '834 XM', horsepower: '35 HP' }, { name: '855 XM', horsepower: '55 HP' }, { name: '843 XM', horsepower: '42 HP' }, { name: '963 FE', horsepower: '60 HP' }, { name: '717', horsepower: '15 HP' }],
  'John Deere': [{ name: '5310', horsepower: '55 HP' }, { name: '5050D', horsepower: '50 HP' }, { name: '5075E', horsepower: '75 HP' }, { name: '5405', horsepower: '63 HP' }, { name: '5105', horsepower: '40 HP' }, { name: '5210', horsepower: '50 HP' }, { name: '5038D', horsepower: '35 HP' }, { name: '5060E', horsepower: '60 HP' }, { name: '5405 Trem IV', horsepower: '63 HP' }, { name: '5310 Trem IV', horsepower: '55 HP' }],
  Sonalika: [{ name: 'DI 35', horsepower: '39 HP' }, { name: 'DI 745 III', horsepower: '50 HP' }, { name: 'DI 750 III', horsepower: '55 HP' }, { name: 'DI 60', horsepower: '60 HP' }, { name: 'DI 740 III', horsepower: '42 HP' }, { name: '42 RX', horsepower: '42 HP' }, { name: 'DI 50', horsepower: '50 HP' }, { name: 'DI 55', horsepower: '55 HP' }, { name: '35 RX', horsepower: '39 HP' }, { name: 'DI 47', horsepower: '47 HP' }],
  'New Holland': [{ name: '3630 TX', horsepower: '50 HP' }, { name: '3600 TX', horsepower: '47 HP' }, { name: '3037 TX', horsepower: '39 HP' }, { name: '3230 TX', horsepower: '42 HP' }, { name: '3630 TX Super', horsepower: '50 HP' }, { name: '3510', horsepower: '35 HP' }, { name: '3600-2 TX', horsepower: '47 HP' }, { name: '5620 TX', horsepower: '65 HP' }, { name: '4510', horsepower: '45 HP' }, { name: '3600 TX Heritage', horsepower: '47 HP' }],
};
