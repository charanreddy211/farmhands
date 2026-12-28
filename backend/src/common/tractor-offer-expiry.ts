import { currentFarmDate } from './farm-time';
import { isWithinTractorOnlineHours } from './tractor-availability';

const MAX_OFFER_AGE_MS = 24 * 60 * 60 * 1000;
// The app's immediate request uses the current time. Scheduled slots have
// at least ten minutes of lead time and must retain their selected start.
export const LIVE_OFFER_WINDOW_MS = 5 * 60 * 1000;

export function tractorOfferExpiresAt(startAt: Date, createdAt: Date): Date {
  const maxExpiry = createdAt.getTime() + MAX_OFFER_AGE_MS;
  // Immediate offers have no morning cutoff. Scheduled offers close at
  // 6 AM India time on their work date, even when sent several days early.
  if (startAt.getTime() <= createdAt.getTime() + LIVE_OFFER_WINDOW_MS) return new Date(maxExpiry);
  // A farmer can request an online driver's remaining slots today.
  if (currentFarmDate(startAt) === currentFarmDate(createdAt)) {
    return new Date(Math.min(maxExpiry, startAt.getTime()));
  }
  const morningCutoff = new Date(`${currentFarmDate(startAt)}T06:00:00+05:30`).getTime();
  return new Date(Math.min(maxExpiry, morningCutoff, startAt.getTime()));
}

export function isLiveTractorOffer(startAt: Date, createdAt: Date): boolean {
  return startAt.getTime() <= createdAt.getTime() + LIVE_OFFER_WINDOW_MS;
}

export function canTakeScheduledTractorSlot(driver: {
  tractorOnline: boolean; tractorAvailableDates: string[];
  tractorOnlineStartTime: string; tractorOnlineEndTime: string;
}, startAt: Date, durationHours: number, now = new Date()): boolean {
  const date = currentFarmDate(startAt);
  if (date === currentFarmDate(now) && driver.tractorOnline) return true;
  return driver.tractorAvailableDates?.includes(date) === true
    && isWithinTractorOnlineHours(driver.tractorOnlineStartTime, driver.tractorOnlineEndTime, startAt, durationHours);
}
