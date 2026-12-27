function timeInMinutes(value: string): number | null {
  if (value === '24:00') return 24 * 60;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function farmTimeInMinutes(value: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  return hour * 60 + minute;
}

export function isWithinTractorOnlineHours(
  startTime: string,
  endTime: string,
  startAt: Date,
  durationHours: number,
): boolean {
  const windowStart = timeInMinutes(startTime);
  const windowEnd = timeInMinutes(endTime);
  if (windowStart === null || windowEnd === null || windowStart >= windowEnd) return false;
  if (windowStart === 0 && windowEnd === 24 * 60) return durationHours > 0 && durationHours <= 24;
  const requestStart = farmTimeInMinutes(startAt);
  const requestEnd = requestStart + durationHours * 60;
  return requestStart >= windowStart && requestEnd <= windowEnd && requestEnd <= 24 * 60;
}

export function tractorIntervalsConflict(
  existingStartAt: Date,
  existingDurationHours: number,
  requestedStartAt: Date,
  requestedDurationHours: number,
  travelBufferMinutes: number,
): boolean {
  const bufferMilliseconds = travelBufferMinutes * 60 * 1000;
  const existingStart = existingStartAt.getTime();
  const existingEnd = existingStart + existingDurationHours * 60 * 60 * 1000;
  const requestedStart = requestedStartAt.getTime();
  const requestedEnd = requestedStart + requestedDurationHours * 60 * 60 * 1000;
  return existingStart - bufferMilliseconds < requestedEnd
    && existingEnd + bufferMilliseconds > requestedStart;
}
