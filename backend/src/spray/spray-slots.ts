import { BadRequestException } from '@nestjs/common';
import { currentFarmDate } from '../common/farm-time';

export function spraySlots(date: string, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Choose a valid date.');
  const midnight = new Date(date + 'T00:00:00+05:30');
  if (!Number.isFinite(midnight.getTime()) || currentFarmDate(midnight) !== date) {
    throw new BadRequestException('Choose a valid date.');
  }
  return Array.from({ length: 12 }, (_, index) => {
    const start = new Date(midnight.getTime() + (index + 6) * 3600000);
    const end = new Date(start.getTime() + 3600000);
    return { id: start.toISOString(), startAt: start.toISOString(), endAt: end.toISOString(), available: start > now };
  });
}

export function parseSpraySlot(id: string, now = new Date()) {
  const start = new Date(id);
  if (!Number.isFinite(start.getTime()) || start.toISOString() !== id) throw new BadRequestException('Choose a valid spray slot.');
  const slot = spraySlots(currentFarmDate(start), now).find((entry) => entry.id === id);
  if (!slot?.available) throw new BadRequestException('This spray slot is unavailable.');
  return { start: new Date(slot.startAt), end: new Date(slot.endAt) };
}

