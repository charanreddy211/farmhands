import { Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsIn, IsInt, IsLatitude, IsLongitude, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class SaveSprayProfileDto {
  // Older clients may still send area. The account location is authoritative.
  @IsOptional() @IsString() @MaxLength(160)
  area?: string;
  @IsInt() @Min(1) @Max(500)
  serviceRadiusKm!: number;
  @IsInt() @Min(1) @Max(100000)
  ratePerAcre!: number;
  @IsString() @IsNotEmpty() @MaxLength(160)
  equipment!: string;
  @IsBoolean()
  available!: boolean;
}

export class SprayLocationDto {
  @IsString() @IsNotEmpty() @MaxLength(300)
  address!: string;
  @IsLatitude()
  latitude!: number;
  @IsLongitude()
  longitude!: number;
}

export class CreateSprayBookingDto {
  @IsUUID()
  operatorId!: string;
  @IsString() @IsNotEmpty() @MaxLength(40)
  slotId!: string;
  @IsOptional() @IsInt() @Min(5) @Max(720)
  durationMinutes?: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(100000)
  areaAcres!: number;
  @IsDefined() @ValidateNested() @Type(() => SprayLocationDto)
  location!: SprayLocationDto;
  @IsString() @IsNotEmpty() @MaxLength(80)
  crop!: string;
  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class RespondSprayBookingDto {
  @IsIn(['accepted', 'declined'])
  status!: 'accepted' | 'declined';
}

