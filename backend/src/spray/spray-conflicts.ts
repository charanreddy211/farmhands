import { EntityManager } from 'typeorm';
import { Booking } from '../requests/booking.entity';
import { User } from '../users/user.entity';
import { SprayBooking } from './spray.entity';
import { currentFarmDate } from '../common/farm-time';

export async function hasSprayConflict(manager: EntityManager, userId: string, start: Date, end: Date): Promise<boolean> {
  return manager.getRepository(SprayBooking).createQueryBuilder('booking')
    .where('booking.operatorId = :userId', { userId })
    .andWhere("(booking.status = 'confirmed' OR (booking.status = 'pending' AND booking.expiresAt > :now))", { now: new Date() })
    .andWhere('booking.startAt < :end AND booking.endAt > :start', { start, end }).getExists();
}

export function requestTimeRange(startDate: string, endDate: string, startAt?: Date | null, durationHours?: number | null, bufferMinutes = 0) {
  if (startAt && durationHours) {
    return {
      start: new Date(startAt.getTime() - bufferMinutes * 60000),
      end: new Date(startAt.getTime() + (durationHours * 60 + bufferMinutes) * 60000),
    };
  }
  const start = new Date(startDate.slice(0, 10) + 'T00:00:00+05:30');
  const end = new Date(new Date(endDate.slice(0, 10) + 'T00:00:00+05:30').getTime() + 86400000);
  return { start, end };
}

export async function otherBookingRanges(manager: EntityManager, user: User): Promise<Array<{ start: Date; end: Date }>> {
  const bookings = await manager.getRepository(Booking).find({
    where: { workerId: user.id, status: 'confirmed' }, relations: { request: true },
  });
  const ranges = bookings.map(({ request }) => requestTimeRange(request.startDate, request.endDate,
      request.serviceType === 'tractor' ? request.startAt : null,
      request.serviceType === 'tractor' ? request.durationHours : null,
      request.serviceType === 'tractor' ? user.tractorTravelBufferMinutes ?? 30 : 0));
  for (const block of user.tractorManualBlocks ?? []) {
    const from = new Date(block.startAt);
    const buffer = (user.tractorTravelBufferMinutes ?? 30) * 60000;
    ranges.push({ start: new Date(from.getTime() - buffer), end: new Date(from.getTime() + block.durationHours * 3600000 + buffer) });
  }
  return ranges;
}

export async function hasOtherBookingConflict(manager: EntityManager, user: User, start: Date, end: Date): Promise<boolean> {
  return (await otherBookingRanges(manager, user)).some((range) => range.start < end && range.end > start);
}

export function validSprayDate(date: string): boolean {
  const value = new Date(date + 'T00:00:00+05:30');
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(value.getTime()) && currentFarmDate(value) === date;
}

