import type { TractorManualBlock } from './tractor-manual-block';

type OccupiedInterval = { startAt: Date; durationHours: number };
export type TractorFreeInterval = { startAt: string; endAt: string };

type FreeSlotsInput = {
  date: string;
  startTime: string;
  endTime: string;
  durationHours: number;
  travelBufferMinutes: number;
  bookings: OccupiedInterval[];
  manualBlocks?: TractorManualBlock[] | null;
  now: Date;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function minutesOfDay(time: string): number | null {
  if (time === '24:00') return 1440;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

// Calculate free intervals in India time. Interval ends are exclusive. A
// full-day driver may finish after midnight, matching booking validation.
export function tractorFreeSlots(input: FreeSlotsInput): {
  nextFreeSlot: TractorFreeInterval | null;
  availableIntervals: TractorFreeInterval[];
} {
  const empty = { nextFreeSlot: null, availableIntervals: [] };
  const startMinute = minutesOfDay(input.startTime);
  const endMinute = minutesOfDay(input.endTime);
  const midnight = new Date(`${input.date}T00:00:00+05:30`).getTime();
  const duration = Math.round(input.durationHours * HOUR);
  if (!Number.isFinite(midnight) || startMinute === null || endMinute === null
    || startMinute >= endMinute || duration <= 0 || duration > 24 * HOUR) return empty;

  const dayEnd = midnight + 24 * HOUR;
  const fullDay = startMinute === 0 && endMinute === 1440;
  const windowStart = Math.max(midnight + startMinute * MINUTE, Math.ceil(input.now.getTime() / MINUTE) * MINUTE);
  const windowEnd = midnight + endMinute * MINUTE + (fullDay ? duration : 0);
  if (windowStart >= dayEnd || windowStart >= windowEnd) return empty;
  const buffer = Math.max(0, input.travelBufferMinutes) * MINUTE;
  const occupied = [
    ...input.bookings.map((booking) => ({ start: new Date(booking.startAt).getTime(), hours: booking.durationHours })),
    ...(input.manualBlocks ?? []).map((block) => ({ start: new Date(block.startAt).getTime(), hours: block.durationHours })),
  ].filter((block) => Number.isFinite(block.start) && Number.isFinite(block.hours) && block.hours > 0)
    .map((block) => ({ start: block.start - buffer, end: block.start + Math.round(block.hours * HOUR) + buffer }))
    .filter((block) => block.end > windowStart && block.start < windowEnd)
    .sort((a, b) => a.start - b.start);

  const free: Array<{ start: number; end: number }> = [];
  let cursor = windowStart;
  for (const block of occupied) {
    if (block.start > cursor) free.push({ start: cursor, end: Math.min(block.start, windowEnd) });
    cursor = Math.max(cursor, Math.ceil(block.end / MINUTE) * MINUTE);
    if (cursor >= windowEnd) break;
  }
  if (cursor < windowEnd) free.push({ start: cursor, end: windowEnd });
  const usable = free.filter((slot) => slot.start < dayEnd && slot.end - slot.start >= duration);
  const serialize = (start: number, end: number): TractorFreeInterval => ({
    startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(),
  });
  return {
    nextFreeSlot: usable.length ? serialize(usable[0].start, usable[0].start + duration) : null,
    availableIntervals: usable.map((slot) => serialize(slot.start, slot.end)),
  };
}
