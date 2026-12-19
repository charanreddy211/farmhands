import { IsEnum, IsUUID } from 'class-validator';

export enum BookingCancellationReasonDto {
  PLANS_CHANGED = 'plans_changed',
  FOUND_ANOTHER_WORKER = 'found_another_worker',
  DATES_CHANGED = 'dates_changed',
  FIELD_NOT_READY = 'field_not_ready',
  TRACTOR_BROKE_DOWN = 'tractor_broke_down',
  EMERGENCY = 'emergency',
  BOOKED_BY_MISTAKE = 'booked_by_mistake',
  OTHER = 'other',
}

export class CancelBookingDto {
  @IsUUID()
  userId!: string;

  @IsEnum(BookingCancellationReasonDto)
  reason!: BookingCancellationReasonDto;
}
