import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { CreateRequestDto } from './dto/create-request.dto';
import { RequestEntity } from './request.entity';
import { RequestRecipient, RequestRecipientStatus } from './request-recipient.entity';
import { RequestDeclineReason, RequestResponseAction } from './dto/respond-to-request.dto';
import { Booking, BookingCancellationReason, BookingStatus, TractorBookingProgress } from './booking.entity';
import { canAdvanceTractorProgress } from './tractor-progress';
import { isValidTractorDurationHours } from '../common/tractor-duration';
import { BookingCancellationReasonDto } from './dto/cancel-booking.dto';
import { User } from '../users/user.entity';
import { TRACTOR_LOCATION_FRESHNESS_MS } from '../tractor-location.constants';
import { LabourGroup } from '../groups/labour-group.entity';
import { activeTractorJobs, hasLaterSlotAfterActiveJob } from '../common/tractor-active-job';

const DEFAULT_WORK_TYPES = [
  'Seed sowing',
  'Weeding (removing weeds)',
  'Applying fertilizer',
  'Harvesting crops',
  'Other farm work',
];

const DEFAULT_CROPS = [
  'Vegetables',
  'Paddy (Rice)',
  'Soybean',
  'Maize (Corn)',
  'Turmeric',
  'Millets',
  'Wheat',
  'Cotton',
  'Groundnut (Peanut)',
  'Sunflower',
  'Chilli',
  'Onion',
  'Tomato',
  'Banana',
  'Sugarcane',
  'Chickpea (Gram)',
  'Other crop',
];
import { labourAvailabilityRangeCapacity } from '../groups/group-capacity';
import type { Coordinates } from '../common/distance';
import { currentFarmDate, isReviewReminderDue, isSameDayAvailabilityOpen } from '../common/farm-time';
import { canTakeScheduledTractorSlot, isLiveTractorOffer, tractorOfferExpiresAt } from '../common/tractor-offer-expiry';
import { labourRequestExpiresAt } from '../common/labour-request-expiry';
import { PlacesService } from '../places/places.service';
import { FarmerReview } from '../workers/farmer-review.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { BookingMessage } from './booking-message.entity';
import { AsyncJobsService } from '../jobs/async-jobs.service';
import { MediaService } from '../media/media.service';
import { hasSprayConflict, requestTimeRange } from '../spray/spray-conflicts';

export type RequestStatus = RequestEntity['status'];
export type WorkerRequestBucket = 'new' | 'accepted' | 'past';
export const workerRequestBuckets: WorkerRequestBucket[] = ['new', 'accepted', 'past'];
export type BookingBucket = 'upcoming' | 'pending' | 'past';
export type BookingPartyRole = 'farmer' | 'labour';

function requestDateKeys(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  for (const date = new Date(start); date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
    dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

function coordinatesFrom(latitude: number | null, longitude: number | null): Coordinates | null {
  return typeof latitude === 'number' && Number.isFinite(latitude)
    && typeof longitude === 'number' && Number.isFinite(longitude)
    ? { latitude, longitude }
    : null;
}

@Injectable()
export class RequestsService implements OnModuleInit {
  private async canScheduleTractor(driver: User, startAt: Date, durationHours: number, now: Date, bookings: Repository<Booking> = this.bookings): Promise<boolean> {
    if (canTakeScheduledTractorSlot(driver, startAt, durationHours, now)) return true;
    if (currentFarmDate(startAt) !== currentFarmDate(now)) return false;
    const jobs = await activeTractorJobs(bookings, now, driver.id);
    return hasLaterSlotAfterActiveJob(jobs, startAt, driver.tractorTravelBufferMinutes ?? 30)
      && canTakeScheduledTractorSlot({ ...driver, tractorAvailableDates: [...driver.tractorAvailableDates, currentFarmDate(now)] }, startAt, durationHours, now);
  }

  constructor(
    @InjectRepository(RequestEntity)
    private readonly requests: Repository<RequestEntity>,
    @InjectRepository(RequestRecipient)
    private readonly recipients: Repository<RequestRecipient>,
    @InjectRepository(Booking)
    private readonly bookings: Repository<Booking>,
    @InjectRepository(BookingMessage)
    private readonly bookingMessages: Repository<BookingMessage>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(LabourGroup)
    private readonly labourGroups: Repository<LabourGroup>,
    @InjectRepository(FarmerReview)
    private readonly farmerReviews: Repository<FarmerReview>,
    private readonly dataSource: DataSource,
    private readonly places: PlacesService,
    private readonly notifications: NotificationsService,
    private readonly asyncJobs: AsyncJobsService,
    private readonly media: MediaService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.asyncJobs.registerHandler('requests.maintenance', async () => {
      await this.expirePendingRequests();
      await this.completePastBookings();
    });
    await this.asyncJobs.ensureRecurringJob('requests-maintenance', 'requests.maintenance');
  }

  async findAll(status?: RequestStatus, farmerId?: string): Promise<RequestEntity[]> {
    if (farmerId) {
      const farmer = await this.users.findOne({ where: { id: farmerId } });
      if (!farmer) throw new NotFoundException('Farmer profile not found.');
      if (!farmer.roles.includes('farmer')) {
        throw new ForbiddenException('Only farmer profiles can view farmer requests.');
      }
    }
    const requests = await this.requests.find({
      where: status ? { status, ...(farmerId ? { farmerId } : {}) } : (farmerId ? { farmerId } : undefined),
      order: { createdAt: 'DESC' },
    });
    return requests.map((request) => request.serviceType === 'tractor'
      ? { ...request, area: 'Area only', farmLocationId: null, workerIds: [] }
      : request);
  }

  async getOptions(farmerId: string) {
    const farmer = await this.users.findOne({ where: { id: farmerId } });
    if (!farmer) throw new NotFoundException('Farmer profile not found.');
    if (!farmer.roles.includes('farmer')) {
      throw new ForbiddenException('Only farmer profiles can load request options.');
    }
    const farmCrops = (farmer.farms ?? []).map((farm) => farm.crop?.trim() ?? '').filter(Boolean);
    const workTypes = DEFAULT_WORK_TYPES;
    const crops = [...new Set([...DEFAULT_CROPS, ...farmCrops])];
    return {
      workTypes,
      crops,
      farms: (farmer.farms ?? []).map(({ id, name, address, crop }) => ({ id, name, address, crop })),
    };
  }

  async create(input: CreateRequestDto): Promise<RequestEntity> {
    const normalizedImageUrl = this.media.toStorageReference(input.imageUrl);
    const serviceType = input.serviceType ?? 'labour';
    const createdAt = new Date();
    if (serviceType === 'tractor' && input.tractorServiceMode !== 'tractor_driver' && input.tractorServiceMode !== 'driver_only') throw new BadRequestException('Choose a tractor service before sending the request.');
    const farmer = await this.users.findOne({ where: { id: input.farmerId } });
    if (!farmer) throw new NotFoundException('Farmer profile not found.');
    if (!farmer.roles.includes('farmer')) {
      throw new ForbiddenException('Only farmer profiles can create work requests.');
    }
    const selectedFarm = input.farmLocation ? {
      id: randomUUID(),
      name: 'Farm location',
      address: input.farmLocation.address.trim(),
      mapLink: input.farmLocation.mapLink ?? null,
      areaName: input.farmLocation.areaName?.trim() || null,
      latitude: input.farmLocation.latitude,
      longitude: input.farmLocation.longitude,
    } : (farmer.farms ?? []).find((farm) => farm.id === input.farmLocationId);
    if (!selectedFarm || !selectedFarm.address.trim() || typeof selectedFarm.latitude !== 'number' || !Number.isFinite(selectedFarm.latitude)
      || Math.abs(selectedFarm.latitude) > 90 || typeof selectedFarm.longitude !== 'number'
      || !Number.isFinite(selectedFarm.longitude) || Math.abs(selectedFarm.longitude) > 180) {
      throw new BadRequestException('Select a farm location before sending a request.');
    }
    const start = new Date(`${input.startDate}T00:00:00.000Z`);
    const end = new Date(`${input.endDate}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start
      || (end.getTime() - start.getTime()) / 86400000 >= 31) {
      throw new BadRequestException('Choose a valid date range of 31 days or fewer.');
    }
    if (input.startDate < currentFarmDate()) throw new BadRequestException('Requests must start today or later.');
    if (serviceType === 'labour' && input.startDate === currentFarmDate() && !isSameDayAvailabilityOpen()) {
      throw new BadRequestException('Same-day requests must be sent before 7:00 a.m. India time.');
    }
    if (serviceType === 'labour' && labourRequestExpiresAt(input.startDate, createdAt) <= createdAt) {
      throw new BadRequestException('Worker requests close at 6:00 a.m. India time on the first work day. Choose a later date.');
    }
    const startAt = serviceType === 'tractor' && input.startAt ? new Date(input.startAt) : null;
    if (serviceType === 'tractor') {
      if (!startAt || Number.isNaN(startAt.getTime()) || !isValidTractorDurationHours(input.durationHours)) {
        throw new BadRequestException('Tractor offers need a valid start time and duration.');
      }
      if (startAt.getTime() < Date.now() - 15 * 60 * 1000) {
        throw new BadRequestException('Choose a start time that has not passed.');
      }
      const endAt = new Date(startAt.getTime() + input.durationHours * 60 * 60 * 1000);
      if (currentFarmDate(startAt) !== input.startDate || currentFarmDate(endAt) !== input.endDate) {
        throw new BadRequestException('The tractor booking dates must match its start time and duration.');
      }
      if (input.peopleNeeded !== 1) {
        throw new BadRequestException('A tractor offer can be accepted by one driver.');
      }
      if (tractorOfferExpiresAt(startAt, createdAt) <= createdAt) {
        throw new BadRequestException('Scheduled tractor requests close at 6:00 AM India time on the work date. Choose another date or request a live driver.');
      }
    }
    const dates = requestDateKeys(input.startDate, input.endDate);
    if (input.workerIds.length) {
      if (input.workerIds.includes(input.farmerId)) {
        throw new BadRequestException('You cannot send a work request to your own profile.');
      }
      const selectedWorkers = await this.users.createQueryBuilder('user')
        .where('user.id IN (:...workerIds)', { workerIds: input.workerIds })
        .andWhere(':role = ANY(user.roles)', { role: 'labour' })
        .getMany();
      if (selectedWorkers.length !== input.workerIds.length) {
        throw new BadRequestException('One or more selected workers are not available profiles.');
      }
      const groups = await this.labourGroups.find({ where: { leaderId: In(input.workerIds) } });
      const groupByLeader = new Map(groups.map((group) => [group.leaderId, group]));
      if (serviceType === 'tractor') {
        const firstDriver = selectedWorkers.find((worker) => worker.id === input.workerIds[0]);
        const scheduledForLater = Boolean(startAt && !isLiveTractorOffer(startAt, createdAt));
        if (!firstDriver
          || !firstDriver.tractorServiceMode
          || (input.tractorServiceMode && firstDriver.tractorServiceMode !== input.tractorServiceMode)
          || firstDriver.tractorInRepair
          || !startAt
          || !input.durationHours
          || (scheduledForLater && !(await this.canScheduleTractor(firstDriver, startAt, input.durationHours, createdAt)))
          || (!scheduledForLater && !firstDriver.tractorOnline)
        ) {
          throw new BadRequestException('The first selected tractor driver is no longer available during these hours.');
        }
      } else {
        const selectedPeople = selectedWorkers.reduce(
          (total, worker) => total + (groupByLeader.get(worker.id)?.workAsGroup === false
            ? 1
            : labourAvailabilityRangeCapacity(worker.labourAvailablePeopleByDate, dates)),
          0,
        );
        if (selectedPeople < input.peopleNeeded) {
          throw new BadRequestException('Select enough worker groups to cover the number of people needed.');
        }
        const unavailable = selectedWorkers.some((worker) => dates.some((date) =>
          !worker.labourAvailableDates.includes(date)));
        if (unavailable) {
          throw new BadRequestException('One or more selected workers are no longer available for those dates.');
        }
      }
    }
    const request = await this.dataSource.transaction(async (manager) => {
      for (const workerId of [...input.workerIds].sort()) {
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [workerId]);
      }
      for (const workerId of serviceType === 'tractor' ? input.workerIds.slice(0, 1) : input.workerIds) {
        const worker = serviceType === 'tractor' ? await manager.getRepository(User).findOneBy({ id: workerId }) : null;
        const range = requestTimeRange(input.startDate, input.endDate, startAt,
          serviceType === 'tractor' ? input.durationHours : null, worker?.tractorTravelBufferMinutes ?? 0);
        if (await hasSprayConflict(manager, workerId, range.start, range.end)) {
          throw new BadRequestException('A selected worker has a confirmed spray booking during this time.');
        }
      }
      if (serviceType === 'tractor' && startAt && input.durationHours && input.workerIds.length) {
        const driver = await manager.getRepository(User).findOne({ where: { id: input.workerIds[0] } });
        if (driver && conflictsWithManualBlock(driver.tractorManualBlocks, startAt, input.durationHours, driver.tractorTravelBufferMinutes ?? 30)) {
          throw new BadRequestException('This time overlaps a manually booked slot.');
        }
      }
      if (input.workerIds.length) {
        const workersToCheck = serviceType === 'tractor' ? input.workerIds.slice(0, 1) : input.workerIds;
        const conflictQuery = manager.getRepository(Booking).createQueryBuilder('booking')
          .innerJoin('booking.request', 'request')
          .select('booking.workerId', 'workerId')
          .where('booking.workerId IN (:...workerIds)', { workerIds: workersToCheck })
          .andWhere('booking.status = :status', { status: 'confirmed' });
        if (serviceType === 'tractor' && startAt && input.durationHours) {
          const endAt = new Date(startAt.getTime() + input.durationHours * 60 * 60 * 1000);
          conflictQuery.innerJoin('booking.worker', 'worker');
          conflictQuery.andWhere(`(
            (request."serviceType" = 'tractor'
              AND request."startAt" - (worker."tractorTravelBufferMinutes" * INTERVAL '1 minute') < :endAt
              AND request."startAt" + request."durationHours" * INTERVAL '1 hour'
                + (worker."tractorTravelBufferMinutes" * INTERVAL '1 minute') > :startAt)
            OR (request."serviceType" <> 'tractor'
              AND request."startDate" <= :endDate
              AND request."endDate" >= :startDate)
          )`, { startAt, endAt, startDate: input.startDate, endDate: input.endDate });
        } else {
          conflictQuery.andWhere('request.startDate <= :endDate', { endDate: input.endDate })
            .andWhere('request.endDate >= :startDate', { startDate: input.startDate });
        }
        const conflictingBookings = await conflictQuery.getRawMany<{ workerId: string }>();
        if (conflictingBookings.length) {
          throw new BadRequestException('One or more selected workers already have a confirmed booking for those dates.');
        }
      }
      const request = await manager.getRepository(RequestEntity).save(
        manager.getRepository(RequestEntity).create({
          ...input,
          farmLocationId: input.farmLocation ? null : selectedFarm.id,
          area: selectedFarm.address.slice(0, 160),
          farmLocationSnapshot: { ...selectedFarm },
          imageUrl: normalizedImageUrl ?? null,
          serviceType,
          tractorServiceMode: serviceType === 'tractor' ? input.tractorServiceMode ?? null : null,
          startAt,
          durationHours: serviceType === 'tractor' ? input.durationHours ?? null : null,
          expiresAt: serviceType === 'tractor'
            ? tractorOfferExpiresAt(startAt!, createdAt)
            : labourRequestExpiresAt(input.startDate, createdAt),
        }),
      );
      if (input.workerIds.length) {
        await manager.getRepository(RequestRecipient).insert(
          input.workerIds.map((workerId, dispatchOrder) => ({
            requestId: request.id,
            workerId,
            dispatchOrder,
            status: serviceType === 'tractor' && dispatchOrder > 0 ? 'queued' : 'pending',
          })),
        );
      }
      return request;
    });
    const firstOfferWorkerIds = serviceType === 'tractor' ? input.workerIds.slice(0, 1) : input.workerIds;
    void this.notifications.sendToUsers(firstOfferWorkerIds, {
      title: serviceType === 'tractor' ? 'New tractor offer' : 'New work request',
      body: serviceType === 'tractor'
        ? `${input.title} · ₹${input.payPerDay.toLocaleString('en-IN')} total`
        : `${input.title} - ${input.peopleNeeded} worker${input.peopleNeeded === 1 ? '' : 's'} needed`,
      data: { type: 'request_created', recipientRole: 'worker', requestId: request.id },
      priority: 'high',
      ...(serviceType === 'tractor' ? { channelId: 'tractor-offers' } : {}),
    });
    return request;
  }

  async findForWorker(workerId: string, bucket: WorkerRequestBucket) {
    const worker = await this.users.findOne({ where: { id: workerId } });
    if (!worker) throw new NotFoundException('Worker profile not found.');
    if (!worker.roles.includes('labour')) throw new ForbiddenException('Only worker profiles can view work requests.');

    await this.expirePendingRequests();
    await this.completePastBookings();
    await this.recipients.query(`
      INSERT INTO "request_recipients" ("requestId", "workerId")
      SELECT request."id", $1::uuid
      FROM "labour_requests" request
      WHERE request."workerIds" @> ARRAY[$1::uuid]
      ON CONFLICT ("requestId", "workerId") DO NOTHING
    `, [workerId]);
    const recipients = await this.recipients.find({
      where: { workerId },
      relations: { request: true },
      order: { respondedAt: 'DESC' },
    });
    const requestIds = [...new Set(recipients.map(({ requestId }) => requestId))];
    const bookings = requestIds.length ? await this.bookings.find({ where: { workerId }, relations: { request: true } }) : [];
    const bookingByRequestId = new Map(bookings.map((booking) => [booking.requestId, booking]));
    const dueReviewBookings = bookings.filter((booking) =>
      booking.status === 'completed' && isReviewReminderDue(booking.request.endDate));
    const submittedFarmerReviews = dueReviewBookings.length
      ? new Set((await this.farmerReviews.find({
        where: { workerId, requestId: In(dueReviewBookings.map((booking) => booking.requestId)) },
        select: { requestId: true },
      })).map((review) => review.requestId))
      : new Set<string>();
    const reviewReminderRequestIds = new Set(dueReviewBookings
      .filter((booking) => !submittedFarmerReviews.has(booking.requestId))
      .map((booking) => booking.requestId));
    const confirmedBookings = requestIds.length ? await this.bookings.find({
      where: { requestId: In(requestIds), status: 'confirmed' },
    }) : [];
    const confirmedCountByRequestId = new Map<string, number>();
    for (const booking of confirmedBookings) {
      confirmedCountByRequestId.set(
        booking.requestId,
        (confirmedCountByRequestId.get(booking.requestId) ?? 0) + booking.peopleCount,
      );
    }
    const today = currentFarmDate();
    const visible = recipients.filter((recipient) => {
      const booking = bookingByRequestId.get(recipient.requestId);
      const isPast = recipient.status === 'declined' || recipient.status === 'expired' || recipient.status === 'cancelled'
        || (recipient.request.endDate < today && !(recipient.request.serviceType === 'tractor' && booking?.status === 'confirmed'))
        || recipient.request.status === 'closed'
        || recipient.request.status === 'expired'
        || (recipient.status === 'pending' && recipient.request.status === 'filled')
        || booking?.status === 'cancelled' || booking?.status === 'completed';
      if (bucket === 'past') return isPast;
      if (bucket === 'accepted') return recipient.status === 'accepted' && booking?.status === 'confirmed' && !isPast;
      return recipient.status === 'pending' && !isPast && recipient.request.status === 'open';
    });
    const workerCoordinates = worker.tractorServiceMode
      ? coordinatesFrom(worker.homeLatitude, worker.homeLongitude) ?? coordinatesFrom(worker.labourLatitude, worker.labourLongitude)
      : coordinatesFrom(worker.labourLatitude, worker.labourLongitude) ?? coordinatesFrom(worker.homeLatitude, worker.homeLongitude);
    const farmerIds = [...new Set(visible.map(({ request }) => request.farmerId).filter((id): id is string => Boolean(id)))];
    const farmers = farmerIds.length ? await this.users.find({ where: { id: In(farmerIds) } }) : [];
    const farmerById = new Map(farmers.map((farmer) => [farmer.id, farmer]));
    const destinationByRequestId = new Map<string, Coordinates>();
    const approximateAreaRequestIds = new Set<string>();
    for (const recipient of visible) {
      const booking = bookingByRequestId.get(recipient.requestId);
      const farmer = recipient.request.farmerId ? farmerById.get(recipient.request.farmerId) : undefined;
      const farm = recipient.request.farmLocationSnapshot ?? (recipient.request.farmLocationId
        ? farmer?.farms?.find((location) => location.id === recipient.request.farmLocationId)
        : undefined);
      const exactFarmLocationShared = recipient.status === 'accepted' && booking?.status !== 'cancelled' && booking !== undefined;
      // Calculate distance from the requested field without exposing its coordinates.
      const latitude = typeof farm?.latitude === 'number' && Number.isFinite(farm.latitude)
        ? farm.latitude
        : farmer?.homeLatitude;
      const longitude = typeof farm?.longitude === 'number' && Number.isFinite(farm.longitude)
        ? farm.longitude
        : farmer?.homeLongitude;
      if (typeof latitude === 'number' && Number.isFinite(latitude)
        && typeof longitude === 'number' && Number.isFinite(longitude)) {
        // Use the selected farm pin first; fall back to the farmer's saved home/farm location
        // when the request was created from the typed location field.
        destinationByRequestId.set(recipient.requestId, { latitude, longitude });
        if (!exactFarmLocationShared) approximateAreaRequestIds.add(recipient.requestId);
      }
    }
    const uniqueDestinations = new Map<string, Coordinates>();
    for (const coordinates of destinationByRequestId.values()) {
      uniqueDestinations.set(`${coordinates.latitude},${coordinates.longitude}`, coordinates);
    }
    const destinationEntries = [...uniqueDestinations.entries()];
    const roadDistances = workerCoordinates
      ? await this.places.drivingDistances(workerCoordinates, destinationEntries.map(([, coordinates]) => coordinates))
      : [];
    const roadDistanceByDestination = new Map(destinationEntries.map(([key], index) => [
      key,
      roadDistances[index] ?? { distanceKm: null, isApproximate: false },
    ]));

    return visible.map((recipient) => {
      const farmer = recipient.request.farmerId ? farmerById.get(recipient.request.farmerId) : undefined;
      const farmCoordinates = destinationByRequestId.get(recipient.requestId);
      const destinationKey = farmCoordinates ? `${farmCoordinates.latitude},${farmCoordinates.longitude}` : null;
      const distanceResult = workerCoordinates && destinationKey
        ? roadDistanceByDestination.get(destinationKey)
        : undefined;
      const rawDistanceKm = distanceResult?.distanceKm ?? null;
      return {
        request: {
          id: recipient.request.id,
          title: recipient.request.title,
          workType: recipient.request.workType,
          crop: recipient.request.crop,
          area: !(recipient.status === 'accepted'
              && bookingByRequestId.get(recipient.requestId)?.status !== 'cancelled'
              && bookingByRequestId.get(recipient.requestId) !== undefined)
            ? recipient.request.farmLocationSnapshot?.areaName || 'Area only'
            : recipient.request.area,
          startDate: recipient.request.startDate,
          endDate: recipient.request.endDate,
          peopleNeeded: recipient.request.peopleNeeded,
          payPerDay: recipient.request.payPerDay,
          serviceType: recipient.request.serviceType,
          tractorServiceMode: recipient.request.tractorServiceMode,
          startAt: recipient.request.startAt,
          durationHours: recipient.request.durationHours,
          status: recipient.request.status,
        },
        responseStatus: recipient.status,
        distanceKm: rawDistanceKm === null ? null : Math.round(rawDistanceKm * 10) / 10,
        distanceIsApproximate: approximateAreaRequestIds.has(recipient.requestId)
          || distanceResult?.isApproximate === true,
        declineReason: recipient.declineReason,
        maxAcceptingPeople: recipient.request.serviceType === 'tractor'
          ? Math.max(0, recipient.request.peopleNeeded - (confirmedCountByRequestId.get(recipient.requestId) ?? 0))
          : Math.min(
            labourAvailabilityRangeCapacity(
              worker.labourAvailablePeopleByDate,
              requestDateKeys(recipient.request.startDate, recipient.request.endDate),
            ),
            Math.max(0, recipient.request.peopleNeeded - (confirmedCountByRequestId.get(recipient.requestId) ?? 0)),
          ),
        respondedAt: recipient.respondedAt,
        bookingStatus: bookingByRequestId.get(recipient.requestId)?.status ?? null,
        tractorProgress: bookingByRequestId.get(recipient.requestId)?.tractorProgress ?? null,
        reviewReminderDue: reviewReminderRequestIds.has(recipient.requestId),
        expiresAt: recipient.request.expiresAt,
        farmer: farmer ? {
          id: farmer.id,
          name: `${farmer.firstName} ${farmer.lastName}`.trim(),
          profileImageUrl: this.media.toClientUrl(farmer.profileImageUrl),
          ...(bookingByRequestId.get(recipient.requestId)?.status === 'confirmed' ? { phone: farmer.phone } : {}),
        } : null,
      };
    });
  }

  async respond(
    requestId: string,
    workerId: string,
    status: RequestResponseAction,
    declineReason?: RequestDeclineReason,
  ): Promise<{ requestId: string; workerId: string; status: RequestRecipientStatus }> {
    const worker = await this.users.findOne({ where: { id: workerId } });
    if (!worker) throw new NotFoundException('Worker profile not found.');
    if (!worker.roles.includes('labour')) throw new ForbiddenException('Only worker profiles can respond to requests.');

    await this.expirePendingRequests();
    const result = await this.dataSource.transaction(async (manager) => {
      if (status === RequestResponseAction.ACCEPT) {
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [workerId]);
      }
      const request = await manager.getRepository(RequestEntity).findOne({
        where: { id: requestId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!request) throw new NotFoundException('Request not found.');
      if (request.status !== 'open') throw new BadRequestException('This request is no longer accepting responses.');
      if (request.expiresAt <= new Date()) throw new BadRequestException('This request has expired.');
      if (request.serviceType !== 'tractor' && request.endDate < currentFarmDate()) {
        throw new BadRequestException('This request has expired.');
      }

      const recipient = await manager.getRepository(RequestRecipient).findOne({
        where: { requestId, workerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!recipient) throw new ForbiddenException('This request was not sent to your worker profile.');
      if (recipient.status !== 'pending') throw new BadRequestException('You have already responded to this request.');
      if (request.farmerId === null) throw new BadRequestException('This request has no active farmer profile.');
      recipient.status = status;
      recipient.declineReason = status === RequestResponseAction.DECLINE ? declineReason ?? null : null;
      const respondedAt = new Date();
      recipient.respondedAt = respondedAt;
      await manager.getRepository(RequestRecipient).save(recipient);
      let nextWorkerId: string | null = null;
      let closedWorkerIds: string[] = [];

      if (status === RequestResponseAction.ACCEPT) {
        const acceptingWorker = await manager.getRepository(User).findOne({ where: { id: workerId }, lock: { mode: 'pessimistic_write' } });
        if (!acceptingWorker?.roles.includes('labour')) {
          throw new ForbiddenException('A worker profile is required to accept this request.');
        }
        const liveTractorOffer = request.serviceType === 'tractor' && request.startAt
          && isLiveTractorOffer(request.startAt, request.createdAt);
        // A live job starts when accepted, even if the driver replies hours later.
        if (liveTractorOffer && request.durationHours) {
          request.startAt = respondedAt;
          request.startDate = currentFarmDate(respondedAt);
          request.endDate = currentFarmDate(new Date(respondedAt.getTime() + request.durationHours * 60 * 60 * 1000));
        }
        const scheduledForLater = Boolean(request.startAt && !liveTractorOffer && request.serviceType === 'tractor');
        const range = requestTimeRange(request.startDate, request.endDate,
          request.serviceType === 'tractor' ? request.startAt : null,
          request.serviceType === 'tractor' ? request.durationHours : null,
          request.serviceType === 'tractor' ? acceptingWorker?.tractorTravelBufferMinutes ?? 30 : 0);
        if (await hasSprayConflict(manager, workerId, range.start, range.end)) {
          throw new BadRequestException('You have a confirmed spray booking during this time.');
        }
        if (request.serviceType === 'tractor' && acceptingWorker && request.startAt && request.durationHours
          && conflictsWithManualBlock(acceptingWorker.tractorManualBlocks, request.startAt, request.durationHours, acceptingWorker.tractorTravelBufferMinutes ?? 30)) {
          throw new BadRequestException('This time is already booked outside the app.');
        }
        if (request.serviceType === 'tractor' && !request.tractorServiceMode) throw new BadRequestException('This older offer did not record the service. Ask the farmer to send a new request.');
        if (request.serviceType === 'tractor'
          && (!acceptingWorker?.tractorServiceMode
            || (!request.tractorServiceMode || acceptingWorker.tractorServiceMode !== request.tractorServiceMode)
            || acceptingWorker.tractorInRepair
            || !request.durationHours
            || (scheduledForLater && !(await this.canScheduleTractor(acceptingWorker, request.startAt ?? respondedAt, request.durationHours, respondedAt, manager.getRepository(Booking))))
            || (!scheduledForLater && !acceptingWorker.tractorOnline)
          )) {
          throw new BadRequestException('You are no longer available for this tractor booking.');
        }
        const conflictQuery = manager.getRepository(Booking).createQueryBuilder('booking')
          .innerJoin('booking.request', 'booked_request')
          .where('booking.workerId = :workerId', { workerId })
          .andWhere('booking.status = :status', { status: 'confirmed' });
        if (request.serviceType === 'tractor' && request.startAt && request.durationHours) {
          conflictQuery.innerJoin('booking.worker', 'worker');
          const endAt = new Date(request.startAt.getTime() + request.durationHours * 60 * 60 * 1000);
          conflictQuery.andWhere(`(
            (booked_request."serviceType" = 'tractor'
              AND booked_request."startAt" - (worker."tractorTravelBufferMinutes" * INTERVAL '1 minute') < :endAt
              AND booked_request."startAt" + booked_request."durationHours" * INTERVAL '1 hour'
                + (worker."tractorTravelBufferMinutes" * INTERVAL '1 minute') > :startAt)
            OR (booked_request."serviceType" <> 'tractor'
              AND booked_request."startDate" <= :endDate
              AND booked_request."endDate" >= :startDate)
          )`, { startAt: request.startAt, endAt, startDate: request.startDate, endDate: request.endDate });
        } else {
          conflictQuery.andWhere('booked_request.startDate <= :endDate', { endDate: request.endDate })
            .andWhere('booked_request.endDate >= :startDate', { startDate: request.startDate });
        }
        const conflictingBookingCount = await conflictQuery.getCount();
        if (conflictingBookingCount) {
          throw new BadRequestException('You already have a confirmed booking that overlaps these dates.');
        }
        const bookingRepository = manager.getRepository(Booking);
        const acceptedRow = await bookingRepository.createQueryBuilder('booking')
          .select('COALESCE(SUM(booking.peopleCount), 0)', 'count')
          .where('booking.requestId = :requestId', { requestId })
          .andWhere('booking.status = :status', { status: 'confirmed' })
          .getRawOne<{ count: string }>();
        const acceptedCount = Number(acceptedRow?.count ?? 0);
        if (acceptedCount >= request.peopleNeeded) {
          throw new BadRequestException('This request already has enough confirmed workers.');
        }
        const groupSize = request.serviceType === 'tractor'
          ? 1
          : labourAvailabilityRangeCapacity(
            acceptingWorker?.labourAvailablePeopleByDate,
            requestDateKeys(request.startDate, request.endDate),
          );
        const peopleCount = Math.min(groupSize, request.peopleNeeded - acceptedCount);
        await bookingRepository.save(bookingRepository.create({
          requestId,
          workerId,
          farmerId: request.farmerId,
          peopleCount,
          status: 'confirmed',
          confirmedAt: respondedAt,
          tractorProgress: request.serviceType === 'tractor' ? 'accepted' : null,
          tractorProgressUpdatedAt: request.serviceType === 'tractor' ? respondedAt : null,
        }));
        await manager.query(`
          UPDATE "request_recipients" AS recipient
          SET "status" = 'declined',
              "declineReason" = 'already_booked',
              "respondedAt" = $3
          FROM "labour_requests" AS overlapping
          WHERE recipient."requestId" = overlapping."id"
            AND recipient."workerId" = $1
            AND recipient."status" = 'pending'
            AND overlapping."status" = 'open'
            AND overlapping."id" <> $2
            AND overlapping."startDate" <= $4::date
            AND overlapping."endDate" >= $5::date
        `, [workerId, requestId, new Date(), request.endDate, request.startDate]);
        if (acceptedCount + peopleCount >= request.peopleNeeded) {
          request.status = 'filled';
          await manager.getRepository(RequestEntity).save(request);
          const outstanding = await manager.getRepository(RequestRecipient).find({
            where: { requestId, status: In(['pending', 'queued']) },
          });
          closedWorkerIds = outstanding.filter((entry) => entry.status === 'pending').map((entry) => entry.workerId);
          await manager.getRepository(RequestRecipient).createQueryBuilder()
            .update()
            .set({ status: 'cancelled', respondedAt })
            .where('"requestId" = :requestId', { requestId })
            .andWhere('"status" IN (:...statuses)', { statuses: ['pending', 'queued'] })
            .execute();
        }
      } else if (request.serviceType === 'tractor') {
        nextWorkerId = await this.promoteNextTractorRecipient(manager, request, respondedAt);
      }

      return {
        response: { requestId, workerId, status },
        farmerId: request.farmerId,
        requestTitle: request.title,
        nextWorkerId,
        closedWorkerIds,
      };
    });
    void this.notifications.sendToUsers([result.farmerId], {
      title: status === RequestResponseAction.ACCEPT ? 'Request accepted' : 'Request declined',
      body: `${worker.firstName} ${worker.lastName} ${status === RequestResponseAction.ACCEPT ? 'accepted' : 'declined'} "${result.requestTitle}".`.trim(),
      data: {
        type: status === RequestResponseAction.ACCEPT ? 'request_accepted' : 'request_declined',
        recipientRole: 'farmer',
        requestId,
        workerId,
      },
    });
    if (result.nextWorkerId) {
      void this.notifications.sendToUsers([result.nextWorkerId], {
        title: 'New tractor offer',
        body: `${worker.firstName} ${worker.lastName} passed on "${result.requestTitle}". You have a limited time to respond.`.trim(),
        data: { type: 'request_created', recipientRole: 'worker', requestId },
        priority: 'high',
        channelId: 'tractor-offers',
      });
    }
    if (result.closedWorkerIds.length && status === RequestResponseAction.ACCEPT) {
      void this.notifications.sendToUsers(result.closedWorkerIds, {
        title: 'Request filled',
        body: `“${result.requestTitle}” has enough confirmed workers. No reply is needed.`,
        data: { type: 'request_filled', recipientRole: 'worker', requestId },
      });
    }
    return result.response;
  }

  /**
   * Advances a tractor offer to the next queued driver after a decline or timeout.
   */
  private async promoteNextTractorRecipient(
    manager: EntityManager,
    request: RequestEntity,
    now: Date,
  ): Promise<string | null> {
    const recipientRepository = manager.getRepository(RequestRecipient);
    while (true) {
      const nextRecipient = await recipientRepository.findOne({
        where: { requestId: request.id, status: 'queued' },
        order: { dispatchOrder: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!nextRecipient) {
        request.status = 'expired';
        await manager.getRepository(RequestEntity).save(request);
        return null;
      }

      const driver = await manager.getRepository(User).findOne({ where: { id: nextRecipient.workerId }, lock: { mode: 'pessimistic_write' } });
      const scheduledForLater = Boolean(request.startAt && !isLiveTractorOffer(request.startAt, request.createdAt));
      const canAccept = Boolean(
        driver?.tractorServiceMode
        && request.tractorServiceMode && driver.tractorServiceMode === request.tractorServiceMode
        && !driver.tractorInRepair
        && request.durationHours
        && (scheduledForLater
          ? await this.canScheduleTractor(driver, request.startAt ?? now, request.durationHours, now, manager.getRepository(Booking))
          : driver.tractorOnline),
      );
      if (!canAccept || !driver || !request.durationHours) {
        nextRecipient.status = 'cancelled';
        nextRecipient.respondedAt = now;
        await recipientRepository.save(nextRecipient);
        continue;
      }

      const bookingStartAt = request.startAt ?? now;
      const range = requestTimeRange(request.startDate, request.endDate, bookingStartAt, request.durationHours, driver.tractorTravelBufferMinutes ?? 30);
      if (conflictsWithManualBlock(driver.tractorManualBlocks, bookingStartAt, request.durationHours, driver.tractorTravelBufferMinutes ?? 30)
        || await hasSprayConflict(manager, driver.id, range.start, range.end)) {
        nextRecipient.status = 'cancelled';
        nextRecipient.respondedAt = now;
        await recipientRepository.save(nextRecipient);
        continue;
      }
      const endAt = new Date(bookingStartAt.getTime() + request.durationHours * 60 * 60 * 1000);
      const startDate = request.startAt ? request.startDate : currentFarmDate(now);
      const endDate = request.startAt ? request.endDate : currentFarmDate(endAt);
      const conflictCount = await manager.getRepository(Booking).createQueryBuilder('booking')
        .innerJoin('booking.request', 'booked_request')
        .innerJoin('booking.worker', 'worker')
        .where('booking.workerId = :workerId', { workerId: driver.id })
        .andWhere('booking.status = :status', { status: 'confirmed' })
        .andWhere(`(
          (booked_request."serviceType" = 'tractor'
            AND booked_request."startAt" - (worker."tractorTravelBufferMinutes" * INTERVAL '1 minute') < :endAt
            AND booked_request."startAt" + booked_request."durationHours" * INTERVAL '1 hour'
              + (worker."tractorTravelBufferMinutes" * INTERVAL '1 minute') > :startAt)
          OR (booked_request."serviceType" <> 'tractor'
            AND booked_request."startDate" <= :endDate
            AND booked_request."endDate" >= :startDate)
        )`, { startAt: bookingStartAt, endAt, startDate, endDate })
        .getCount();
      if (conflictCount) {
        nextRecipient.status = 'cancelled';
        nextRecipient.respondedAt = now;
        await recipientRepository.save(nextRecipient);
        continue;
      }

      nextRecipient.status = 'pending';
      nextRecipient.respondedAt = null;
      await recipientRepository.save(nextRecipient);
      // All drivers in the queue share the original deadline.
      await manager.getRepository(RequestEntity).save(request);
      return nextRecipient.workerId;
    }
  }

  async cancelRequest(requestId: string, farmerId: string, reason?: BookingCancellationReasonDto) {
    const result = await this.dataSource.transaction(async (manager) => {
      const requestRepository = manager.getRepository(RequestEntity);
      const request = await requestRepository.findOne({
        where: { id: requestId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!request) throw new NotFoundException('Request not found.');
      if (request.farmerId !== farmerId) throw new ForbiddenException('Only the farmer who created this request can cancel it.');
      if (request.status !== 'open') throw new BadRequestException('Only an open request can be cancelled.');
      // Closing a request stops outstanding invitations. Confirmed bookings remain intact.
      request.status = 'closed';
      request.closeReason = reason ? reason as BookingCancellationReason : null;
      request.closedAt = new Date();
      await requestRepository.save(request);
      const outstanding = await manager.getRepository(RequestRecipient).find({
        where: { requestId, status: In(['pending', 'queued']) },
      });
      await manager.getRepository(RequestRecipient).createQueryBuilder()
        .update()
        .set({ status: 'cancelled', respondedAt: new Date() })
        .where('"requestId" = :requestId', { requestId })
        .andWhere('"status" IN (:...statuses)', { statuses: ['pending', 'queued'] })
        .execute();
      return {
        response: { requestId, status: request.status },
        title: request.title,
        workerIds: outstanding.filter((entry) => entry.status === 'pending').map((entry) => entry.workerId),
      };
    });
    if (result.workerIds.length) {
      void this.notifications.sendToUsers(result.workerIds, {
        title: 'Request closed',
        body: `The farmer closed “${result.title}”. No reply is needed.`,
        data: { type: 'request_closed', recipientRole: 'worker', requestId },
      });
    }
    return result.response;
  }

  async repeatRequest(requestId: string, farmerId: string, workerId: string): Promise<RequestEntity> {
    const request = await this.requests.findOne({ where: { id: requestId } });
    if (!request) throw new NotFoundException('Request not found.');
    if (request.farmerId !== farmerId) throw new ForbiddenException('Only the farmer who created this request can send it again.');
    if (!['expired', 'closed'].includes(request.status)) {
      throw new BadRequestException('Only an expired or cancelled request can be sent again.');
    }
    const recipient = await this.recipients.findOne({ where: { requestId, workerId } });
    if (!recipient) throw new BadRequestException('This worker was not part of the original request.');
    if (request.serviceType === 'tractor' && !request.tractorServiceMode) throw new BadRequestException('This older request did not record the service. Please create a new request and choose a service.');
    const repeatedStartAt = request.serviceType === 'tractor'
      ? (() => {
        const nextMorning = new Date(Date.now() + 24 * 60 * 60 * 1000);
        nextMorning.setHours(8, 0, 0, 0);
        return nextMorning;
      })()
      : null;
    const repeatedDurationHours = request.serviceType === 'tractor' ? request.durationHours : null;
    if (request.serviceType === 'tractor' && !repeatedDurationHours) {
      throw new BadRequestException('This tractor request is missing its booking duration.');
    }
    const repeatedEndAt = repeatedStartAt && repeatedDurationHours
      ? new Date(repeatedStartAt.getTime() + repeatedDurationHours * 60 * 60 * 1000)
      : null;
    const repeated = await this.create({
      serviceType: request.serviceType,
      tractorServiceMode: request.tractorServiceMode ?? undefined,
      title: request.title,
      workType: request.workType,
      crop: request.crop,
      farmLocationId: request.farmLocationId,
      area: request.area,
      startDate: repeatedStartAt ? currentFarmDate(repeatedStartAt) : request.startDate,
      endDate: repeatedEndAt ? currentFarmDate(repeatedEndAt) : request.endDate,
      ...(repeatedStartAt ? { startAt: repeatedStartAt.toISOString() } : {}),
      ...(repeatedDurationHours ? { durationHours: repeatedDurationHours } : {}),
      peopleNeeded: 1,
      payPerDay: request.payPerDay,
      imageUrl: this.media.toClientUrl(request.imageUrl),
      farmerId,
      workerIds: [workerId],
    });
    return repeated;
  }

  async listBookings(userId: string, role: BookingPartyRole, bucket: BookingBucket) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User profile not found.');
    if (!user.roles.includes(role)) throw new ForbiddenException('This profile cannot view these bookings.');
    await this.expirePendingRequests();
    await this.completePastBookings();

    if (bucket === 'pending' && role === 'farmer') {
      const labourRequests = await this.requests.find({
        where: { farmerId: userId, serviceType: 'labour', status: 'open' },
        order: { createdAt: 'DESC' },
      });
      const labourItems = labourRequests
        .filter((request) => request.expiresAt > new Date())
        .map((request) => ({
          type: 'request' as const,
          request: this.requestSummary(request),
          responseStatus: 'pending' as const,
          declineReason: null,
          expiresAt: request.expiresAt,
          worker: null,
          farmer: this.userSummary(user),
        }));
      const recipients = await this.recipients.find({
        where: { status: 'pending', request: { farmerId: userId, status: 'open' } },
        relations: { request: true, worker: true },
        order: { request: { createdAt: 'DESC' } },
      });
      const tractorItems = recipients
        .filter((recipient) => recipient.request.serviceType === 'tractor')
        .filter((recipient) => recipient.request.expiresAt > new Date())
        .map((recipient) => ({
          type: 'request' as const,
          request: this.requestSummary(recipient.request),
          responseStatus: recipient.status,
          declineReason: recipient.declineReason,
          expiresAt: recipient.request.expiresAt,
          worker: this.userSummary(recipient.worker, 'Farm worker'),
          farmer: this.userSummary(user),
        }));
      return this.withFarmerRequestProgress([...labourItems, ...tractorItems]);
    }

    const where = role === 'farmer' ? { farmerId: userId } : { workerId: userId };
    const bookings = await this.bookings.find({
      where,
      relations: { request: true, worker: true, farmer: true },
      order: { confirmedAt: 'DESC' },
    });
    const today = currentFarmDate();
    const bookingItems = bookings.filter((booking) => {
      const ended = (booking.request.serviceType !== 'tractor' && booking.request.endDate < today)
        || booking.status === 'completed' || booking.status === 'cancelled';
      if (bucket === 'past') return ended;
      if (bucket === 'upcoming') return booking.status === 'confirmed' && !ended;
      return false;
    }).map((booking) => ({
      type: 'booking' as const,
      request: this.requestSummary(booking.request),
      booking: {
        requestId: booking.requestId,
        workerId: booking.workerId,
        status: booking.status,
        peopleCount: booking.peopleCount,
        tractorProgress: booking.tractorProgress,
        tractorProgressUpdatedAt: booking.tractorProgressUpdatedAt,
        confirmedAt: booking.confirmedAt,
        cancellationReason: booking.cancellationReason,
        cancelledAt: booking.cancelledAt,
      },
      responseStatus: 'accepted' as const,
      worker: { ...this.userSummary(booking.worker, booking.request.serviceType === 'tractor' ? 'Tractor owner' : 'Farm worker'),
        ...(role === 'farmer' && booking.status === 'confirmed' ? { phone: booking.worker.phone } : {}) },
      farmer: { ...this.userSummary(booking.farmer),
        ...(role === 'labour' && booking.status === 'confirmed' ? { phone: booking.farmer.phone } : {}) },
    }));
    if (bucket !== 'past') return role === 'farmer' ? this.withFarmerRequestProgress(bookingItems) : bookingItems;

    const recipientWhere = role === 'farmer'
      ? { request: { farmerId: userId }, status: In(['declined', 'expired', 'cancelled'] as RequestRecipientStatus[]) }
      : { workerId: userId, status: In(['declined', 'expired', 'cancelled'] as RequestRecipientStatus[]) };
    const pastRecipients = await this.recipients.find({
      where: recipientWhere,
      relations: { request: true, worker: true },
      order: { respondedAt: 'DESC' },
    });
    const pastFarmerIds = [...new Set(pastRecipients
      .map(({ request }) => request.farmerId)
      .filter((id): id is string => Boolean(id)))];
    const pastFarmers = pastFarmerIds.length ? await this.users.find({ where: { id: In(pastFarmerIds) } }) : [];
    const pastFarmerById = new Map(pastFarmers.map((farmer) => [farmer.id, farmer]));
    const recipientKeysForBookings = new Set(bookings.map((booking) => `${booking.requestId}:${booking.workerId}`));
    const recipientItems = pastRecipients
      .filter((recipient) => !recipientKeysForBookings.has(`${recipient.requestId}:${recipient.workerId}`))
      .map((recipient) => ({
        type: recipient.status === 'expired' ? 'expired' as const : 'request' as const,
        request: role === 'labour'
          ? this.workerRequestSummary(recipient.request)
          : this.requestSummary(recipient.request),
        responseStatus: recipient.status,
        declineReason: recipient.declineReason,
        expiresAt: recipient.request.expiresAt,
        worker: role === 'farmer'
          ? this.userSummary(recipient.worker, recipient.request.serviceType === 'tractor' ? 'Tractor owner' : 'Farm worker')
          : this.userSummary(user),
        farmer: role === 'farmer'
          ? this.userSummary(user)
          : recipient.request.farmerId && pastFarmerById.has(recipient.request.farmerId)
            ? this.userSummary(pastFarmerById.get(recipient.request.farmerId)!)
            : null,
      }));
    const items = [...bookingItems, ...recipientItems];
    return role === 'farmer' ? this.withFarmerRequestProgress(items) : items;
  }

  private async withFarmerRequestProgress<T extends { request: { id: string } }>(items: T[]) {
    const ids = [...new Set(items.map((item) => item.request.id))];
    if (!ids.length) return items;
    const [confirmed, pending] = await Promise.all([
      this.bookings.createQueryBuilder('booking')
        .select('booking.requestId', 'requestId')
        .addSelect('SUM(booking.peopleCount)', 'count')
        .where('booking.requestId IN (:...ids)', { ids })
        .andWhere('booking.status IN (:...statuses)', { statuses: ['confirmed', 'completed'] })
        .groupBy('booking.requestId')
        .getRawMany<{ requestId: string; count: string }>(),
      this.recipients.createQueryBuilder('recipient')
        .select('recipient.requestId', 'requestId')
        .addSelect('COUNT(*)', 'count')
        .where('recipient.requestId IN (:...ids)', { ids })
        .andWhere('recipient.status = :status', { status: 'pending' })
        .groupBy('recipient.requestId')
        .getRawMany<{ requestId: string; count: string }>(),
    ]);
    const confirmedByRequest = new Map(confirmed.map((row) => [row.requestId, Number(row.count)]));
    const pendingByRequest = new Map(pending.map((row) => [row.requestId, Number(row.count)]));
    return items.map((item) => ({
      ...item,
      request: {
        ...item.request,
        confirmedPeople: confirmedByRequest.get(item.request.id) ?? 0,
        pendingInvitations: pendingByRequest.get(item.request.id) ?? 0,
      },
    }));
  }

  async getBookingDetails(requestId: string, workerId: string, userId: string) {
    const booking = await this.bookings.findOne({
      where: { requestId, workerId },
      relations: { request: true, worker: true, farmer: true },
    });
    if (!booking) throw new NotFoundException('Booking not found.');
    if (userId !== booking.workerId && userId !== booking.farmerId) {
      throw new ForbiddenException('You are not part of this booking.');
    }
    const farm = booking.request.farmLocationSnapshot ?? (booking.request.farmLocationId
      ? booking.farmer.farms.find((location) => location.id === booking.request.farmLocationId)
      : undefined);
    const now = new Date();
    const trackingActive = booking.request.serviceType === 'tractor'
      && booking.status === 'confirmed'
      && booking.tractorProgress !== null
      && booking.tractorProgress !== 'accepted'
      && booking.tractorProgress !== 'done';
    const driverLocationIsFresh = booking.worker.tractorLocationUpdatedAt !== null
      && now.getTime() - booking.worker.tractorLocationUpdatedAt.getTime() <= TRACTOR_LOCATION_FRESHNESS_MS;
    const farmLatitude = typeof farm?.latitude === 'number' ? farm.latitude : booking.farmer.homeLatitude;
    const farmLongitude = typeof farm?.longitude === 'number' ? farm.longitude : booking.farmer.homeLongitude;
    const routeOrigin = trackingActive
      && driverLocationIsFresh
      && booking.worker.tractorCurrentLatitude !== null
      && booking.worker.tractorCurrentLongitude !== null
      ? { latitude: booking.worker.tractorCurrentLatitude, longitude: booking.worker.tractorCurrentLongitude }
      : null;
    const routeDestination = typeof farmLatitude === 'number' && Number.isFinite(farmLatitude)
      && typeof farmLongitude === 'number' && Number.isFinite(farmLongitude)
      ? { latitude: farmLatitude, longitude: farmLongitude }
      : null;
    const drivingRoute = booking.request.serviceType === 'tractor' && routeOrigin && routeDestination
      ? await this.places.drivingRoute(routeOrigin, routeDestination)
      : null;
    return {
      request: this.requestSummary(booking.request),
      booking: {
        requestId: booking.requestId,
        workerId: booking.workerId,
        status: booking.status,
        peopleCount: booking.peopleCount,
        tractorProgress: booking.tractorProgress,
        tractorProgressUpdatedAt: booking.tractorProgressUpdatedAt,
        confirmedAt: booking.confirmedAt,
        cancellationReason: booking.cancellationReason,
        cancelledAt: booking.cancelledAt,
      },
      worker: {
        ...this.userSummary(booking.worker, booking.request.serviceType === 'tractor' ? 'Tractor owner' : 'Farm worker'),
        phone: booking.status === 'cancelled' ? null : booking.worker.phone,
      },
      farmer: {
        ...this.userSummary(booking.farmer),
        phone: booking.status === 'cancelled' ? null : booking.farmer.phone,
        farmMapLink: farm?.mapLink ?? null,
      },
      tractorLiveLocation: booking.request.serviceType === 'tractor' ? {
        trackingActive,
        driverLocation: trackingActive
          && driverLocationIsFresh
          && booking.worker.tractorCurrentLatitude !== null
          && booking.worker.tractorCurrentLongitude !== null
          ? {
            latitude: booking.worker.tractorCurrentLatitude,
            longitude: booking.worker.tractorCurrentLongitude,
            updatedAt: booking.worker.tractorLocationUpdatedAt,
          }
          : null,
        farmLocation: booking.status === 'confirmed'
          && typeof farmLatitude === 'number'
          && Number.isFinite(farmLatitude)
          && typeof farmLongitude === 'number'
          && Number.isFinite(farmLongitude)
          ? { latitude: farmLatitude, longitude: farmLongitude }
          : null,
        routePolyline: drivingRoute?.encodedPolyline ?? null,
        routeDistanceKm: drivingRoute?.distanceKm ?? null,
        routeDurationSeconds: drivingRoute?.durationSeconds ?? null,
      } : null,
    };
  }

  async listBookingMessages(requestId: string, workerId: string, userId: string) {
    const booking = await this.bookings.findOne({ where: { requestId, workerId } });
    if (!booking) throw new NotFoundException('Booking not found.');
    if (userId !== booking.workerId && userId !== booking.farmerId) throw new ForbiddenException('You are not part of this booking.');
    const messages = await this.bookingMessages.find({
      where: { requestId, workerId },
      order: { createdAt: 'ASC' },
      take: 100,
    });
    const users = await this.users.find({ where: [{ id: booking.farmerId }, { id: booking.workerId }] });
    const names = new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim() || 'Farmhands user']));
    return messages.map((message) => ({
      id: message.id,
      senderId: message.senderId,
      senderName: names.get(message.senderId) ?? 'Farmhands user',
      message: message.message,
      createdAt: message.createdAt,
    }));
  }

  async sendBookingMessage(requestId: string, workerId: string, userId: string, messageText: string) {
    const booking = await this.bookings.findOne({ where: { requestId, workerId }, relations: { request: true } });
    if (!booking) throw new NotFoundException('Booking not found.');
    if (userId !== booking.workerId && userId !== booking.farmerId) throw new ForbiddenException('You are not part of this booking.');
    if (booking.status === 'cancelled') throw new BadRequestException('Messages are unavailable for a cancelled booking.');
    const message = await this.bookingMessages.save(this.bookingMessages.create({
      requestId,
      workerId,
      senderId: userId,
      message: messageText.trim(),
    }));
    const recipientId = userId === booking.workerId ? booking.farmerId : booking.workerId;
    const sender = userId === booking.workerId ? 'The worker' : 'The farmer';
    void this.notifications.sendToUsers([recipientId], {
      title: 'New booking message',
      body: `${sender} sent you a message about "${booking.request.title}".`,
      data: { type: 'booking_message', recipientRole: userId === booking.workerId ? 'farmer' : 'worker', requestId, workerId },
    });
    return { id: message.id, senderId: message.senderId, message: message.message, createdAt: message.createdAt };
  }

  /** Records the driver's next job milestone and completes the booking at the final step. */
  async updateTractorBookingProgress(
    requestId: string,
    workerId: string,
    userId: string,
    progress: TractorBookingProgress,
  ) {
    if (userId !== workerId) {
      throw new ForbiddenException('Only the booked driver can update tractor job progress.');
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const booking = await manager.getRepository(Booking).findOne({
        where: { requestId, workerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!booking) throw new NotFoundException('Booking not found.');
      const request = await manager.getRepository(RequestEntity).findOne({ where: { id: requestId } });
      if (!request || request.serviceType !== 'tractor') {
        throw new BadRequestException('Progress updates are only available for tractor bookings.');
      }
      if (booking.status !== 'confirmed') {
        throw new BadRequestException('Only an active tractor booking can be updated.');
      }

      // Do not let a driver start travelling from the previous day.
      if (progress === 'on_the_way' && request.startAt
        && currentFarmDate(request.startAt) > currentFarmDate()) {
        throw new BadRequestException('You can start this tractor trip on the booking date.');
      }

      if (!canAdvanceTractorProgress(booking.tractorProgress, progress)) {
        throw new BadRequestException('Move the tractor booking to the next progress step.');
      }

      booking.tractorProgress = progress;
      booking.tractorProgressUpdatedAt = new Date();
      if (progress === 'done') booking.status = 'completed';
      await manager.getRepository(Booking).save(booking);
      return {
        booking,
        requestTitle: request.title,
      };
    });

    const progressLabels: Record<TractorBookingProgress, string> = {
      accepted: 'accepted the job',
      on_the_way: 'is on the way',
      arrived: 'has arrived',
      working: 'started work',
      done: 'completed the job',
    };
    void this.notifications.sendToUsers([result.booking.farmerId], {
      title: 'Tractor booking update',
      body: `Your driver ${progressLabels[progress]} for "${result.requestTitle}".`,
      data: { type: 'booking_progress', recipientRole: 'farmer', requestId, workerId },
    });
    return {
      requestId,
      workerId,
      status: result.booking.status,
      tractorProgress: result.booking.tractorProgress,
    };
  }

  async cancelBooking(requestId: string, workerId: string, userId: string, reason: BookingCancellationReasonDto) {
    const result = await this.dataSource.transaction(async (manager) => {
      const requestRepository = manager.getRepository(RequestEntity);
      const request = await requestRepository.findOne({
        where: { id: requestId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!request) throw new NotFoundException('Request not found.');
      const bookingRepository = manager.getRepository(Booking);
      const booking = await bookingRepository.findOne({
        where: { requestId, workerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!booking) throw new NotFoundException('Booking not found.');
      if (userId !== booking.workerId && userId !== booking.farmerId) {
        throw new ForbiddenException('You are not part of this booking.');
      }
      if (booking.status !== 'confirmed') throw new BadRequestException('Only a confirmed booking can be cancelled.');

      booking.status = 'cancelled';
      booking.cancellationReason = reason as BookingCancellationReason;
      booking.cancelledBy = userId;
      booking.cancelledAt = new Date();
      await bookingRepository.save(booking);
      await manager.getRepository(RequestRecipient).update(
        { requestId, workerId },
        { status: 'cancelled', respondedAt: booking.cancelledAt },
      );

      const confirmedRow = await bookingRepository.createQueryBuilder('booking')
        .select('COALESCE(SUM(booking.peopleCount), 0)', 'count')
        .where('booking.requestId = :requestId', { requestId })
        .andWhere('booking.status = :status', { status: 'confirmed' })
        .getRawOne<{ count: string }>();
      const confirmedCount = Number(confirmedRow?.count ?? 0);
      let nextWorkerId: string | null = null;
      if (request.serviceType === 'tractor' && request.status === 'filled'
        && confirmedCount < request.peopleNeeded && request.endDate >= currentFarmDate()) {
        request.status = 'open';
        await requestRepository.save(request);
        nextWorkerId = await this.promoteNextTractorRecipient(manager, request, new Date());
      } else if (request.status === 'filled' && confirmedCount < request.peopleNeeded
        && request.expiresAt > new Date() && request.endDate >= currentFarmDate()) {
        request.status = 'open';
        await requestRepository.save(request);
      }
      return {
        response: { requestId, workerId, status: booking.status, cancellationReason: booking.cancellationReason },
        farmerId: booking.farmerId,
        requestTitle: request.title,
        nextWorkerId,
      };
    });
    const recipientId = userId === workerId ? result.farmerId : workerId;
    const actor = userId === workerId ? 'A worker' : 'The farmer';
    void this.notifications.sendToUsers([recipientId], {
      title: 'Booking cancelled',
      body: `${actor} cancelled the booking for "${result.requestTitle}".`,
      data: { type: 'booking_cancelled', recipientRole: userId === workerId ? 'farmer' : 'worker', requestId, workerId },
    });
    if (result.nextWorkerId) {
      void this.notifications.sendToUsers([result.nextWorkerId], {
        title: 'New tractor offer',
        body: `A tractor booking was cancelled. You have a limited time to respond to "${result.requestTitle}".`,
        data: { type: 'request_created', recipientRole: 'worker', requestId },
        channelId: 'tractor-offers',
      });
    }
    return result.response;
  }

  /** Expire unanswered offers at their deadline. Declines advance the queue before then. */
  private async expirePendingRequests(): Promise<void> {
    const now = new Date();
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(RequestRecipient).createQueryBuilder()
        .update()
        .set({ status: 'expired', respondedAt: now })
        .where(`"status" = 'pending'`)
        .andWhere(`"requestId" IN (
          SELECT "id" FROM "labour_requests"
          WHERE "expiresAt" <= :now AND "status" = 'open' AND "serviceType" <> 'tractor'
        )`, { now })
        .execute();
      await manager.getRepository(RequestEntity).createQueryBuilder()
        .update()
        .set({ status: 'expired' })
        .where(`"status" = 'open'`)
        .andWhere(`"serviceType" <> 'tractor'`)
        .andWhere(`"expiresAt" <= :now`, { now })
        .execute();
    });

    const expiredTractorOffers = await this.requests.createQueryBuilder('request')
      .select('request.id', 'id')
      .where('request.serviceType = :serviceType', { serviceType: 'tractor' })
      .andWhere('request.status = :status', { status: 'open' })
      .andWhere('request.expiresAt <= :now', { now })
      .getRawMany<{ id: string }>();

    for (const { id } of expiredTractorOffers) {
      await this.dataSource.transaction(async (manager) => {
        const request = await manager.getRepository(RequestEntity).findOne({
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!request || request.status !== 'open' || request.expiresAt > now) return null;

        await manager.getRepository(RequestRecipient).createQueryBuilder()
          .update()
          .set({ status: 'expired', respondedAt: now })
          .where('"requestId" = :requestId', { requestId: id })
          .andWhere('"status" IN (:...statuses)', { statuses: ['pending', 'queued'] })
          .execute();
        request.status = 'expired';
        await manager.getRepository(RequestEntity).save(request);
      });
    }
  }

  private async completePastBookings(): Promise<void> {
    const now = new Date();
    await this.bookings.createQueryBuilder()
      .update()
      .set({ status: 'completed' as BookingStatus })
      .where(`"status" = 'confirmed'`)
      .andWhere(`"requestId" IN (
        SELECT "id" FROM "labour_requests"
        WHERE "serviceType" <> 'tractor' AND "endDate" < :today
      )`, { today: currentFarmDate(now) })
      .execute();
  }

  private requestSummary(request: RequestEntity) {
    return {
      id: request.id,
      title: request.title,
      workType: request.workType,
      crop: request.crop,
      area: request.area,
      farmLocationId: request.farmLocationId,
      startDate: request.startDate,
      endDate: request.endDate,
      peopleNeeded: request.peopleNeeded,
      payPerDay: request.payPerDay,
      serviceType: request.serviceType,
      tractorServiceMode: request.tractorServiceMode,
      startAt: request.startAt,
      durationHours: request.durationHours,
      status: request.status,
      expiresAt: request.expiresAt,
    };
  }

  private workerRequestSummary(request: RequestEntity) {
    const summary = this.requestSummary(request);
    return { ...summary, area: request.farmLocationSnapshot?.areaName || 'Farm area', farmLocationId: null };
  }

  private userSummary(user: User, fallbackName?: string) {
    const name = `${user.firstName} ${user.lastName}`.trim();
    return {
      id: user.id,
      name: name || fallbackName || (user.tractorServiceMode ? 'Tractor owner' : user.roles.includes('farmer') ? 'Farmer' : 'Farm worker'),
      profileImageUrl: this.media.toClientUrl(user.profileImageUrl),
      area: user.labourArea || user.homeAddress,
    };
  }
}
import { conflictsWithManualBlock } from '../common/tractor-manual-block';
