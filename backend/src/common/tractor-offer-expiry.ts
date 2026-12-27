import { currentFarmDate } from './farm-time';

const MAX_OFFER_AGE_MS = 24 * 60 * 60 * 1000;
export const LIVE_OFFER_WINDOW_MS = 15 * 60 * 1000;

export function tractorOfferExpiresAt(startAt: Date, createdAt: Date): Date {
  const maxExpiry = createdAt.getTime() + MAX_OFFER_AGE_MS;
  // Immediate offers have no morning cutoff. Scheduled offers close at
  // 6 AM India time on their work date, even when sent several days early.
  if (startAt.getTime() <= createdAt.getTime() + LIVE_OFFER_WINDOW_MS) return new Date(maxExpiry);
  const morningCutoff = new Date(`${currentFarmDate(startAt)}T06:00:00+05:30`).getTime();
  return new Date(Math.min(maxExpiry, morningCutoff, startAt.getTime()));
}

export function isLiveTractorOffer(startAt: Date, createdAt: Date): boolean {
  return startAt.getTime() <= createdAt.getTime() + LIVE_OFFER_WINDOW_MS;
}
