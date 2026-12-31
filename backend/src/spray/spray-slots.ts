import { BadRequestException } from '@nestjs/common';
import { currentFarmDate } from '../common/farm-time';

export function spraySlots(date: string, now = new Date(), durationMinutes = 60, flexible = false) {
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 720 || durationMinutes % 5 !== 0) {
    throw new BadRequestException('Choose a duration between 5 minutes and 12 hours in 5 minute steps.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Choose a valid date.');
  const midnight = new Date(date + 'T00:00:00+05:30');
  if (!Number.isFinite(midnight.getTime()) || currentFarmDate(midnight) !== date) {
    throw new BadRequestException('Choose a valid date.');
  }
  const step = flexible ? 15 : 60;
  const count = Math.floor((720 - durationMinutes) / step) + 1;
  return Array.from({ length: count }, (_, index) => {
    const start = new Date(midnight.getTime() + (360 + index * step) * 60000);
    const end = new Date(start.getTime() + durationMinutes * 60000);
    return { id: start.toISOString(), startAt: start.toISOString(), endAt: end.toISOString(), available: start > now };
  });
}

export function parseSpraySlot(id: string, now = new Date(), durationMinutes?: number) {
  const start = new Date(id);
  if (!Number.isFinite(start.getTime()) || start.toISOString() !== id) throw new BadRequestException('Choose a valid spray slot.');
  const slot = spraySlots(currentFarmDate(start), now, durationMinutes ?? 60, durationMinutes !== undefined).find((entry) => entry.id === id);
  if (!slot?.available) throw new BadRequestException('This spray slot is unavailable.');
  return { start: new Date(slot.startAt), end: new Date(slot.endAt) };
}

