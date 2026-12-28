import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { tractorIntervalsConflict } from './tractor-availability';

export type TractorManualBlock = {
  id: string;
  startAt: string;
  durationHours: number;
  farmerName: string;
};

export function makeTractorManualBlock(startAt: string, durationHours: number, farmerName: string): TractorManualBlock {
  const start = new Date(startAt);
  if (!Number.isFinite(start.getTime()) || start.getTime() < Date.now() - 60000
    || !Number.isInteger(durationHours) || durationHours < 1 || durationHours > 24
    || typeof farmerName !== 'string' || !farmerName.trim() || farmerName.trim().length > 80) {
    throw new BadRequestException('Enter a farmer name, a current or future start time, and 1–24 hours.');
  }
  return { id: randomUUID(), startAt: start.toISOString(), durationHours, farmerName: farmerName.trim() };
}

export function conflictsWithManualBlock(blocks: TractorManualBlock[] | null | undefined, start: Date, hours: number, buffer: number): boolean {
  return (blocks ?? []).some((block) => tractorIntervalsConflict(new Date(block.startAt), block.durationHours, start, hours, buffer));
}
