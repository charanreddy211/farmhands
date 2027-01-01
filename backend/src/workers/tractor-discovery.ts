import { tractorIntervalsConflict } from '../common/tractor-availability';
import type { TractorManualBlock } from '../common/tractor-manual-block';

export type TractorBusyInterval = {
  startDate: string;
  endDate: string;
  serviceType: string;
  startAt: Date | string | null;
  durationHours: number | null;
};

export type TractorSlot = { time: string; status: 'available' | 'booked' | 'travel' | 'unavailable' };

function minutesOfDay(value: string): number | null {
  if (value === '24:00') return 1440;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

// Discovery and the calendar use the same grid, lead time and half-open intervals.
export function tractorDaySlots(input: {
  date: string; enabled: boolean; startTime: string; endTime: string; durationHours: number;
  bufferMinutes: number; bookings: TractorBusyInterval[]; manualBlocks?: TractorManualBlock[] | null; now: Date;
}): TractorSlot[] {
  const { date, enabled, startTime, endTime, durationHours, bookings, now } = input;
  const first = minutesOfDay(startTime);
  const last = minutesOfDay(endTime);
  if (first === null || last === null || first >= last) return [];
  const midnight = new Date(`${date}T00:00:00+05:30`).getTime();
  if (!Number.isFinite(midnight)) return [];
  const fullDay = first === 0 && last === 1440;
  const intervals = bookings.flatMap((booking) => booking.serviceType === 'tractor' && booking.startAt && booking.durationHours
    ? [{ start: new Date(booking.startAt), hours: booking.durationHours }]
    : []);
  const blockedDay = bookings.some((booking) =>
    (booking.serviceType !== 'tractor' || !booking.startAt || !booking.durationHours)
    && booking.startDate.slice(0, 10) <= date && booking.endDate.slice(0, 10) >= date);
  for (const block of input.manualBlocks ?? []) intervals.push({ start: new Date(block.startAt), hours: block.durationHours });
  const slots: TractorSlot[] = [];
  const minutes = new Set<number>();
  for (let minute = first; minute < last; minute += 15) minutes.add(minute);
  // Include the first usable minute after each reservation or the lead time.
  // This also exposes slots between the calendar's half-hour marks.
  const addMinute = (timestamp: number) => {
    const minute = Math.ceil((timestamp - midnight) / 60000);
    if (Number.isFinite(minute) && minute >= first && minute < last) minutes.add(minute);
  };
  addMinute(now.getTime() + 10 * 60000);
  for (const interval of intervals) {
    addMinute(interval.start.getTime() + (interval.hours * 60 + input.bufferMinutes) * 60000);
  }
  for (const minute of [...minutes].sort((a, b) => a - b)) {
    const start = new Date(midnight + minute * 60000);
    let status: TractorSlot['status'] = !enabled || (!fullDay && minute + Math.round(durationHours * 60) > last)
      || start.getTime() < now.getTime() + 10 * 60000 ? 'unavailable' : 'available';
    if (blockedDay || intervals.some((interval) => tractorIntervalsConflict(interval.start, interval.hours, start, durationHours, 0))) {
      status = 'booked';
    } else if (status === 'available' && intervals.some((interval) =>
      tractorIntervalsConflict(interval.start, interval.hours, start, durationHours, input.bufferMinutes))) {
      status = 'travel';
    }
    const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    slots.push({ time, status });
  }
  return slots;
}
