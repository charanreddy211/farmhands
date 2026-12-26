import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateTractorLocationDto } from './dto/update-tractor-location.dto';
import { User } from './user.entity';
import { currentFarmDate, filterCurrentAvailabilityDates, isSameDayAvailabilityOpen } from '../common/farm-time';
import { LabourGroup } from '../groups/labour-group.entity';
import { labourGroupCapacity } from '../groups/group-capacity';
import { MediaService } from '../media/media.service';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(LabourGroup) private readonly labourGroups: Repository<LabourGroup>,
    private readonly media: MediaService,
  ) {}

  async findProfile(id: string): Promise<User> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User profile not found');
    const now = new Date();
    const today = currentFarmDate(now);
    const availableDates = filterCurrentAvailabilityDates(user.labourAvailableDates, now);
    const labourAvailable = isSameDayAvailabilityOpen(now)
      && availableDates.includes(today)
      && user.labourAvailable;
    if (availableDates.length !== user.labourAvailableDates.length || labourAvailable !== user.labourAvailable) {
      user.labourAvailableDates = availableDates;
      user.labourAvailable = labourAvailable;
      await this.users.save(user);
    }
    return user;
  }

  async updateProfile(id: string, input: UpdateProfileDto): Promise<User> {
    const user = await this.findProfile(id);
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
    if (normalizedInput.tractorInRepair === true) user.tractorOnline = false;
    user.labourAvailableDates = filterCurrentAvailabilityDates(user.labourAvailableDates, now);
    if (normalizedInput.labourAvailableDates || normalizedInput.labourAvailablePeopleByDate) {
      const submittedCapacities = normalizedInput.labourAvailablePeopleByDate;
      if (submittedCapacities && Object.keys(submittedCapacities).some((date) => !user.labourAvailableDates.includes(date))) {
        throw new BadRequestException('Availability headcounts can only be set for available dates.');
      }
      const newDates = user.labourAvailableDates.filter((date) => !previousDates.has(date));
      const group = newDates.length ? await this.labourGroups.findOne({ where: { leaderId: user.id } }) : null;
      user.labourAvailablePeopleByDate = Object.fromEntries(user.labourAvailableDates.map((date) => [
        date,
        submittedCapacities?.[date]
          ?? (previousDates.has(date) ? previousCapacities[date] ?? 1 : labourGroupCapacity(group)),
      ]));
    }
    user.labourAvailable = sameDayOpen
      && user.labourAvailableDates.includes(today)
      && user.labourAvailable;
    return this.users.save(user);
  }

  async updateTractorLocation(id: string, input: UpdateTractorLocationDto): Promise<void> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User profile not found.');
    if (!user.tractorServiceMode || user.tractorInRepair) {
      throw new BadRequestException('Complete your tractor service profile before sharing your location.');
    }
    user.tractorCurrentLatitude = input.latitude;
    user.tractorCurrentLongitude = input.longitude;
    user.tractorLocationUpdatedAt = new Date();
    await this.users.save(user);
  }

  async deleteAccount(id: string): Promise<void> {
    const user = await this.findProfile(id);
    await this.users.remove(user);
  }
}
