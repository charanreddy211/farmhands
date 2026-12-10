import { IsEnum, IsUUID } from 'class-validator';

export enum TractorBookingProgressDto {
  ACCEPTED = 'accepted',
  ON_THE_WAY = 'on_the_way',
  ARRIVED = 'arrived',
  WORKING = 'working',
  DONE = 'done',
}

export class UpdateTractorBookingProgressDto {
  @IsUUID()
  userId!: string;

  @IsEnum(TractorBookingProgressDto)
  progress!: TractorBookingProgressDto;
}
