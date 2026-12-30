import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Booking } from '../requests/booking.entity';
import { conflictsWithManualBlock, makeTractorManualBlock } from '../common/tractor-manual-block';
import { CreateTractorManualBlockDto } from './dto/create-tractor-manual-block.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateTractorLocationDto } from './dto/update-tractor-location.dto';
import { User } from './user.entity';
import { currentFarmDate, filterCurrentAvailabilityDates, isSameDayAvailabilityOpen } from '../common/farm-time';
import { LabourGroup } from '../groups/labour-group.entity';
import { labourGroupCapacity } from '../groups/group-capacity';
import { MediaService } from '../media/media.service';
import { hasSprayConflict } from '../spray/spray-conflicts';
import { SprayBooking } from '../spray/spray.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly media: MediaService,
    private readonly dataSource: DataSource,
  ) {}

  async addTractorManualBlock(id: string, input: CreateTractorManualBlockDto) {
    const block = makeTractorManualBlock(input.startAt, input.durationHours, input.farmerName);
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!user?.roles.includes('labour') || !user.tractorServiceMode) throw new BadRequestException('Set up a tractor service profile first.');
      const start = new Date(block.startAt);
      const end = new Date(start.getTime() + block.durationHours * 3600000);
      const buffer = user.tractorTravelBufferMinutes ?? 30;
      if (await hasSprayConflict(manager, id, new Date(start.getTime() - buffer * 60000), new Date(end.getTime() + buffer * 60000))) {
        throw new BadRequestException('This time overlaps a confirmed spray booking.');
      }
      if (conflictsWithManualBlock(user.tractorManualBlocks, start, block.durationHours, buffer)) {
        throw new BadRequestException('This time overlaps another blocked slot or its travel buffer.');
      }
      const conflict = await manager.getRepository(Booking).createQueryBuilder('booking')
        .innerJoin('booking.request', 'request')
        .where('booking.workerId = :id AND booking.status = :status', { id, status: 'confirmed' })
        .andWhere(`((request."serviceType" = 'tractor' AND request."startAt" - (:buffer * INTERVAL '1 minute') < :end
          AND request."startAt" + request."durationHours" * INTERVAL '1 hour' + (:buffer * INTERVAL '1 minute') > :start)
          OR (request."serviceType" <> 'tractor' AND request."startDate" <= :endDate AND request."endDate" >= :startDate))`,
          { buffer, start, end, startDate: currentFarmDate(start), endDate: currentFarmDate(end) })
        .getCount();
      if (conflict) throw new BadRequestException('This time overlaps a confirmed booking.');
      user.tractorManualBlocks = [...(user.tractorManualBlocks ?? []), block];
      await users.save(user);
      return user.tractorManualBlocks;
    });
  }

  async removeTractorManualBlock(id: string, blockId: string) {
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new NotFoundException('User profile not found');
      user.tractorManualBlocks = (user.tractorManualBlocks ?? []).filter((block) => block.id !== blockId);
      await users.save(user);
      return user.tractorManualBlocks;
    });
  }

  async findProfile(id: string): Promise<User> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new NotFoundException('User profile not found');
      const now = new Date();
      const today = currentFarmDate(now);
      const availableDates = filterCurrentAvailabilityDates(user.labourAvailableDates, now);
      const labourAvailable = isSameDayAvailabilityOpen(now)
        && availableDates.includes(today)
        && user.labourAvailable;
      // Reuse the saved home location for worker discovery when no worker
      // location has been recorded. Keep existing worker locations intact.
      const reuseHomeLocation = user.roles.includes('labour')
        && (user.labourLatitude == null || user.labourLongitude == null)
        && Boolean(user.homeAddress.trim())
        && user.homeLatitude != null && user.homeLongitude != null;
      if (reuseHomeLocation) {
        user.labourArea = user.homeAddress;
        user.labourLatitude = user.homeLatitude;
        user.labourLongitude = user.homeLongitude;
      }
      if (reuseHomeLocation || availableDates.length !== user.labourAvailableDates.length || labourAvailable !== user.labourAvailable) {
        user.labourAvailableDates = availableDates;
        user.labourAvailablePeopleByDate = Object.fromEntries(Object.entries(user.labourAvailablePeopleByDate ?? {}).filter(([date]) => availableDates.includes(date)));
        user.labourWorkPreferencesByDate = Object.fromEntries(Object.entries(user.labourWorkPreferencesByDate ?? {}).filter(([date]) => availableDates.includes(date)));
        user.labourAvailable = labourAvailable;
        await users.save(user);
      }
      return user;
    });
  }

  async updateProfile(id: string, input: UpdateProfileDto): Promise<User> {
    await this.findProfile(id);
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new NotFoundException('User profile not found');
      if (input.roles && !input.roles.includes('sprayer') && user.roles.includes('sprayer')) {
        const futureBookings = await manager.getRepository(SprayBooking).createQueryBuilder('booking')
          .where('booking.operatorId = :id AND booking.endAt > :now', { id, now: new Date() })
          .andWhere("(booking.status = 'confirmed' OR (booking.status = 'pending' AND booking.expiresAt > :now))")
          .getExists();
        if (futureBookings) throw new BadRequestException('Cancel your upcoming spray bookings before removing the sprayer role.');
      }
      // Approval is an administrative decision. A profile owner may retain an
      // existing approval, but cannot grant one through the profile endpoint.
      if ((input.tractorLicenceStatus === 'approved' && user.tractorLicenceStatus !== 'approved')
        || (input.tractorIdStatus === 'approved' && user.tractorIdStatus !== 'approved')) {
        throw new BadRequestException('Verification approval requires an authorized review.');
      }
      const normalizedInput = { ...input };
      if (Object.prototype.hasOwnProperty.call(normalizedInput, 'profileImageUrl')) {
        normalizedInput.profileImageUrl = this.media.toStorageReference(input.profileImageUrl);
      }
      const tractorStartTime = normalizedInput.tractorOnlineStartTime ?? user.tractorOnlineStartTime;
      const tractorEndTime = normalizedInput.tractorOnlineEndTime ?? user.tractorOnlineEndTime;
      if (tractorStartTime >= tractorEndTime) {
        throw new BadRequestException('Tractor online hours must end after they start on the same day.');
      }
      const tractorServiceMode = normalizedInput.tractorServiceMode === undefined
        ? user.tractorServiceMode
        : normalizedInput.tractorServiceMode;
      const tractorInRepair = normalizedInput.tractorInRepair ?? user.tractorInRepair;
      const tractorOnline = normalizedInput.tractorOnline ?? user.tractorOnline;
      if (tractorOnline && !tractorServiceMode) {
        throw new BadRequestException('Choose a tractor service mode before going online.');
      }
      if (normalizedInput.tractorServiceMode !== undefined
        && normalizedInput.tractorServiceMode !== user.tractorServiceMode
        && tractorOnline) {
        throw new BadRequestException('Turn off online status before changing tractor service mode.');
      }
      if (!tractorServiceMode && (tractorOnline || tractorInRepair)) {
        throw new BadRequestException('Turn off online and repair status before removing tractor service mode.');
      }
      if (normalizedInput.tractorOnline === true && tractorInRepair) {
        throw new BadRequestException('A tractor marked for repair cannot go online.');
      }
      const now = new Date();
      const today = currentFarmDate(now);
      const sameDayOpen = isSameDayAvailabilityOpen(now);
      const previousDates = new Set(user.labourAvailableDates);
      const previousCapacities = user.labourAvailablePeopleByDate ?? {};
      if (!sameDayOpen) {
        const addsToday = normalizedInput.labourAvailableDates?.some((date) => date.slice(0, 10) === today)
          && !user.labourAvailableDates.some((date) => date.slice(0, 10) === today);
        if (normalizedInput.labourAvailable === true || addsToday) {
          throw new BadRequestException('Same-day availability can only be set before 7:00 a.m. India time.');
        }
      }
      Object.assign(user, normalizedInput);
      if (user.roles.includes('labour') && normalizedInput.homeLatitude != null
        && normalizedInput.homeLongitude != null && normalizedInput.labourLatitude === undefined
        && normalizedInput.labourLongitude === undefined) {
        user.labourArea = user.homeAddress;
        user.labourLatitude = user.homeLatitude;
        user.labourLongitude = user.homeLongitude;
      }
      if (normalizedInput.tractorInRepair === true) user.tractorOnline = false;
      user.labourAvailableDates = filterCurrentAvailabilityDates(user.labourAvailableDates, now);
      if (normalizedInput.labourAvailableDates || normalizedInput.labourAvailablePeopleByDate) {
        const submittedCapacities = normalizedInput.labourAvailablePeopleByDate;
        if (submittedCapacities && Object.keys(submittedCapacities).some((date) => !user.labourAvailableDates.includes(date))) {
          throw new BadRequestException('Availability headcounts can only be set for available dates.');
        }
        const newDates = user.labourAvailableDates.filter((date) => !previousDates.has(date));
        const group = newDates.length ? await manager.getRepository(LabourGroup).findOne({ where: { leaderId: user.id } }) : null;
        user.labourAvailablePeopleByDate = Object.fromEntries(user.labourAvailableDates.map((date) => [
          date,
          submittedCapacities?.[date]
            ?? (previousDates.has(date) ? previousCapacities[date] ?? 1 : labourGroupCapacity(group)),
        ]));
      }
      const preferences = normalizedInput.labourWorkPreferencesByDate;
      if (preferences && Object.entries(preferences).some(([date, preference]) =>
        !user.labourAvailableDates.includes(date) || preference.workTypes.some((skill) => !user.labourSkills.includes(skill)))) {
        throw new BadRequestException('Work preferences must use your profile skills and available dates.');
      }
      user.labourWorkPreferencesByDate = Object.fromEntries(
        Object.entries(preferences ?? user.labourWorkPreferencesByDate ?? {})
          .filter(([date]) => user.labourAvailableDates.includes(date))
          .map(([date, preference]) => [date, {
            ...preference,
            workTypes: preference.workTypes.filter((skill) => user.labourSkills.includes(skill)),
          }] as const)
          .filter(([, preference]) => preference.workTypes.length > 0),
      );
      user.labourAvailable = sameDayOpen
        && user.labourAvailableDates.includes(today)
        && user.labourAvailable;
      return users.save(user);
    });
  }

  async updateTractorLocation(id: string, input: UpdateTractorLocationDto): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const users = manager.getRepository(User);
      const user = await users.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new NotFoundException('User profile not found.');
      if (!user.tractorServiceMode || user.tractorInRepair) {
        throw new BadRequestException('Complete your tractor service profile before sharing your location.');
      }
      user.tractorCurrentLatitude = input.latitude;
      user.tractorCurrentLongitude = input.longitude;
      user.tractorLocationUpdatedAt = new Date();
      await users.save(user);
    });
  }

  async deleteAccount(id: string): Promise<void> {
    const user = await this.findProfile(id);
    await this.users.remove(user);
  }
}
