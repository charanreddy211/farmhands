import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateTractorLocationDto } from './dto/update-tractor-location.dto';
import { User } from './user.entity';
import { currentFarmDate, filterCurrentAvailabilityDates, isSameDayAvailabilityOpen } from '../common/farm-time';
import { LabourGroup } from '../groups/labour-group.entity';
import { labourGroupCapacity } from '../groups/group-capacity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(LabourGroup) private readonly labourGroups: Repository<LabourGroup>,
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
    const tractorStartTime = input.tractorOnlineStartTime ?? user.tractorOnlineStartTime;
    const tractorEndTime = input.tractorOnlineEndTime ?? user.tractorOnlineEndTime;
    if (tractorStartTime >= tractorEndTime) {
      throw new BadRequestException('Tractor online hours must end after they start on the same day.');
    }
    const tractorServiceMode = input.tractorServiceMode === undefined
      ? user.tractorServiceMode
      : input.tractorServiceMode;
    const tractorInRepair = input.tractorInRepair ?? user.tractorInRepair;
    const tractorOnline = input.tractorOnline ?? user.tractorOnline;
    if (tractorOnline && !tractorServiceMode) {
      throw new BadRequestException('Choose a tractor service mode before going online.');
    }
    if (input.tractorServiceMode !== undefined
      && input.tractorServiceMode !== user.tractorServiceMode
      && tractorOnline) {
      throw new BadRequestException('Turn off online status before changing tractor service mode.');
    }
    if (!tractorServiceMode && (tractorOnline || tractorInRepair)) {
      throw new BadRequestException('Turn off online and repair status before removing tractor service mode.');
    }
    if (input.tractorOnline === true && tractorInRepair) {
      throw new BadRequestException('A tractor marked for repair cannot go online.');
    }
    const now = new Date();
    const today = currentFarmDate(now);
    const sameDayOpen = isSameDayAvailabilityOpen(now);
    const previousDates = new Set(user.labourAvailableDates);
    const previousCapacities = user.labourAvailablePeopleByDate ?? {};
    if (!sameDayOpen) {
      const addsToday = input.labourAvailableDates?.some((date) => date.slice(0, 10) === today)
        && !user.labourAvailableDates.some((date) => date.slice(0, 10) === today);
      if (input.labourAvailable === true || addsToday) {
        throw new BadRequestException('Same-day availability can only be set before 7:00 a.m. India time.');
      }
    }
    Object.assign(user, input);
    if (input.tractorInRepair === true) user.tractorOnline = false;
    user.labourAvailableDates = filterCurrentAvailabilityDates(user.labourAvailableDates, now);
    if (input.labourAvailableDates || input.labourAvailablePeopleByDate) {
      const submittedCapacities = input.labourAvailablePeopleByDate;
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
