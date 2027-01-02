import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { NotificationOutbox } from '../notifications/notification-outbox.entity';
import { AsyncJobsService } from '../jobs/async-jobs.service';
import { distanceInKm, Coordinates } from '../common/distance';
import { CreateSprayBookingDto, SaveSprayProfileDto } from './spray.dto';
import { SprayBooking, SprayOperatorProfile } from './spray.entity';
import { parseSpraySlot, spraySlots } from './spray-slots';
import { legacySprayRates, resolveSprayRate, validateSprayRates } from './spray-pricing';
import { hasOtherBookingConflict, hasSprayConflict, otherBookingRanges, validSprayDate } from './spray-conflicts';

function coordinates(user: User): Coordinates | null {
  return user.homeLatitude != null && user.homeLongitude != null
    && Number.isFinite(user.homeLatitude) && Math.abs(user.homeLatitude) <= 90
    && Number.isFinite(user.homeLongitude) && Math.abs(user.homeLongitude) <= 180
    ? { latitude: user.homeLatitude, longitude: user.homeLongitude } : null;
}

@Injectable()
export class SprayService implements OnModuleInit {
  constructor(
    private readonly db: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(SprayOperatorProfile) private readonly profiles: Repository<SprayOperatorProfile>,
    @InjectRepository(SprayBooking) private readonly bookings: Repository<SprayBooking>,
    private readonly jobs: AsyncJobsService,
  ) {}

  async onModuleInit() {
    this.jobs.registerHandler('spray.expire', async () => {
      const due = await this.bookings.createQueryBuilder('booking')
        .select('DISTINCT booking.operatorId', 'operatorId')
        .where('booking.status = :status AND booking.expiresAt <= :now', { status: 'pending', now: new Date() })
        .getRawMany<{ operatorId: string }>();
      for (const { operatorId } of due) {
        await this.db.transaction(async (manager) => {
          await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [operatorId]);
          await this.expireHolds(manager, operatorId, new Date());
        });
      }
    });
    await this.jobs.ensureRecurringJob('spray-expiry', 'spray.expire');
  }

  private async requireRole(id: string, role: 'farmer' | 'sprayer') {
    const user = await this.users.findOneBy({ id });
    if (!user || !user.roles.includes(role)) throw new ForbiddenException('This profile cannot perform this action.');
    return user;
  }

  private async operator(profile: SprayOperatorProfile, user: User) {
    return {
      id: user.id, name: (user.firstName + ' ' + user.lastName).trim() || 'Spray operator',
      area: user.homeAddress?.trim().slice(0, 160) || '', serviceRadiusKm: profile.serviceRadiusKm, ratePerAcre: profile.ratePerAcre,
      serviceRates: profile.serviceRates ?? legacySprayRates(profile.ratePerAcre, profile.equipment),
      rating: null, reviewCount: 0,
      equipment: profile.equipment, available: profile.available && Boolean(coordinates(user)) && user.roles.includes('sprayer'),
    };
  }

  async getProfile(id: string) {
    const user = await this.requireRole(id, 'sprayer');
    const profile = await this.profiles.findOneBy({ userId: id });
    return profile ? this.operator(profile, user) : null;
  }

  async saveProfile(id: string, input: SaveSprayProfileDto) {
    const profile = await this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const user = await manager.getRepository(User).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!user?.roles.includes('sprayer')) throw new ForbiddenException('A sprayer profile is required.');
      if (input.available && !coordinates(user)) throw new BadRequestException('Save your home location before going available.');
      const repo = manager.getRepository(SprayOperatorProfile);
      const existing = await repo.findOneBy({ userId: id });
      const serviceRadiusKm = input.serviceRadiusKm ?? existing?.serviceRadiusKm;
      if (serviceRadiusKm === undefined) throw new BadRequestException('Provide a service radius.');
      const previousRates = existing
        ? validateSprayRates(existing.serviceRates ?? legacySprayRates(existing.ratePerAcre, existing.equipment)) : undefined;
      const legacyUnchanged = existing
        && (input.ratePerAcre === undefined || input.ratePerAcre === existing.ratePerAcre)
        && (input.equipment === undefined || input.equipment.trim() === existing.equipment);
      let serviceRates;
      let equipment;
      if (input.serviceRates !== undefined) {
        serviceRates = validateSprayRates(input.serviceRates);
        equipment = input.equipment?.trim()
          || [serviceRates.drone !== undefined ? 'Drone' : null, serviceRates.petrolPump !== undefined ? 'Petrol pump' : null].filter(Boolean).join(', ');
      } else if (legacyUnchanged && previousRates) {
        // An older client may only change availability or radius.
        serviceRates = previousRates;
        equipment = existing.equipment;
      } else {
        if (previousRates && Object.keys(previousRates).length > 1) {
          throw new ConflictException('Update separate service rates to change a multi-service profile.');
        }
        equipment = input.equipment?.trim() ?? existing?.equipment;
        const legacyRate = input.ratePerAcre ?? existing?.ratePerAcre;
        if (!equipment || legacyRate === undefined) throw new BadRequestException('Provide equipment and a rate, or service rates.');
        serviceRates = validateSprayRates(legacySprayRates(legacyRate, equipment));
      }
      const ratePerAcre = serviceRates.drone ?? serviceRates.petrolPump!;
      return repo.save(repo.create({ userId: id, serviceRadiusKm, available: input.available,
        area: user.homeAddress?.trim().slice(0, 160) || '', equipment, ratePerAcre, serviceRates }));
    });
    return this.operator(profile, await this.requireRole(id, 'sprayer'));
  }

  async listOperators(query: { latitude?: number; longitude?: number; radiusKm?: number; date?: string }) {
    const { latitude, longitude, radiusKm, date } = query;
    if ((latitude === undefined) !== (longitude === undefined)) throw new BadRequestException('Provide both coordinates.');
    if (radiusKm !== undefined && latitude === undefined) throw new BadRequestException('Provide coordinates to filter by radius.');
    if (date && !validSprayDate(date)) throw new BadRequestException('Choose a valid date.');
    const profiles = await this.profiles.find({ relations: { user: true }, where: { available: true } });
    const operators = [];
    for (const profile of profiles) {
      const home = coordinates(profile.user);
      if (!home || !profile.user.roles.includes('sprayer')) continue;
      if (latitude !== undefined && longitude !== undefined) {
        const distance = distanceInKm(home, { latitude, longitude });
        if (distance > profile.serviceRadiusKm || (radiusKm !== undefined && distance > radiusKm)) continue;
      }
      if (date && !(await this.slots(profile.userId, date)).some((slot) => slot.available)) continue;
      operators.push(await this.operator(profile, profile.user));
    }
    return { operators };
  }

  async getOperator(id: string) {
    const profile = await this.profiles.findOne({ where: { userId: id }, relations: { user: true } });
    if (!profile || !profile.user.roles.includes('sprayer')) throw new NotFoundException('Spray operator not found.');
    return this.operator(profile, profile.user);
  }

  async getSlots(id: string, date: string, durationMinutes?: number) {
    await this.getOperator(id);
    return { slots: await this.slots(id, date, durationMinutes) };
  }

  private async slots(id: string, date: string, durationMinutes?: number) {
    const slots = spraySlots(date, new Date(), durationMinutes ?? 60, durationMinutes !== undefined);
    const profile = await this.profiles.findOne({ where: { userId: id }, relations: { user: true } });
    if (!profile?.available || !coordinates(profile.user) || !profile.user.roles.includes('sprayer')) {
      return slots.map((slot) => ({ ...slot, available: false }));
    }
    const startOfDay = new Date(date + 'T00:00:00+05:30');
    const endOfDay = new Date(startOfDay.getTime() + 86400000);
    const [sprayBookings, otherRanges] = await Promise.all([
      this.bookings.createQueryBuilder('booking')
        .where('booking.operatorId = :id', { id })
        .andWhere("(booking.status = 'confirmed' OR (booking.status = 'pending' AND booking.expiresAt > :now))", { now: new Date() })
        .andWhere('booking.startAt < :end AND booking.endAt > :start', { start: startOfDay, end: endOfDay }).getMany(),
      otherBookingRanges(this.db.manager, profile.user),
    ]);
    // Booking repeats these checks under the operator lock.
    return slots.map((slot) => {
      if (!slot.available) return slot;
      const start = new Date(slot.startAt);
      const end = new Date(slot.endAt);
      const busy = sprayBookings.some((booking) => booking.startAt < end && booking.endAt > start)
        || otherRanges.some((range) => range.start < end && range.end > start);
      return { ...slot, available: !busy };
    });
  }

  async book(farmerId: string, key: string | undefined, input: CreateSprayBookingDto) {
    const normalizedKey = key?.trim();
    if (!normalizedKey || normalizedKey.length > 200) throw new BadRequestException('A valid Idempotency-Key is required.');
    if (farmerId === input.operatorId) throw new BadRequestException('You cannot book your own service.');
    const hash = createHash('sha256').update(JSON.stringify([
      input.operatorId, input.slotId, input.areaAcres, input.location.address,
      input.location.latitude, input.location.longitude, input.crop, input.notes ?? '',
      ...(input.durationMinutes === undefined ? [] : [input.durationMinutes]),
      ...(input.serviceType === undefined ? [] : [['serviceType', input.serviceType]]),
      ...(input.expectedRatePerAcre === undefined ? [] : [['expectedRatePerAcre', input.expectedRatePerAcre]]),
    ])).digest('hex');
    return this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['spray-key:' + farmerId + ':' + normalizedKey]);
      const requester = await manager.getRepository(User).findOneBy({ id: farmerId });
      if (!requester?.roles.includes('farmer')) throw new ForbiddenException('Only farmers can book spray services.');
      const repo = manager.getRepository(SprayBooking);
      const previous = await repo.findOneBy({ farmerId, idempotencyKey: normalizedKey });
      if (previous) {
        if (previous.requestHash !== hash) throw new ConflictException('This key was used for a different booking.');
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [previous.operatorId]);
        await this.expireHolds(manager, previous.operatorId, new Date());
        const current = await repo.findOneBy({ id: previous.id });
        if (!current) throw new NotFoundException('Booking not found.');
        return this.response(current);
      }
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.operatorId]);
      await this.expireHolds(manager, input.operatorId, new Date());
      const userRepo = manager.getRepository(User);
      // Both accounts can have both roles. Lock rows in a stable order to
      // avoid deadlocks when two users book each other concurrently.
      const lockedUsers = new Map<string, User | null>();
      for (const id of [farmerId, input.operatorId].sort()) {
        lockedUsers.set(id, await userRepo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }));
      }
      const farmer = lockedUsers.get(farmerId);
      if (!farmer?.roles.includes('farmer')) throw new ForbiddenException('Only farmers can book spray services.');
      const operator = lockedUsers.get(input.operatorId);
      const profile = await manager.getRepository(SprayOperatorProfile).findOneBy({ userId: input.operatorId });
      if (!operator?.roles.includes('sprayer') || !profile?.available || !coordinates(operator)) {
        throw new ConflictException('This spray operator is unavailable.');
      }
      const { serviceType, ratePerAcre } = resolveSprayRate(
        profile.serviceRates ?? legacySprayRates(profile.ratePerAcre, profile.equipment), input.serviceType);
      if (input.expectedRatePerAcre !== undefined && input.expectedRatePerAcre !== ratePerAcre) {
        throw new ConflictException('The spray service rate has changed. Review the updated price.');
      }
      if (distanceInKm(coordinates(operator)!, input.location) > profile.serviceRadiusKm) {
        throw new BadRequestException('The farm is outside the operator service radius.');
      }
      if (!input.location.address.trim() || !input.crop.trim()) throw new BadRequestException('Enter a farm address and crop.');
      const { start, end } = parseSpraySlot(input.slotId, new Date(), input.durationMinutes);
      if (await hasSprayConflict(manager, operator.id, start, end)
        || await hasOtherBookingConflict(manager, operator, start, end)) {
        throw new ConflictException('This slot has already been booked. Choose another slot.');
      }
      const booking = await repo.save(repo.create({
        operatorId: operator.id, farmerId, farmerName: (farmer.firstName + ' ' + farmer.lastName).trim() || 'Farmer',
        startAt: start, endAt: end, areaAcres: input.areaAcres,
        location: { ...input.location, address: input.location.address.trim() }, crop: input.crop.trim(),
        notes: input.notes?.trim() ?? '', serviceType, ratePerAcre, status: 'pending',
        expiresAt: new Date(Math.min(Date.now() + 15 * 60000, start.getTime())), respondedAt: null,
        cancelledAt: null, cancelledBy: null, idempotencyKey: normalizedKey, requestHash: hash,
      }));
      await this.notify(manager, operator.id, booking.id, 'sprayer', 'New spray request', 'A farmer requested your spray service. Respond before the hold expires.');
      return this.response(booking);
    });
  }

  async home(id: string) {
    const profile = await this.getProfile(id);
    const bookings = await this.currentBookings({ operatorId: id });
    return { profile, bookings: await this.bookingListResponses(bookings, 'operator') };
  }

  async farmerBookings(id: string) {
    await this.requireRole(id, 'farmer');
    const bookings = await this.currentBookings({ farmerId: id });
    return { bookings: await this.bookingListResponses(bookings, 'farmer') };
  }

  // Only the participants' authenticated booking lists disclose contact details.
  private async bookingListResponses(bookings: SprayBooking[], viewer: 'operator' | 'farmer') {
    const counterpartId = (booking: SprayBooking) => viewer === 'operator' ? booking.farmerId : booking.operatorId;
    const ids = [...new Set(bookings.filter((booking) => booking.status === 'confirmed').map(counterpartId))];
    const users = new Map(await Promise.all(ids.map(async (id) => [id, await this.users.findOneBy({ id })] as const)));
    return bookings.map((booking) => {
      const user = booking.status === 'confirmed' ? users.get(counterpartId(booking)) : null;
      return { ...this.response(booking),
        ...(viewer === 'operator' ? { farmerPhone: user?.phone || null }
          : { operatorPhone: user?.phone || null, operatorName: user ? `${user.firstName} ${user.lastName}`.trim() || 'Spray operator' : null }),
      };
    });
  }

  private async currentBookings(where: { operatorId?: string; farmerId?: string }) {
    let bookings = await this.bookings.find({ where, order: { startAt: 'ASC' } });
    const now = new Date();
    const operators = [...new Set(bookings.filter((booking) => booking.status === 'pending' && booking.expiresAt <= now)
      .map((booking) => booking.operatorId))];
    if (operators.length) {
      for (const operatorId of operators) {
        await this.db.transaction(async (manager) => {
          await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [operatorId]);
          await this.expireHolds(manager, operatorId, new Date());
        });
      }
      bookings = await this.bookings.find({ where, order: { startAt: 'ASC' } });
    }
    return bookings;
  }

  // Call while holding the operator advisory lock. Every writer uses this lock.
  private async expireHolds(manager: import('typeorm').EntityManager, operatorId: string, now: Date) {
    const repo = manager.getRepository(SprayBooking);
    const pending = await repo.find({ where: { operatorId, status: 'pending' } });
    for (const booking of pending) {
      if (booking.expiresAt > now) continue;
      booking.status = 'expired';
      await repo.save(booking);
      await this.notify(manager, booking.farmerId, booking.id, 'farmer', 'Spray request expired',
        'The operator did not respond before the slot hold expired.');
    }
  }

  async respond(id: string, actorId: string, decision: 'accepted' | 'declined') {
    const result = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(SprayBooking);
      const initial = await repo.findOneBy({ id });
      if (!initial) throw new NotFoundException('Booking not found.');
      if (initial.operatorId !== actorId) throw new ForbiddenException('Only the requested operator can respond.');
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [initial.operatorId]);
      const now = new Date();
      await this.expireHolds(manager, initial.operatorId, now);
      const booking = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!booking) throw new NotFoundException('Booking not found.');
      const operator = await manager.getRepository(User).findOne({ where: { id: actorId }, lock: { mode: 'pessimistic_write' } });
      if (!operator?.roles.includes('sprayer')) throw new ForbiddenException('A sprayer profile is required.');
      if ((decision === 'accepted' && booking.status === 'confirmed')
        || (decision === 'declined' && booking.status === 'declined')) return { booking };
      if (booking.status !== 'pending') return { conflict: true as const };
      if (decision === 'accepted') {
        const profile = await manager.getRepository(SprayOperatorProfile).findOneBy({ userId: actorId });
        const home = coordinates(operator);
        if (!profile?.available || !home || distanceInKm(home, booking.location) > profile.serviceRadiusKm
          || await hasOtherBookingConflict(manager, operator, booking.startAt, booking.endAt)) {
          throw new ConflictException('This slot is no longer available for this operator.');
        }
      }
      booking.status = decision === 'accepted' ? 'confirmed' : 'declined';
      booking.respondedAt = now;
      await repo.save(booking);
      await this.notify(manager, booking.farmerId, booking.id, 'farmer',
        decision === 'accepted' ? 'Spray request accepted' : 'Spray request declined',
        decision === 'accepted' ? 'Your spray booking is confirmed.' : 'The operator declined your spray request.');
      return { booking };
    });
    if ('conflict' in result) throw new ConflictException('This spray request is no longer pending.');
    return this.response(result.booking);
  }

  async cancel(id: string, actorId: string) {
    const result = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(SprayBooking);
      const initial = await repo.findOneBy({ id });
      if (!initial) throw new NotFoundException('Booking not found.');
      if (initial.farmerId !== actorId && initial.operatorId !== actorId) throw new ForbiddenException('This booking belongs to other users.');
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [initial.operatorId]);
      await this.expireHolds(manager, initial.operatorId, new Date());
      const booking = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!booking) throw new NotFoundException('Booking not found.');
      if (booking.farmerId !== actorId && booking.operatorId !== actorId) throw new ForbiddenException('This booking belongs to other users.');
      if (booking.status === 'cancelled') return { booking };
      if (booking.status !== 'pending' && booking.status !== 'confirmed') return { conflict: true as const };
      if (booking.startAt <= new Date()) throw new ConflictException('A started booking cannot be cancelled.');
      booking.status = 'cancelled';
      booking.cancelledBy = actorId;
      booking.cancelledAt = new Date();
      await repo.save(booking);
      await this.notify(manager, actorId === booking.farmerId ? booking.operatorId : booking.farmerId,
        booking.id, actorId === booking.farmerId ? 'sprayer' : 'farmer', 'Spray booking cancelled', 'Your spray booking was cancelled.');
      return { booking };
    });
    if ('conflict' in result) throw new ConflictException('This spray request can no longer be cancelled.');
    return this.response(result.booking);
  }

  private async notify(manager: import('typeorm').EntityManager, recipient: string, bookingId: string, recipientRole: 'farmer' | 'sprayer', title: string, body: string) {
    const outbox = manager.getRepository(NotificationOutbox);
    await outbox.save(outbox.create({
      recipientIds: [recipient], payload: { title, body, data: { type: 'spray_booking', bookingId, recipientRole } },
      status: 'pending', nextAttemptAt: new Date(), attemptCount: 0,
    }));
  }

  private response(booking: SprayBooking) {
    const { id, operatorId, farmerId, farmerName, startAt, endAt, areaAcres, status, location, crop, notes, ratePerAcre, serviceType, expiresAt, respondedAt } = booking;
    return { id, operatorId, farmerId, farmerName, startAt, endAt, areaAcres, status, location, crop, notes, ratePerAcre, serviceType: serviceType ?? undefined, expiresAt, respondedAt };
  }
}

