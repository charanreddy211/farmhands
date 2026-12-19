/**
 * How long a driver's last GPS fix remains usable for nearby search and live
 * booking tracking. The mobile app refreshes the fix every 30 seconds while
 * the driver is online, so this window also covers short background or
 * connectivity interruptions.
 */
export const TRACTOR_LOCATION_FRESHNESS_MS = 10 * 60 * 1000;
