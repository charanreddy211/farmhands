export type OnboardingRole = 'farmer' | 'labour' | 'tractor';
export type LabourService = 'labour' | 'tractor';
export type DriverMode = 'tractor_driver' | 'driver_only';
export type TractorRateType = 'hour' | 'acre' | 'day';
export type SetupStep =
  | 'role'
  | 'language'
  | 'service'
  | 'driverMode'
  | 'tractor'
  | 'rates'
  | 'documents'
  | 'verification'
  | 'farmer';

