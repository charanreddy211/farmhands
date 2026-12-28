import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { isValidTractorDurationHours } from '../common/tractor-duration';
import { TRACTOR_LOCATION_FRESHNESS_MS } from '../tractor-location.constants';
import { Booking } from '../requests/booking.entity';
import { RequestRecipient } from '../requests/request-recipient.entity';
import { RequestEntity } from '../requests/request.entity';
import { CreateWorkerSearchAlertDto } from './dto/create-worker-search-alert.dto';
import { CreateWorkerReviewDto } from './dto/create-worker-review.dto';
import { CreateFarmerReviewDto } from './dto/create-farmer-review.dto';
import { SaveWorkerDto } from './dto/save-worker.dto';
import { WorkerReview } from './worker-review.entity';
import { FarmerReview } from './farmer-review.entity';
import { WorkerSearchAlert } from './worker-search-alert.entity';
import { SavedWorker } from './saved-worker.entity';
import { LabourGroup } from '../groups/labour-group.entity';
import { labourAvailabilityCapacity, labourAvailabilityRangeCapacity, labourGroupCapacity } from '../groups/group-capacity';
import { distanceInKm } from '../common/distance';
import { PlacesService } from '../places/places.service';
import { currentFarmDate, filterCurrentAvailabilityDates, isReviewReminderDue, isSameDayAvailabilityOpen } from '../common/farm-time';
import { isWithinTractorOnlineHours, tractorIntervalsConflict } from '../common/tractor-availability';
import { tractorFreeSlots } from '../common/tractor-free-slots';
import { allowedFarmWorkSkills } from './farm-work-skills';
import { NotificationsService } from '../notifications/notifications.service';
import { MediaService } from '../media/media.service';
import { tractorDaySlots } from './tractor-discovery';
import { activeTractorJobs } from '../common/tractor-active-job';

type WorkerSearchInput = {
  from?: string;
  to?: string;
  latitude?: string;
  longitude?: string;
  maxDistanceKm?: string;
  minRating?: string;
  skill?: string;
  query?: string;
  farmerId?: string;
  workedWithMe: boolean;
  serviceType?: 'labour' | 'tractor';
  tractorMode?: 'with_tractor' | 'driver_only' | 'all';
  durationHours?: string;
  startAt?: string;
  date?: string;
  page?: string;
  pageSize?: string;
};

const DISTANCE_RANGES_KM = [3, 5, 7, 10, 15, 20] as const;
const DISTANCE_EPSILON_KM = 1e-9;
const DEFAULT_SEARCH_PAGE_SIZE = 100;
const MAX_SEARCH_PAGE_SIZE = 100;
// Protect the API from loading an unbounded candidate set while the product
// still uses application-side distance and availability rules. The query-plan
// benchmark documents when this ceiling should be replaced by a spatial index.
const MAX_SEARCH_CANDIDATES = 5000;
const MAX_ROUTE_DESTINATIONS_PER_SEARCH = 100;

function isWithinDistance(distanceKm: number, radiusKm: number): boolean {
  return distanceKm <= radiusKm + DISTANCE_EPSILON_KM;
}

function isValidCoordinates(latitude: number | null, longitude: number | null): boolean {
  return typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

function approximateMapPosition(center: { latitude: number; longitude: number }, point: { latitude: number; longitude: number }, radiusKm: number) {
  const eastKm = (point.longitude - center.longitude) * 111.32 * Math.cos(center.latitude * Math.PI / 180);
  const northKm = (point.latitude - center.latitude) * 111.32;
  const gridPercent = (offsetKm: number) => {
    const percent = Math.max(8, Math.min(92, 50 + (offsetKm / radiusKm) * 50));
    return Math.round(percent / 5) * 5;
  };
  return { x: gridPercent(eastKm), y: gridPercent(-northKm) };
}

function parseDate(value: string | undefined, field: string): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException(`${field} must use YYYY-MM-DD.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} must be a valid calendar date.`);
  }
  return date;
}

function eachDate(from: Date, to: Date): string[] {
  const dates: string[] = [];
  for (const day = new Date(from); day <= to; day.setUTCDate(day.getUTCDate() + 1)) {
    dates.push(day.toISOString().slice(0, 10));
  }
  return dates;
}

function dateKey(value: string | Date): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function parseNumber(value: string | undefined, name: string, minimum: number, maximum: number): number | undefined {
  if (value === undefined || value === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new BadRequestException(`${name} must be between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

function parseInteger(value: string | undefined, name: string, minimum: number, maximum: number, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new BadRequestException(`${name} must be a whole number between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

type SearchBooking = {
  workerId: string;
  startDate: string | Date;
  endDate: string | Date;
  serviceType: 'labour' | 'tractor';
  startAt: Date | null;
  durationHours: number | null;
};

function getTractorFreeSlots(worker: User, date: string, durationHours: number, bookings: SearchBooking[], now: Date, workingToday = false) {
  const live = date === currentFarmDate(now) && worker.tractorOnline;
  if (worker.tractorInRepair || (!live && !workingToday && !worker.tractorAvailableDates?.includes(date))) {
    return { nextFreeSlot: null, availableIntervals: [] };
  }
  const occupied = bookings.flatMap((booking) => {
    if (booking.serviceType === 'tractor' && booking.startAt && booking.durationHours) {
      return [{ startAt: new Date(booking.startAt), durationHours: booking.durationHours }];
    }
    // Legacy bookings without times block their entire date range.
    const start = new Date(`${dateKey(booking.startDate)}T00:00:00+05:30`);
    const end = new Date(`${dateKey(booking.endDate)}T00:00:00+05:30`).getTime() + 86400000;
    return Number.isFinite(start.getTime()) && end > start.getTime()
      ? [{ startAt: start, durationHours: (end - start.getTime()) / 3600000 }] : [];
  });
  return tractorFreeSlots({
    date, durationHours, now: new Date(now.getTime() + 10 * 60000),
    startTime: live ? '00:00' : worker.tractorOnlineStartTime,
    endTime: live ? '24:00' : worker.tractorOnlineEndTime,
    travelBufferMinutes: worker.tractorTravelBufferMinutes ?? 30,
    bookings: occupied, manualBlocks: worker.tractorManualBlocks,
  });
}

@Injectable()
export class WorkersService {
  private readonly logger = new Logger(WorkersService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(WorkerReview) private readonly reviews: Repository<WorkerReview>,
    @InjectRepository(FarmerReview) private readonly farmerReviews: Repository<FarmerReview>,
    @InjectRepository(WorkerSearchAlert) private readonly alerts: Repository<WorkerSearchAlert>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(SavedWorker) private readonly savedWorkers: Repository<SavedWorker>,
    @InjectRepository(RequestRecipient) private readonly recipients: Repository<RequestRecipient>,
    @InjectRepository(LabourGroup) private readonly labourGroups: Repository<LabourGroup>,
    private readonly dataSource: DataSource,
    private readonly places: PlacesService,
    private readonly notifications: NotificationsService,
    private readonly media: MediaService,
  ) {}

  async tractorAvailability(farmerId: string, driverId: string, date?: string, duration?: string) {
    const day = parseDate(date, 'date');
    const hours = parseNumber(duration, 'durationHours', 1 / 60, 24) ?? 1;
    if (!isValidTractorDurationHours(hours)) throw new BadRequestException('Choose a duration in whole minutes.');
    if (!day || !date || date < currentFarmDate()) throw new BadRequestException('Choose today or a future date.');
    const [farmer, driver] = await Promise.all([
      this.users.findOne({ where: { id: farmerId } }),
      this.users.findOne({ where: { id: driverId } }),
    ]);
    if (!farmer?.roles.includes('farmer') && farmerId !== driverId) {
      throw new ForbiddenException('Only farmers can view driver availability.');
    }
    if (!driver?.tractorServiceMode || driver.tractorInRepair) throw new NotFoundException('Driver unavailable.');
    const workingToday = date === currentFarmDate()
      && (await activeTractorJobs(this.bookings, new Date(), driverId)).length > 0;
    const enabled = driver.tractorAvailableDates?.includes(date) === true
      || (date === currentFarmDate() && driver.tractorOnline) || workingToday;
    const liveToday = date === currentFarmDate() && driver.tractorOnline;
    const previousDay = new Date(day.getTime() - 86400000).toISOString().slice(0, 10);
    const nextDay = new Date(day.getTime() + 2 * 86400000).toISOString().slice(0, 10);
    const bookings = await this.bookings.createQueryBuilder('booking')
      .innerJoinAndSelect('booking.request', 'request')
      .where('booking.workerId = :driverId AND booking.status = :status', { driverId, status: 'confirmed' })
      .andWhere('request.startDate <= :nextDay AND request.endDate >= :previousDay', { nextDay, previousDay })
      .getMany();
    const slots = tractorDaySlots({ date, enabled,
      startTime: liveToday ? '00:00' : driver.tractorOnlineStartTime,
      endTime: liveToday ? '24:00' : driver.tractorOnlineEndTime,
      durationHours: hours, bufferMinutes: driver.tractorTravelBufferMinutes ?? 30,
      bookings: bookings.map((booking) => booking.request), manualBlocks: driver.tractorManualBlocks, now: new Date(),
    });
    const occupied = bookings.map((booking) => ({
      workerId: driverId, startDate: booking.request.startDate, endDate: booking.request.endDate,
      serviceType: booking.request.serviceType, startAt: booking.request.startAt,
      durationHours: booking.request.durationHours,
    }));
    return { date, slots, ...getTractorFreeSlots(driver, date, hours, occupied, new Date(), workingToday) };
  }

  private async notifySavedWorkerAvailability(farmerId: string): Promise<void> {
    const savedWorkers = await this.savedWorkers.find({
      where: { farmerId, notifyWhenAvailable: true },
      relations: { worker: true },
    });
    const today = currentFarmDate();
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const saved of savedWorkers) {
      const availableToday = saved.worker.labourAvailable
        && filterCurrentAvailabilityDates(saved.worker.labourAvailableDates).includes(today);
      if (!availableToday || (saved.lastNotifiedAt && saved.lastNotifiedAt.getTime() > cutoff)) continue;
      const workerName = `${saved.worker.firstName} ${saved.worker.lastName}`.trim() || 'Your saved worker';
      await this.notifications.sendToUsers([farmerId], {
        title: `${workerName} is free today`,
        body: 'A saved worker is available. Open Saved workers to check the latest status.',
        data: { type: 'availability', recipientRole: 'farmer', workerId: saved.workerId, from: today, to: today },
        channelId: 'default',
      });
      saved.lastNotifiedAt = new Date();
      await this.savedWorkers.save(saved);
    }
  }

  async submitReview(input: CreateWorkerReviewDto) {
    await this.completePastBookings();
    const [farmer, worker, booking] = await Promise.all([
      this.users.findOne({ where: { id: input.farmerId } }),
      this.users.findOne({ where: { id: input.workerId } }),
      this.bookings.findOne({
        where: { requestId: input.requestId, workerId: input.workerId },
        relations: { request: true },
      }),
    ]);
    if (!farmer) throw new NotFoundException('Farmer profile not found.');
    if (!farmer.roles.includes('farmer')) throw new ForbiddenException('Only farmer profiles can review workers.');
    if (!worker || !worker.roles.includes('labour')) throw new NotFoundException('Worker profile not found.');
    if (!booking || booking.farmerId !== input.farmerId) {
      throw new ForbiddenException('This booking does not belong to this farmer.');
    }
    if (booking.status !== 'completed' || !isReviewReminderDue(booking.request.endDate)) {
      throw new BadRequestException('Feedback is available after 5 a.m. the day after the booking ends.');
    }
    if (input.peopleAttended > booking.peopleCount) {
      throw new BadRequestException('People who attended cannot exceed the number requested.');
    }
    if ((input.attendanceStatus === 'all_attended' || input.attendanceStatus === 'everything_fine')
      && input.peopleAttended !== booking.peopleCount) {
      throw new BadRequestException('Record the full requested group for this attendance option.');
    }
    if (input.attendanceStatus === 'fewer_attended'
      && (input.peopleAttended < 1 || input.peopleAttended >= booking.peopleCount)) {
      throw new BadRequestException('Choose a number below the requested group size.');
    }
    if (input.attendanceStatus === 'nobody_showed' && input.peopleAttended !== 0) {
      throw new BadRequestException('Set the number who attended to zero.');
    }
    return this.dataSource.transaction(async (manager) => {
      const lockedBooking = await manager.getRepository(Booking).findOne({
        where: { requestId: input.requestId, workerId: input.workerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedBooking || lockedBooking.farmerId !== input.farmerId || lockedBooking.status !== 'completed'
        || !isReviewReminderDue(booking.request.endDate)) {
        throw new BadRequestException('This booking is not available for feedback yet.');
      }
      if (await manager.getRepository(WorkerReview).exist({
        where: { requestId: input.requestId, workerId: input.workerId },
      })) {
        throw new BadRequestException('This booking has already been rated.');
      }
      const review = manager.getRepository(WorkerReview).create({
        requestId: input.requestId,
        workerId: input.workerId,
        farmerId: input.farmerId,
        rating: input.rating,
        comment: input.comment?.trim() ?? '',
        attendanceStatus: input.attendanceStatus,
        peopleNeeded: booking.peopleCount,
        peopleAttended: input.peopleAttended,
        tags: [...new Set(input.tags)],
      });
      await manager.getRepository(WorkerReview).save(review);

      if (input.saveWorker) {
        const savedRepository = manager.getRepository(SavedWorker);
        const saved = await savedRepository.findOne({
          where: { farmerId: input.farmerId, workerId: input.workerId },
        });
        await savedRepository.save(savedRepository.create({
          farmerId: input.farmerId,
          workerId: input.workerId,
          notifyWhenAvailable: saved?.notifyWhenAvailable ?? false,
          ...(saved ? { createdAt: saved.createdAt } : {}),
        }));
      } else {
        await manager.getRepository(SavedWorker).delete({
          farmerId: input.farmerId,
          workerId: input.workerId,
        });
      }
      return { id: review.id, saved: Boolean(input.saveWorker) };
    });
  }

  async getBookingReview(requestId: string, workerId: string, farmerId: string) {
    await this.completePastBookings();
    const booking = await this.bookings.findOne({ where: { requestId, workerId }, relations: { request: true } });
    if (!booking) throw new NotFoundException('Booking not found.');
    if (booking.farmerId !== farmerId) throw new ForbiddenException('This booking does not belong to this farmer.');
    const review = await this.reviews.findOne({ where: { requestId, workerId, farmerId } });
    return {
      canRate: booking.status === 'completed' && isReviewReminderDue(booking.request.endDate),
      review: review ? {
        id: review.id,
        rating: review.rating,
        attendanceStatus: review.attendanceStatus,
        peopleNeeded: review.peopleNeeded,
        peopleAttended: review.peopleAttended,
        tags: review.tags,
        createdAt: review.createdAt,
      } : null,
    };
  }

  async getReceivedReviews(userId: string, role: 'farmer' | 'labour') {
    if (role === 'farmer') {
      const rows = await this.reviews.createQueryBuilder('review')
        .innerJoin(User, 'reviewer', 'reviewer.id = review.workerId')
        .select(['review.id AS "id"', 'review.rating AS "rating"', 'review.comment AS "comment"', 'review.tags AS "tags"', 'review.createdAt AS "createdAt"', 'reviewer.firstName AS "reviewerName"'])
        .where('review.farmerId = :userId', { userId })
        .orderBy('review.createdAt', 'DESC')
        .getRawMany();
      const averageRating = rows.length ? Math.round(rows.reduce((sum, row) => sum + Number(row.rating), 0) / rows.length * 10) / 10 : null;
      return { averageRating, reviewCount: rows.length, reviews: rows };
    }
    const rows = await this.farmerReviews.createQueryBuilder('review')
      .innerJoin(User, 'reviewer', 'reviewer.id = review.workerId')
      .select(['review.id AS "id"', 'review.rating AS "rating"', 'review.comment AS "comment"', 'review.tags AS "tags"', 'review.paymentStatus AS "paymentStatus"', 'review.createdAt AS "createdAt"', 'reviewer.firstName AS "reviewerName"'])
      .where('review.farmerId = :userId', { userId })
      .orderBy('review.createdAt', 'DESC')
      .getRawMany();
    const averageRating = rows.length ? Math.round(rows.reduce((sum, row) => sum + Number(row.rating), 0) / rows.length * 10) / 10 : null;
    return { averageRating, reviewCount: rows.length, reviews: rows };
  }

  async submitFarmerReview(input: CreateFarmerReviewDto) {
    await this.completePastBookings();
    const [worker, farmer, booking] = await Promise.all([
      this.users.findOne({ where: { id: input.workerId } }),
      this.users.findOne({ where: { id: input.farmerId } }),
      this.bookings.findOne({
        where: { requestId: input.requestId, workerId: input.workerId },
        relations: { request: true },
      }),
    ]);
    if (!worker || !worker.roles.includes('labour')) throw new ForbiddenException('Only worker profiles can review farmers.');
    if (!farmer || !farmer.roles.includes('farmer')) throw new NotFoundException('Farmer profile not found.');
    if (!booking || booking.farmerId !== input.farmerId) {
      throw new ForbiddenException('This booking does not belong to this worker.');
    }
    if (booking.status !== 'completed' || !isReviewReminderDue(booking.request.endDate)) {
      throw new BadRequestException('Feedback is available after 5 a.m. the day after the booking ends.');
    }

    return this.dataSource.transaction(async (manager) => {
      const lockedBooking = await manager.getRepository(Booking).findOne({
        where: { requestId: input.requestId, workerId: input.workerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedBooking || lockedBooking.farmerId !== input.farmerId || lockedBooking.status !== 'completed'
        || !isReviewReminderDue(booking.request.endDate)) {
        throw new BadRequestException('This booking is not available for feedback yet.');
      }
      const repository = manager.getRepository(FarmerReview);
      if (await repository.exist({ where: { requestId: input.requestId, workerId: input.workerId } })) {
        throw new BadRequestException('Feedback for this booking has already been submitted.');
      }
      const review = repository.create({
        requestId: input.requestId,
        workerId: input.workerId,
        farmerId: input.farmerId,
        rating: input.rating,
        comment: input.comment?.trim() ?? '',
        paymentStatus: input.paymentStatus ?? null,
        tags: input.tags ?? [],
      });
      await repository.save(review);
      return { id: review.id };
    });
  }

  async getBookingFarmerReview(requestId: string, workerId: string, actorId: string) {
    await this.completePastBookings();
    const booking = await this.bookings.findOne({ where: { requestId, workerId }, relations: { request: true } });
    if (!booking) throw new NotFoundException('Booking not found.');
    if (actorId !== booking.workerId) throw new ForbiddenException('This booking does not belong to this worker.');
    const review = await this.farmerReviews.findOne({ where: { requestId, workerId, farmerId: booking.farmerId } });
    return {
      canRate: booking.status === 'completed' && isReviewReminderDue(booking.request.endDate),
      review: review ? {
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        paymentStatus: review.paymentStatus,
        tags: review.tags,
        createdAt: review.createdAt,
      } : null,
    };
  }

  async getFarmerRatingSummary(farmerId: string) {
    const farmer = await this.users.findOne({ where: { id: farmerId } });
    if (!farmer || !farmer.roles.includes('farmer')) throw new NotFoundException('Farmer profile not found.');
    const [stats, reviews] = await Promise.all([
      this.farmerReviews.createQueryBuilder('review')
        .select('AVG(review.rating)', 'averageRating')
        .addSelect('COUNT(review.id)', 'reviewCount')
        .where('review.farmerId = :farmerId', { farmerId })
        .getRawOne<{ averageRating: string | null; reviewCount: string }>(),
      this.farmerReviews.createQueryBuilder('review')
        .innerJoin(User, 'worker', 'worker.id = review.workerId')
        .select([
          'review.id AS "id"',
          'review.rating AS "rating"',
          'review.comment AS "comment"',
          'review.createdAt AS "createdAt"',
          `TRIM(CONCAT(worker."firstName", ' ', worker."lastName")) AS "workerName"`,
        ])
        .where('review.farmerId = :farmerId', { farmerId })
        .orderBy('review.createdAt', 'DESC')
        .take(5)
        .getRawMany<{ id: string; rating: number; comment: string; createdAt: Date; workerName: string }>(),
    ]);
    const average = stats?.averageRating === null || stats?.averageRating === undefined
      ? null
      : Math.round(Number(stats.averageRating) * 10) / 10;
    return { averageRating: average, reviewCount: Number(stats?.reviewCount ?? 0), reviews };
  }

  async listSavedWorkers(farmerId: string, freeTodayOnly = false) {
    const farmer = await this.users.findOne({ where: { id: farmerId } });
    if (!farmer) throw new NotFoundException('Farmer profile not found.');
    if (!farmer.roles.includes('farmer')) throw new ForbiddenException('Only farmer profiles can view saved workers.');

    const [saved, bookings] = await Promise.all([
      this.savedWorkers.find({ where: { farmerId } }),
      this.bookings.find({
        where: { farmerId, status: In(['confirmed', 'completed']) },
        relations: { worker: true, request: true },
        order: { confirmedAt: 'DESC' },
      }),
    ]);
    const savedByWorker = new Map(saved.map((item) => [item.workerId, item]));
    const workersById = new Map<string, User>();
    const lastBookingByWorker = new Map<string, Booking>();
    for (const booking of bookings) {
      if (!savedByWorker.has(booking.workerId)) continue;
      workersById.set(booking.workerId, booking.worker);
      if (!lastBookingByWorker.has(booking.workerId)) lastBookingByWorker.set(booking.workerId, booking);
    }
    const savedOnlyIds = saved.map((item) => item.workerId).filter((id) => !workersById.has(id));
    if (savedOnlyIds.length) {
      const savedOnlyWorkers = await this.users.find({ where: { id: In(savedOnlyIds) } });
      for (const worker of savedOnlyWorkers) workersById.set(worker.id, worker);
    }

    const ids = [...workersById.keys()];
    const today = currentFarmDate();
    const activeBookings = ids.length ? await this.bookings.find({
      where: { workerId: In(ids), status: 'confirmed' },
      relations: { request: true },
    }) : [];
    const activeByWorker = new Map<string, Booking[]>();
    for (const booking of activeBookings) {
      const list = activeByWorker.get(booking.workerId) ?? [];
      list.push(booking);
      activeByWorker.set(booking.workerId, list);
    }
    const stats = ids.length ? await this.reviews.createQueryBuilder('review')
      .select('review.workerId', 'workerId')
      .addSelect('AVG(review.rating)', 'averageRating')
      .addSelect('COUNT(review.id)', 'reviewCount')
      .where('review.workerId IN (:...ids)', { ids })
      .groupBy('review.workerId')
      .getRawMany<{ workerId: string; averageRating: string; reviewCount: string }>() : [];
    const statsByWorker = new Map(stats.map((row) => [row.workerId, {
      rating: Math.round(Number(row.averageRating) * 10) / 10,
      reviewCount: Number(row.reviewCount),
    }]));
    const myReviewRows = ids.length ? await this.reviews.createQueryBuilder('review')
      .select('review.workerId', 'workerId')
      .addSelect('COUNT(review.id)', 'count')
      .where('review.farmerId = :farmerId', { farmerId })
      .andWhere('review.workerId IN (:...ids)', { ids })
      .groupBy('review.workerId')
      .getRawMany<{ workerId: string; count: string }>() : [];
    const myReviewCounts = new Map(myReviewRows.map((row) => [row.workerId, Number(row.count)]));
    const latestReviewRows = ids.length ? await this.reviews.createQueryBuilder('review')
      .innerJoin(User, 'farmer', 'farmer.id = review.farmerId')
      .select([
        'review.workerId AS "workerId"',
        'review.rating AS rating',
        'review.comment AS comment',
        'review.createdAt AS "createdAt"',
        'farmer.firstName AS "farmerFirstName"',
        'farmer.lastName AS "farmerLastName"',
      ])
      .where('review.workerId IN (:...ids)', { ids })
      .orderBy('review.createdAt', 'DESC')
      .getRawMany<{
        workerId: string;
        rating: number;
        comment: string;
        createdAt: Date;
        farmerFirstName: string;
        farmerLastName: string;
      }>() : [];
    const latestReviewByWorker = new Map<string, typeof latestReviewRows[number]>();
    for (const review of latestReviewRows) {
      if (!latestReviewByWorker.has(review.workerId)) latestReviewByWorker.set(review.workerId, review);
    }

    return [...workersById.values()]
      .filter((worker) => worker.roles.includes('labour'))
      .map((worker) => {
        const active = activeByWorker.get(worker.id) ?? [];
        const freeToday = isSameDayAvailabilityOpen() && worker.labourAvailable && !active.some((booking) =>
          booking.request.startDate <= today && booking.request.endDate >= today);
        const bookedThroughDates = active
          .map(({ request }) => request.endDate)
          .filter((endDate) => endDate >= today)
          .sort();
        const bookedThrough = bookedThroughDates[bookedThroughDates.length - 1] ?? null;
        const savedWorker = savedByWorker.get(worker.id);
        const statsForWorker = statsByWorker.get(worker.id);
        const latestBooking = lastBookingByWorker.get(worker.id);
        const latestReview = latestReviewByWorker.get(worker.id);
        return {
          id: worker.id,
          name: `${worker.firstName} ${worker.lastName}`.trim(),
          area: worker.labourArea,
          skills: allowedFarmWorkSkills(worker.labourSkills),
          dailyRate: null,
          travelRadius: worker.labourTravelRadius,
          available: freeToday,
          availableDates: filterCurrentAvailabilityDates(worker.labourAvailableDates),
          labourShift: worker.labourShift,
          rating: statsForWorker?.rating ?? null,
          reviewCount: statsForWorker?.reviewCount ?? 0,
          myReviewCount: myReviewCounts.get(worker.id) ?? 0,
          distanceKm: null,
          latestReview: latestReview ? {
            rating: Number(latestReview.rating),
            comment: latestReview.comment,
            farmerName: `${latestReview.farmerFirstName} ${latestReview.farmerLastName}`.trim(),
            createdAt: latestReview.createdAt,
          } : null,
          profileImageUrl: this.media.toClientUrl(worker.profileImageUrl),
          saved: Boolean(savedWorker),
          notifyWhenAvailable: savedWorker?.notifyWhenAvailable ?? false,
          bookedThrough,
          lastWorkedAt: latestBooking?.request.endDate ?? null,
        };
      })
      .filter((worker) => !freeTodayOnly || worker.available)
      .sort((left, right) => Number(right.available) - Number(left.available) || left.name.localeCompare(right.name));
  }

  async removeSavedWorker(farmerId: string, workerId: string) {
    const result = await this.savedWorkers.delete({ farmerId, workerId });
    if (!result.affected) throw new NotFoundException('Saved worker not found.');
    return { saved: false, workerId };
  }

  async updateSavedWorkerAlert(farmerId: string, workerId: string, input: SaveWorkerDto) {
    const saved = await this.savedWorkers.findOne({ where: { farmerId, workerId } });
    if (!saved) throw new NotFoundException('Save this worker before changing availability alerts.');
    saved.notifyWhenAvailable = input.notifyWhenAvailable;
    if (!input.notifyWhenAvailable) saved.lastNotifiedAt = null;
    await this.savedWorkers.save(saved);
    return { workerId, notifyWhenAvailable: saved.notifyWhenAvailable };
  }

  private async completePastBookings(): Promise<void> {
    await this.bookings.createQueryBuilder()
      .update()
      .set({ status: 'completed' })
      .where(`"status" = 'confirmed'`)
      .andWhere(`"requestId" IN (SELECT "id" FROM "labour_requests" WHERE "serviceType" <> 'tractor' AND "endDate" < :today)`, {
        today: currentFarmDate(),
      })
      .execute();
  }

  async saveAlert(input: CreateWorkerSearchAlertDto): Promise<{ saved: true }> {
    const from = parseDate(input.from, 'from');
    const to = parseDate(input.to, 'to');
    if (!from || !to || to < from || eachDate(from, to).length > 31) {
      throw new BadRequestException('Choose a valid date range of 31 days or fewer.');
    }
    if ((input.latitude === undefined) !== (input.longitude === undefined)) {
      throw new BadRequestException('Provide both latitude and longitude.');
    }
    if (input.maxDistanceKm !== undefined && input.maxDistanceKm !== null
      && !DISTANCE_RANGES_KM.some((range) => range === input.maxDistanceKm)) {
      throw new BadRequestException('Choose 3, 5, 7, 10, 15 or 20 km.');
    }
    if (input.maxDistanceKm !== undefined && input.maxDistanceKm !== null && input.latitude === undefined) {
      throw new BadRequestException('Enable location before saving a distance alert.');
    }
    if (!await this.users.exist({ where: { id: input.farmerId } })) {
      throw new BadRequestException('Farmer profile not found.');
    }
    await this.alerts.save(this.alerts.create({
      farmerId: input.farmerId,
      from: input.from,
      to: input.to,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      maxDistanceKm: input.maxDistanceKm ?? null,
      minRating: input.minRating ?? null,
      skill: input.skill?.trim() || null,
      query: input.query?.trim() || null,
      workedWithMe: input.workedWithMe ?? false,
    }));
    return { saved: true };
  }

  async listAlerts(farmerId: string) {
    await this.completePastBookings();
    await this.notifySavedWorkerAvailability(farmerId);
    const farmer = await this.users.findOne({ where: { id: farmerId } });
    if (!farmer) throw new NotFoundException('Farmer profile not found.');
    if (!farmer.roles.includes('farmer')) throw new ForbiddenException('Only farmer profiles can view alerts.');

    const [bookings, expiredRecipients, savedSearches, completedBookings] = await Promise.all([
      this.bookings.find({
        where: { farmerId },
        relations: { worker: true, request: true },
        order: { confirmedAt: 'DESC' },
        take: 30,
      }),
      this.recipients.find({
        where: { status: 'expired', request: { farmerId } },
        relations: { worker: true, request: true },
        order: { respondedAt: 'DESC' },
        take: 30,
      }),
      this.alerts.find({ where: { farmerId }, order: { createdAt: 'DESC' }, take: 10 }),
      this.bookings.find({
        where: { farmerId, status: 'completed' },
        relations: { worker: true, request: true },
        order: { confirmedAt: 'DESC' },
        take: 50,
      }),
    ]);

    const events: Array<{
      id: string;
      type: 'accepted' | 'cancelled' | 'completed' | 'expired' | 'availability' | 'review';
      title: string;
      message: string;
      createdAt: string;
      requestId?: string;
      workerId?: string;
      from?: string;
      to?: string;
    }> = bookings.map((booking) => {
      const workerName = `${booking.worker.firstName} ${booking.worker.lastName}`.trim();
      const status = booking.request.serviceType !== 'tractor' && booking.status === 'confirmed' && booking.request.endDate < currentFarmDate()
        ? 'completed'
        : booking.status;
      const title = status === 'confirmed' ? `${workerName} accepted`
        : status === 'cancelled' ? `${workerName} cancelled`
          : `${workerName} finished the job`;
      const dates = booking.request.startDate === booking.request.endDate
        ? booking.request.startDate
        : `${booking.request.startDate} – ${booking.request.endDate}`;
      return {
        id: `booking:${booking.requestId}:${booking.workerId}`,
        type: status === 'confirmed' ? 'accepted' : status,
        title,
        message: `${booking.request.workType} · ${dates}`,
        createdAt: (booking.cancelledAt ?? booking.confirmedAt).toISOString(),
        requestId: booking.requestId,
        workerId: booking.workerId,
      };
    });

    const dueReviewBookings = completedBookings.filter((booking) =>
      booking.status === 'completed' && isReviewReminderDue(booking.request.endDate));
    const ratedRequestIds = dueReviewBookings.length
      ? new Set((await this.reviews.find({
        where: { farmerId, requestId: In(dueReviewBookings.map((booking) => booking.requestId)) },
        select: { requestId: true },
      })).map((review) => review.requestId))
      : new Set<string>();
    for (const booking of dueReviewBookings) {
      if (ratedRequestIds.has(booking.requestId)) continue;
      const workerName = `${booking.worker.firstName} ${booking.worker.lastName}`.trim();
      events.push({
        id: `review:${booking.requestId}:${booking.workerId}`,
        type: 'review',
        title: `Rate ${workerName}`,
        message: `${booking.request.workType} · Feedback is ready.`,
        createdAt: new Date(`${booking.request.endDate.slice(0, 10)}T23:30:00.000Z`).toISOString(),
        requestId: booking.requestId,
        workerId: booking.workerId,
      });
    }

    for (const recipient of expiredRecipients) {
      const workerName = `${recipient.worker.firstName} ${recipient.worker.lastName}`.trim();
      events.push({
        id: `expired:${recipient.requestId}:${recipient.workerId}`,
        type: 'expired',
        title: `${workerName} did not reply`,
        message: 'Request expired after 6 hours',
        createdAt: (recipient.respondedAt ?? new Date()).toISOString(),
        requestId: recipient.requestId,
        workerId: recipient.workerId,
      });
    }

    for (const alert of savedSearches) {
      if (alert.to < currentFarmDate()) continue;
      const result = await this.findAll({
        from: alert.from,
        to: alert.to,
        latitude: alert.latitude === null ? undefined : String(alert.latitude),
        longitude: alert.longitude === null ? undefined : String(alert.longitude),
        maxDistanceKm: alert.maxDistanceKm === null ? undefined : String(alert.maxDistanceKm),
        minRating: alert.minRating === null ? undefined : String(alert.minRating),
        skill: alert.skill ?? undefined,
        query: alert.query ?? undefined,
        farmerId,
        workedWithMe: alert.workedWithMe,
      });
      events.push({
        id: `availability:${alert.id}`,
        type: 'availability',
        title: result.availableCount
          ? `${result.availableCount} ${result.availableCount === 1 ? 'worker is' : 'workers are'} free`
          : 'Waiting for available workers',
        message: `Your alert for ${alert.from} – ${alert.to}`,
        createdAt: alert.createdAt.toISOString(),
        from: alert.from,
        to: alert.to,
      });
      const notificationCutoff = Date.now() - 24 * 60 * 60 * 1000;
      if (result.availableCount > 0 && (!alert.lastNotifiedAt || alert.lastNotifiedAt.getTime() <= notificationCutoff)) {
        await this.notifications.sendToUsers([farmerId], {
          title: result.availableCount === 1 ? 'A worker is available' : `${result.availableCount} workers are available`,
          body: `Your saved search has matching workers for ${alert.from} – ${alert.to}.`,
          data: { type: 'availability', recipientRole: 'farmer', from: alert.from, to: alert.to },
          channelId: 'default',
        });
        alert.lastNotifiedAt = new Date();
        await this.alerts.save(alert);
      }
    }

    return events.sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 50);
  }

  async saveWorker(farmerId: string, workerId: string, input: SaveWorkerDto) {
    const [farmer, worker] = await Promise.all([
      this.users.findOne({ where: { id: farmerId } }),
      this.users.findOne({ where: { id: workerId } }),
    ]);
    if (!farmer || !farmer.roles.includes('farmer')) throw new NotFoundException('Farmer profile not found.');
    if (!worker || !worker.roles.includes('labour')) throw new NotFoundException('Worker profile not found.');
    if (farmerId === workerId) throw new BadRequestException('You cannot save your own profile as a worker.');
    const saved = await this.savedWorkers.findOne({ where: { farmerId, workerId } });
    await this.savedWorkers.save(this.savedWorkers.create({
      farmerId,
      workerId,
      notifyWhenAvailable: input.notifyWhenAvailable,
      lastNotifiedAt: null,
      ...(saved ? { createdAt: saved.createdAt } : {}),
    }));
    return { saved: true, workerId, notifyWhenAvailable: input.notifyWhenAvailable };
  }

  async findAll(input: WorkerSearchInput) {
    const searchStartedAt = Date.now();
    const from = parseDate(input.from, 'from');
    const to = parseDate(input.to, 'to');
    if ((from && !to) || (!from && to) || (from && to && to < from)) {
      throw new BadRequestException('Provide a valid availability date range.');
    }

    const requestedDates = from && to ? eachDate(from, to) : [];
    if (requestedDates.length > 31) throw new BadRequestException('Search a maximum of 31 days at a time.');

    const latitude = parseNumber(input.latitude, 'latitude', -90, 90);
    const longitude = parseNumber(input.longitude, 'longitude', -180, 180);
    if ((latitude === undefined) !== (longitude === undefined)) {
      throw new BadRequestException('Provide both latitude and longitude.');
    }
    const center = latitude !== undefined && longitude !== undefined ? { latitude, longitude } : null;
    const maxDistanceKm = parseNumber(input.maxDistanceKm, 'maxDistanceKm', 1, 500);
    if (maxDistanceKm !== undefined && !DISTANCE_RANGES_KM.some((range) => range === maxDistanceKm)) {
      throw new BadRequestException('Choose 3, 5, 7, 10, 15 or 20 km.');
    }
    if (maxDistanceKm !== undefined && !center) {
      throw new BadRequestException('Enable location to filter workers by distance.');
    }
    const minRating = parseNumber(input.minRating, 'minRating', 0, 5);
    const farmerId = input.farmerId?.trim();
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (farmerId && !uuidPattern.test(farmerId)) throw new BadRequestException('farmerId must be a valid user ID.');
    if (farmerId) {
      const farmer = await this.users.findOne({ where: { id: farmerId } });
      if (!farmer) throw new NotFoundException('Farmer profile not found.');
      if (!farmer.roles.includes('farmer')) {
        throw new ForbiddenException('Only farmer profiles can search for workers.');
      }
    }
    if (input.workedWithMe && !farmerId) {
      throw new BadRequestException('A valid farmerId is required for work-history filtering.');
    }
    if (input.query && input.query.trim().length > 120) throw new BadRequestException('Search text must be 120 characters or fewer.');
    if (input.skill && input.skill.trim().length > 40) throw new BadRequestException('Skill must be 40 characters or fewer.');

    const serviceType = input.serviceType === 'tractor' ? 'tractor' : 'labour';
    const discoveryDate = input.date ? parseDate(input.date, 'date')?.toISOString().slice(0, 10) : null;
    if (discoveryDate && (serviceType !== 'tractor' || input.startAt
      || (from && from.toISOString().slice(0, 10) !== discoveryDate)
      || (to && to.toISOString().slice(0, 10) !== discoveryDate))) {
      throw new BadRequestException('Use date for a single tractor discovery day without startAt.');
    }
    if (discoveryDate && discoveryDate < currentFarmDate()) {
      throw new BadRequestException('Choose today or a future date.');
    }
    const page = parseInteger(input.page, 'page', 1, 10_000, 1);
    const pageSize = parseInteger(input.pageSize, 'pageSize', 1, MAX_SEARCH_PAGE_SIZE, DEFAULT_SEARCH_PAGE_SIZE);
    const tractorDurationHours = serviceType === 'tractor'
      ? (parseNumber(input.durationHours, 'durationHours', 1 / 60, 24)
        ?? (input.from && !input.startAt ? 1 / 60 : undefined))
      : undefined;
    if (serviceType === 'tractor' && !isValidTractorDurationHours(tractorDurationHours)) {
      throw new BadRequestException('Choose a tractor booking duration in whole minutes.');
    }
    const now = new Date();
    const requestedStartAt = input.startAt ? new Date(input.startAt) : null;
    if (requestedStartAt && Number.isNaN(requestedStartAt.getTime())) {
      throw new BadRequestException('Choose a valid tractor start time.');
    }
    const todayFarmDate = currentFarmDate(now);
    const requestedFromKey = discoveryDate ?? from?.toISOString().slice(0, 10) ?? null;
    const dateOnlyTractorSearch = serviceType === 'tractor'
      && !requestedStartAt
      && requestedFromKey !== null
      && requestedFromKey >= todayFarmDate;
    if (serviceType === 'tractor' && requestedFromKey && requestedFromKey < todayFarmDate) {
      throw new BadRequestException('Choose today or a future date.');
    }
    const futureTractorStartAt = requestedStartAt && requestedStartAt.getTime() > now.getTime()
      ? requestedStartAt
      : null;
    const searchStartAt = futureTractorStartAt ?? now;
    const searchEndAt = new Date(searchStartAt.getTime() + (tractorDurationHours ?? 0) * 60 * 60 * 1000);
    // A scheduled job is different from a live job. Scheduled searches use the
    // driver's saved work location and selected future date; live searches use
    // the online switch and a fresh GPS position. The farmer search screen only
    // knows a future date (the exact time is chosen in the booking flow), so it
    // is also treated as a scheduled search for discovery.
    const isScheduledTractorSearch = serviceType === 'tractor'
      && Boolean(futureTractorStartAt || dateOnlyTractorSearch);
    const tractorSearchDate = isScheduledTractorSearch
      ? (futureTractorStartAt ? currentFarmDate(futureTractorStartAt) : requestedFromKey ?? todayFarmDate)
      : todayFarmDate;
    // Online status is the driver's explicit availability signal. Allow a
    // short reconnect/background gap for the last GPS fix; the app refreshes
    // this value every 30 seconds while online.
    const tractorLocationFreshness = new Date(now.getTime() - TRACTOR_LOCATION_FRESHNESS_MS);
    const activeJobs = serviceType === 'tractor' && tractorSearchDate === todayFarmDate
      ? await activeTractorJobs(this.bookings, now) : [];
    const activeJobByWorker = new Map(activeJobs.slice().reverse().map((job) => [job.workerId, job]));
    const activeWorkerIds = [...activeJobByWorker.keys()];
    const requestedWorkerIds = serviceType === 'labour' && farmerId && from && to
      ? new Set((await this.recipients.createQueryBuilder('recipient')
        .innerJoin('recipient.request', 'request')
        .select('recipient.workerId', 'workerId')
        .where('request.farmerId = :farmerId', { farmerId })
        .andWhere('request.startDate <= :toDate', { toDate: to.toISOString().slice(0, 10) })
        .andWhere('request.endDate >= :fromDate', { fromDate: from.toISOString().slice(0, 10) })
        .andWhere('request.status = :requestStatus', { requestStatus: 'open' })
        .andWhere('request.expiresAt > :now', { now })
        .andWhere('recipient.status IN (:...activeStatuses)', { activeStatuses: ['pending', 'queued'] })
        .getRawMany<{ workerId: string }>()).map(({ workerId }) => workerId))
      : new Set<string>();
    const workerCandidates = await this.users.createQueryBuilder('user')
      .where(':role = ANY(user.roles)', { role: 'labour' })
      // A dual-role account may be available as labour, but it must never be
      // offered to itself when the same account is searching as a farmer.
      .andWhere(farmerId ? 'user.id <> :farmerId' : '1=1', { farmerId })
      // A driver name is required during tractor onboarding. Keep legacy or
      // incomplete profiles out of discovery until their owner adds a name.
      .andWhere("user.firstName <> ''")
      .andWhere(serviceType === 'tractor' ? 'user.tractorServiceMode IS NOT NULL' : 'user.tractorServiceMode IS NULL')
      .andWhere(serviceType === 'tractor' && !isScheduledTractorSearch ? 'user.tractorOnline = :tractorOnline' : '1=1', { tractorOnline: true })
      .andWhere(serviceType === 'tractor' ? 'user.tractorInRepair = :tractorInRepair' : '1=1', { tractorInRepair: false })
      .andWhere(serviceType === 'tractor' && !isScheduledTractorSearch ? 'user.tractorLocationUpdatedAt >= :locationFreshness' : '1=1', { locationFreshness: tractorLocationFreshness })
      .andWhere(serviceType === 'tractor'
        ? (isScheduledTractorSearch
          ? (tractorSearchDate === todayFarmDate
            ? `((user.tractorOnline = true AND user.tractorLocationUpdatedAt >= :locationFreshness AND user.tractorCurrentLatitude IS NOT NULL AND user.tractorCurrentLongitude IS NOT NULL) OR (CAST(:tractorSearchDate AS date) = ANY(user.tractorAvailableDates) AND COALESCE(user.labourLatitude, user.homeLatitude) IS NOT NULL AND COALESCE(user.labourLongitude, user.homeLongitude) IS NOT NULL)${activeWorkerIds.length ? ' OR user.id IN (:...activeWorkerIds)' : ''})`
            : 'COALESCE(user.labourLatitude, user.homeLatitude) IS NOT NULL AND COALESCE(user.labourLongitude, user.homeLongitude) IS NOT NULL')
          : 'user.tractorCurrentLatitude IS NOT NULL AND user.tractorCurrentLongitude IS NOT NULL')
        : '1=1')
      .setParameter('tractorSearchDate', tractorSearchDate)
      .setParameter('activeWorkerIds', activeWorkerIds)
      .andWhere(serviceType === 'tractor' && input.tractorMode === 'with_tractor' ? 'user.tractorServiceMode = :tractorDriver' : '1=1', { tractorDriver: 'tractor_driver' })
      .andWhere(serviceType === 'tractor' && input.tractorMode === 'driver_only' ? 'user.tractorServiceMode = :driverOnlyMode' : '1=1', { driverOnlyMode: 'driver_only' })
      .orderBy('user.firstName', 'ASC')
      .addOrderBy('user.lastName', 'ASC')
      .take(MAX_SEARCH_CANDIDATES + 1)
      .getMany();
    const searchTruncated = workerCandidates.length > MAX_SEARCH_CANDIDATES;
    const workers = workerCandidates.slice(0, MAX_SEARCH_CANDIDATES);
    const workerIds = workers.map((worker) => worker.id);
    const activeBookings = workerIds.length
      ? await this.bookings.createQueryBuilder('booking')
        .innerJoin('booking.request', 'request')
        .select([
          'booking.workerId AS "workerId"',
          'request.startDate AS "startDate"',
          'request.endDate AS "endDate"',
          'request.serviceType AS "serviceType"',
          'request.startAt AS "startAt"',
          'request.durationHours AS "durationHours"',
        ])
        .where('booking.workerId IN (:...workerIds)', { workerIds })
        .andWhere('booking.status = :status', { status: 'confirmed' })
        .andWhere('request.endDate >= :previousDay', { previousDay: new Date(Date.now() - 86400000).toISOString().slice(0, 10) })
        .getRawMany<{
          workerId: string;
          startDate: string | Date;
          endDate: string | Date;
          serviceType: 'labour' | 'tractor';
          startAt: Date | null;
          durationHours: number | null;
        }>()
      : [];
    const bookedDatesByWorker = new Map<string, Set<string>>();
    const tractorBusyWorkerIds = new Set<string>();
    if (serviceType === 'tractor' && !dateOnlyTractorSearch) {
      for (const worker of workers) {
        if (conflictsWithManualBlock(worker.tractorManualBlocks, searchStartAt, tractorDurationHours ?? 0, worker.tractorTravelBufferMinutes ?? 30)) {
          tractorBusyWorkerIds.add(worker.id);
        }
      }
    }
    const tractorTravelBuffers = new Map(workers.map((worker) => [worker.id, worker.tractorTravelBufferMinutes]));
    for (const booking of activeBookings) {
      if (serviceType === 'tractor' && !dateOnlyTractorSearch) {
        const overlaps = booking.serviceType === 'tractor'
          && booking.startAt
          && booking.durationHours
          && (!isScheduledTractorSearch || Boolean(futureTractorStartAt))
          ? tractorIntervalsConflict(
            booking.startAt,
            booking.durationHours,
            searchStartAt,
            tractorDurationHours ?? 0,
            tractorTravelBuffers.get(booking.workerId) ?? 30,
          )
          : dateKey(booking.startDate) <= tractorSearchDate
            && dateKey(booking.endDate) >= tractorSearchDate;
        if (overlaps) tractorBusyWorkerIds.add(booking.workerId);
      }
      const dates = bookedDatesByWorker.get(booking.workerId) ?? new Set<string>();
      const startKey = dateKey(booking.startDate);
      const endKey = dateKey(booking.endDate);
      const start = new Date(`${startKey}T00:00:00.000Z`);
      const end = new Date(`${endKey}T00:00:00.000Z`);
      for (const date = new Date(start); date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
        dates.add(date.toISOString().slice(0, 10));
      }
      bookedDatesByWorker.set(booking.workerId, dates);
    }
    const nextSlots = new Map<string, { date: string; time: string }>();
    const freeSlotsByWorker = new Map<string, ReturnType<typeof tractorFreeSlots>>();
    if (dateOnlyTractorSearch || (serviceType === 'tractor' && futureTractorStartAt)) {
      const bookingsByWorker = new Map<string, SearchBooking[]>();
      for (const booking of activeBookings) {
        const intervals = bookingsByWorker.get(booking.workerId) ?? [];
        intervals.push({ ...booking, startDate: dateKey(booking.startDate), endDate: dateKey(booking.endDate) });
        bookingsByWorker.set(booking.workerId, intervals);
      }
      for (const worker of workers) {
        const free = getTractorFreeSlots(worker, tractorSearchDate, tractorDurationHours ?? 0,
          bookingsByWorker.get(worker.id) ?? [], now, activeJobByWorker.has(worker.id));
        const first = free.nextFreeSlot;
        if (first) nextSlots.set(worker.id, { date: tractorSearchDate, time: new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).format(new Date(first.startAt)) });
        else tractorBusyWorkerIds.add(worker.id);
        if (!dateOnlyTractorSearch && first && futureTractorStartAt) {
          const start = futureTractorStartAt.getTime();
          const end = start + (tractorDurationHours ?? 0) * 3600000;
          if (start < now.getTime() + 10 * 60000 || !free.availableIntervals.some((interval) =>
            new Date(interval.startAt).getTime() <= start && new Date(interval.endAt).getTime() >= end)) {
            tractorBusyWorkerIds.add(worker.id);
          }
        }
        freeSlotsByWorker.set(worker.id, free);
      }
    }
    const reviewRows = workerIds.length
      ? await this.reviews.createQueryBuilder('review')
        .select('review.workerId', 'workerId')
        .addSelect('AVG(review.rating)', 'averageRating')
        .addSelect('COUNT(review.id)', 'reviewCount')
        .where('review.workerId IN (:...workerIds)', { workerIds })
        .groupBy('review.workerId')
        .getRawMany<{ workerId: string; averageRating: string; reviewCount: string }>()
      : [];
    const reviewStats = new Map(reviewRows.map((row) => [row.workerId, {
      averageRating: Number(row.averageRating),
      reviewCount: Number(row.reviewCount),
    }]));
    const latestReviews = workerIds.length
      ? await this.reviews.createQueryBuilder('review')
        .innerJoin(User, 'farmer', 'farmer.id = review.farmerId')
        .select(['review.workerId AS "workerId"', 'review.rating AS rating', 'review.comment AS comment', 'review.createdAt AS "createdAt"', 'farmer.firstName AS "farmerName"'])
        .where('review.workerId IN (:...workerIds)', { workerIds })
        .orderBy('review.createdAt', 'DESC')
        .getRawMany<{ workerId: string; rating: number; comment: string; createdAt: Date; farmerName: string }>()
      : [];
    const reviewByWorker = new Map<string, typeof latestReviews[number]>();
    for (const review of latestReviews) {
      if (!reviewByWorker.has(review.workerId)) reviewByWorker.set(review.workerId, review);
    }
    const workedWithIds = input.workedWithMe && farmerId
      ? new Set(await this.reviews.createQueryBuilder('review')
        .select('DISTINCT review.workerId', 'workerId')
        .where('review.farmerId = :farmerId', { farmerId })
        .getRawMany<{ workerId: string }>().then((rows) => rows.map((row) => row.workerId)))
      : null;
    const workedWithCounts = farmerId && workerIds.length
      ? await this.reviews.createQueryBuilder('review')
        .select('review.workerId', 'workerId')
        .addSelect('COUNT(review.id)', 'count')
        .where('review.farmerId = :farmerId', { farmerId })
        .andWhere('review.workerId IN (:...workerIds)', { workerIds })
        .groupBy('review.workerId')
        .getRawMany<{ workerId: string; count: string }>()
      : [];
    const workedWithCountMap = new Map(workedWithCounts.map((row) => [row.workerId, Number(row.count)]));
    const groups = workerIds.length
      ? await this.labourGroups.find({ where: { leaderId: In(workerIds) } })
      : [];
    const groupsByLeader = new Map(groups.map((group) => [group.leaderId, group]));
    const routeDistanceLimitKm = maxDistanceKm === undefined ? Number.POSITIVE_INFINITY : Math.max(20, maxDistanceKm);
    const tractorDistanceExclusions = { farmerRadius: 0, driverTravelRadius: 0 };
    const candidates = workers.flatMap((worker) => {
      if (requestedWorkerIds.has(worker.id)) return [];
      const stats = reviewStats.get(worker.id) ?? { averageRating: null, reviewCount: 0 };
      if (minRating !== undefined && (stats.averageRating === null || stats.averageRating < minRating)) return [];
      const workerSkills = serviceType === 'tractor' ? [] : allowedFarmWorkSkills(worker.labourSkills);
      if (input.skill && !workerSkills.some((value) => value.toLocaleLowerCase() === input.skill?.trim().toLocaleLowerCase())) return [];
      if (input.query) {
        const search = input.query.trim().toLocaleLowerCase();
        if (search && !`${worker.firstName} ${worker.lastName} ${worker.labourArea} ${worker.tractorBrand} ${worker.tractorModel} ${workerSkills.join(' ')}`.toLocaleLowerCase().includes(search)) return [];
      }
      if (workedWithIds && !workedWithIds.has(worker.id)) return [];

      const useLiveLocation = serviceType === 'tractor' && tractorSearchDate === todayFarmDate
        && worker.tractorOnline && !!worker.tractorLocationUpdatedAt && worker.tractorLocationUpdatedAt >= tractorLocationFreshness
        && isValidCoordinates(worker.tractorCurrentLatitude, worker.tractorCurrentLongitude);
      const activeFarm = activeJobByWorker.get(worker.id)?.farm;
      const useActiveFarm = !useLiveLocation && !!activeFarm
        && isValidCoordinates(activeFarm.latitude ?? null, activeFarm.longitude ?? null);
      const workerLatitude = serviceType === 'tractor'
        ? (useLiveLocation || !isScheduledTractorSearch ? worker.tractorCurrentLatitude : useActiveFarm ? activeFarm!.latitude! : worker.labourLatitude ?? worker.homeLatitude)
        : worker.labourLatitude;
      const workerLongitude = serviceType === 'tractor'
        ? (useLiveLocation || !isScheduledTractorSearch ? worker.tractorCurrentLongitude : useActiveFarm ? activeFarm!.longitude! : worker.labourLongitude ?? worker.homeLongitude)
        : worker.labourLongitude;
      const coordinates = isValidCoordinates(workerLatitude, workerLongitude)
        ? { latitude: workerLatitude as number, longitude: workerLongitude as number }
        : null;
      if (serviceType === 'tractor' && (!center || !coordinates)) return [];
      const shouldCheckExactTractorHours = serviceType === 'tractor'
        && isScheduledTractorSearch && Boolean(futureTractorStartAt) && !useLiveLocation;
      if (shouldCheckExactTractorHours && !isWithinTractorOnlineHours(
          worker.tractorOnlineStartTime,
          worker.tractorOnlineEndTime,
          searchStartAt,
          tractorDurationHours ?? 0,
        )) return [];
      if (isScheduledTractorSearch && !worker.tractorAvailableDates?.includes(tractorSearchDate)
        && !useLiveLocation && !activeJobByWorker.has(worker.id)) return [];
      const directDistanceKm = center && coordinates ? distanceInKm(center, coordinates) : null;
      const travelRadiusKm = serviceType === 'tractor' ? worker.tractorTravelRadius : worker.labourTravelRadius;
      if (serviceType === 'tractor' && directDistanceKm !== null
        && maxDistanceKm !== undefined && !isWithinDistance(directDistanceKm, maxDistanceKm)) {
        tractorDistanceExclusions.farmerRadius += 1;
        return [];
      }
      if (directDistanceKm !== null && travelRadiusKm !== null
        && !isWithinDistance(directDistanceKm, travelRadiusKm)) {
        if (serviceType === 'tractor') tractorDistanceExclusions.driverTravelRadius += 1;
        return [];
      }

      const bookedDates = bookedDatesByWorker.get(worker.id) ?? new Set<string>();
      const availableDates = new Set(filterCurrentAvailabilityDates(worker.labourAvailableDates)
        .filter((date) => !bookedDates.has(date)));
      const freeDates = requestedDates.length
        ? requestedDates.filter((date) => availableDates.has(date) && !bookedDates.has(date))
        : [...availableDates];
      const availableForRange = requestedDates.length > 0 && freeDates.length === requestedDates.length;
      const displayName = `${worker.firstName} ${worker.lastName}`.trim()
        || (serviceType === 'tractor' ? 'Nearby tractor driver' : 'Worker');
      return [{
        id: worker.id,
        name: displayName,
        area: serviceType === 'tractor' ? worker.labourArea || 'Nearby area' : worker.labourArea,
        skills: workerSkills,
        dailyRate: serviceType === 'tractor' ? worker.tractorRate : null,
        travelRadius: serviceType === 'tractor' ? worker.tractorTravelRadius : worker.labourTravelRadius,
        tractorServiceMode: worker.tractorServiceMode,
        tractorBrand: worker.tractorBrand,
        tractorModel: worker.tractorModel,
        tractorHorsepower: worker.tractorHorsepower,
        tractorAttachments: worker.tractorAttachments,
        tractorRateType: worker.tractorRateType,
        tractorRate: worker.tractorRate,
        tractorLicenceStatus: worker.tractorLicenceStatus,
        nextAvailableDate: nextSlots.get(worker.id)?.date ?? null,
        nextAvailableTime: nextSlots.get(worker.id)?.time ?? null,
        currentJobInProgress: activeJobByWorker.has(worker.id),
        nextFreeSlot: freeSlotsByWorker.get(worker.id)?.nextFreeSlot ?? null,
        availableIntervals: freeSlotsByWorker.get(worker.id)?.availableIntervals ?? [],
        available: serviceType === 'tractor'
          ? (dateOnlyTractorSearch ? Boolean(freeSlotsByWorker.get(worker.id)?.nextFreeSlot) : (isScheduledTractorSearch
            ? worker.tractorAvailableDates?.includes(tractorSearchDate) === true || useLiveLocation || activeJobByWorker.has(worker.id)
            : worker.tractorOnline)) && !tractorBusyWorkerIds.has(worker.id)
          : requestedDates.length
            ? availableForRange
            : isSameDayAvailabilityOpen() && worker.labourAvailable && !bookedDates.has(currentFarmDate()),
        availableDates: [...availableDates],
        labourShift: worker.labourShift,
        groupName: groupsByLeader.get(worker.id)?.name ?? null,
        groupSize: serviceType === 'tractor'
          ? 1
          : requestedDates.length
          ? (groupsByLeader.get(worker.id)?.workAsGroup === false
            ? 1
            : labourAvailabilityRangeCapacity(worker.labourAvailablePeopleByDate, requestedDates))
          : labourGroupCapacity(groupsByLeader.get(worker.id)),
        groupSizeByDate: groupsByLeader.get(worker.id)?.workAsGroup === false
          ? {} : worker.labourAvailablePeopleByDate ?? {},
        labourWorkPreferencesByDate: serviceType === 'tractor' ? {} : Object.fromEntries(
          Object.entries(worker.labourWorkPreferencesByDate ?? {})
            .filter(([date]) => requestedDates.length ? requestedDates.includes(date) && availableDates.has(date) : availableDates.has(date)),
        ),
        rating: stats.averageRating === null ? null : Math.round(stats.averageRating * 10) / 10,
        reviewCount: stats.reviewCount,
        myReviewCount: workedWithCountMap.get(worker.id) ?? 0,
        mapPosition: center && coordinates
          ? approximateMapPosition(center, coordinates, maxDistanceKm ?? 20)
          : null,
        latestReview: reviewByWorker.get(worker.id) ? {
          rating: Number(reviewByWorker.get(worker.id)?.rating),
          comment: reviewByWorker.get(worker.id)?.comment ?? '',
          farmerName: reviewByWorker.get(worker.id)?.farmerName ?? '',
          createdAt: reviewByWorker.get(worker.id)?.createdAt,
        } : null,
        _coordinates: coordinates,
        _needsRoute: directDistanceKm !== null && directDistanceKm <= routeDistanceLimitKm,
        _directDistanceKm: directDistanceKm,
        _travelRadiusKm: travelRadiusKm,
      }];
    });
    // Keep external route-provider usage bounded. The nearest candidates get
    // road distances; any remaining candidate keeps a clearly marked
    // straight-line estimate so it is still usable without unbounded API cost.
    const routeCandidates = candidates
      .filter((worker) => worker._coordinates && worker._needsRoute)
      .sort((left, right) => (left._directDistanceKm ?? Number.POSITIVE_INFINITY)
        - (right._directDistanceKm ?? Number.POSITIVE_INFINITY));
    const routedCandidates = routeCandidates.slice(0, MAX_ROUTE_DESTINATIONS_PER_SEARCH);
    const routeDestinations = routedCandidates.flatMap((worker) => worker._coordinates ? [worker._coordinates] : []);
    let roadDistances: Awaited<ReturnType<PlacesService['drivingDistances']>> = [];
    if (center && routeDestinations.length) {
      try {
        roadDistances = await this.places.drivingDistances(center, routeDestinations);
      } catch (distanceError) {
        this.logger.warn(`Worker route lookup failed; using straight-line distances: ${distanceError instanceof Error ? distanceError.message : String(distanceError)}`);
        roadDistances = routeDestinations.map((destination) => ({
          distanceKm: distanceInKm(center, destination),
          isApproximate: true,
        }));
      }
    }
    const roadDistanceByWorker = new Map(routedCandidates.map((worker, index) => [worker.id, roadDistances[index]]));
    const allMatching = candidates.flatMap((candidate) => {
      const { _coordinates, _needsRoute, _travelRadiusKm, _directDistanceKm, ...worker } = candidate;
      const distanceResult = _needsRoute
        ? roadDistanceByWorker.get(worker.id) ?? (_directDistanceKm === null
          ? undefined
          : { distanceKm: _directDistanceKm, isApproximate: true })
        : undefined;
      const distanceKmRaw = distanceResult?.distanceKm ?? null;
      if (serviceType === 'tractor' && maxDistanceKm !== undefined && distanceKmRaw !== null
        && !isWithinDistance(distanceKmRaw, maxDistanceKm)) {
        tractorDistanceExclusions.farmerRadius += 1;
        return [];
      }
      if (distanceKmRaw !== null && _travelRadiusKm !== null && !isWithinDistance(distanceKmRaw, _travelRadiusKm)) {
        if (serviceType === 'tractor') tractorDistanceExclusions.driverTravelRadius += 1;
        return [];
      }
      return [{
        ...worker,
        distanceKm: distanceKmRaw === null ? null : Math.round(distanceKmRaw * 10) / 10,
        distanceIsApproximate: distanceResult?.isApproximate ?? false,
        distanceKmRaw,
      }];
    });
    const ordered = allMatching.sort((left, right) => {
      if (left.available !== right.available) return Number(right.available) - Number(left.available);
      if (dateOnlyTractorSearch && left.nextFreeSlot && right.nextFreeSlot) {
        const byNextFree = Date.parse(left.nextFreeSlot.startAt) - Date.parse(right.nextFreeSlot.startAt);
        if (byNextFree !== 0) return byNextFree;
      }
      if (left.distanceKmRaw !== null && right.distanceKmRaw !== null && left.distanceKmRaw !== right.distanceKmRaw) return left.distanceKmRaw - right.distanceKmRaw;
      if (left.rating !== null && right.rating !== null && left.rating !== right.rating) return right.rating - left.rating;
      if (left.rating === null && right.rating !== null) return 1;
      if (left.rating !== null && right.rating === null) return -1;
      return left.name.localeCompare(right.name);
    });
    const rangeCounts = Object.fromEntries(DISTANCE_RANGES_KM.map((range) => [
      range,
      allMatching.filter((worker) => worker.available && worker.distanceKmRaw !== null && isWithinDistance(worker.distanceKmRaw, range)).length,
    ]));
    const matchingRange = maxDistanceKm === undefined
      ? ordered
      : ordered.filter((worker) => worker.distanceKmRaw !== null && isWithinDistance(worker.distanceKmRaw, maxDistanceKm));

    const availabilityByDate = new Map<string, { workerCount: number; peopleCount: number }>();
    for (const worker of matchingRange) {
      for (const date of worker.availableDates) {
        const availability = availabilityByDate.get(date) ?? { workerCount: 0, peopleCount: 0 };
        availability.workerCount += 1;
        availability.peopleCount += labourAvailabilityCapacity(worker.groupSizeByDate, date);
        availabilityByDate.set(date, availability);
      }
    }

    const suggestions: Array<{ date: string; workerCount: number; peopleCount: number }> = [];
    if (requestedDates.length) {
      const firstSuggestion = new Date(to as Date);
      firstSuggestion.setUTCDate(firstSuggestion.getUTCDate() + 1);
      for (let offset = 0; offset < 60 && suggestions.length < 3; offset += 1) {
        const date = new Date(firstSuggestion);
        date.setUTCDate(date.getUTCDate() + offset);
        const key = date.toISOString().slice(0, 10);
        const availability = availabilityByDate.get(key);
        if (availability) suggestions.push({ date: key, ...availability });
      }
    }

    const skills = [...new Set(workers.flatMap((worker) => allowedFarmWorkSkills(worker.labourSkills).map((value) => value.trim()).filter(Boolean)))]
      .sort((left, right) => left.localeCompare(right));
    const bookedWorkerIds = serviceType === 'tractor'
      ? [...tractorBusyWorkerIds]
      : requestedDates.length
        ? workers
        .filter((worker) => requestedDates.some((date) => bookedDatesByWorker.get(worker.id)?.has(date)))
        .map((worker) => worker.id)
        : [];
    const bookedWorkerIdSet = new Set(bookedWorkerIds);
    const searchableMatches = matchingRange.filter((worker) => !bookedWorkerIdSet.has(worker.id));
    const pageStart = (page - 1) * pageSize;
    const pageWorkers = searchableMatches.slice(pageStart, pageStart + pageSize);
    const hasMore = pageStart + pageWorkers.length < searchableMatches.length;
    this.logger.log(JSON.stringify({
      event: 'worker_search',
      serviceType,
      page,
      pageSize,
      totalMatches: searchableMatches.length,
      returned: pageWorkers.length,
      routeCandidates: routeCandidates.length,
      routedCandidates: routedCandidates.length,
      approximateDistances: allMatching.filter((worker) => worker.distanceIsApproximate).length,
      searchTruncated,
      durationMs: Date.now() - searchStartedAt,
    }));
    return {
      workers: pageWorkers
        .map(({ groupSizeByDate: _groupSizeByDate, distanceKmRaw: _distanceKmRaw, ...worker }) => worker),
      total: searchableMatches.length,
      availableCount: searchableMatches.filter((worker) => worker.available).length,
      availablePeopleCount: searchableMatches.filter((worker) => worker.available)
        .reduce((total, worker) => total + worker.groupSize, 0),
      page,
      pageSize,
      hasMore,
      nextPage: hasMore ? page + 1 : null,
      rangeCounts,
      unlocatedCount: center ? candidates.filter((worker) => worker._coordinates === null).length : 0,
      availabilityByDate: [...availabilityByDate.entries()].map(([date, availability]) => ({
        date,
        ...availability,
      })),
      bookedWorkerIds,
      suggestions,
      skills,
      ...(serviceType === 'tractor' ? { tractorSearchMode: isScheduledTractorSearch ? 'scheduled' : 'live' } : {}),
      ...(serviceType === 'tractor' ? { distanceExclusions: tractorDistanceExclusions } : {}),
      searchTruncated,
    };
  }
}
import { conflictsWithManualBlock } from '../common/tractor-manual-block';
