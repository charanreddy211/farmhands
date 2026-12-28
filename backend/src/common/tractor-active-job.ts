import type { Repository } from 'typeorm';
import type { Booking } from '../requests/booking.entity';
import type { FarmLocation } from '../users/user.entity';
import { currentFarmDate } from './farm-time';

export type ActiveTractorJob = {
  workerId: string;
  startAt: Date;
  durationHours: number;
  farm: FarmLocation | null;
};

// Only a job with a known, future estimated end can suggest a later slot.
export async function activeTractorJobs(bookings: Repository<Booking>, now: Date, workerId?: string): Promise<ActiveTractorJob[]> {
  const query = bookings.createQueryBuilder('booking')
    .innerJoin('booking.request', 'request')
    .select('booking.workerId', 'workerId')
    .addSelect('request.startAt', 'startAt')
    .addSelect('request.durationHours', 'durationHours')
    .addSelect('request.farmLocationSnapshot', 'farm')
    .where('booking.status = :status', { status: 'confirmed' })
    .andWhere('request.serviceType = :type', { type: 'tractor' })
    .andWhere('booking.tractorProgress IN (:...progress)', { progress: ['on_the_way', 'arrived', 'working'] })
    .andWhere('request.startAt IS NOT NULL AND request.durationHours > 0')
    .andWhere(`request."startAt" + request."durationHours" * interval '1 hour' > :now`, { now })
    .andWhere('request.startDate <= :today', { today: currentFarmDate(now) });
  if (workerId) query.andWhere('booking.workerId = :workerId', { workerId });
  return query.orderBy('request.startAt', 'DESC').getRawMany<ActiveTractorJob>();
}

export function hasLaterSlotAfterActiveJob(jobs: ActiveTractorJob[], startAt: Date, bufferMinutes: number): boolean {
  return jobs.length > 0 && jobs.every((job) => new Date(job.startAt).getTime() + job.durationHours * 3600000
    + Math.max(0, bufferMinutes) * 60000 <= startAt.getTime());
}
