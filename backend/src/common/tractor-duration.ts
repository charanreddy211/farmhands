// The API keeps hours for compatibility with existing clients. Bookings use whole minutes.
export function isValidTractorDurationHours(hours: number | undefined | null): hours is number {
  if (typeof hours !== 'number' || !Number.isFinite(hours)) return false;
  const minutes = hours * 60;
  return minutes >= 1 && minutes <= 1440 && Math.abs(minutes - Math.round(minutes)) < 0.000001;
}
