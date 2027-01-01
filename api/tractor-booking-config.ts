export const tractorBookingConfig = {
  searchRadiusKm: 20,
  maxBroadcastDrivers: 10,
  durationHours: [1, 15 / 60, 25 / 60, 30 / 60, 45 / 60, 90 / 60, 2, 3, 4, 6, 8, 24],
  offerAmountsInr: [500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000],
  scheduleDays: 7,
  startTimes: ['06:00', '08:00', '10:00', '12:00', '14:00', '16:00', '18:00'],
} as const;
