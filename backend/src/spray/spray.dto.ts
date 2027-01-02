import { Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsIn, IsInt, IsLatitude, IsLongitude, IsNotEmpty, IsNotEmptyObject, IsNumber, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

import { SPRAY_SERVICE_TYPES, type SprayServiceType } from './spray-pricing';

export class SprayServiceRatesDto {
  @ValidateIf((_object, value) => value !== undefined) @IsInt() @Min(1) @Max(100000)
  drone?: number;
  @ValidateIf((_object, value) => value !== undefined) @IsInt() @Min(1) @Max(100000)
  petrolPump?: number;
}

export class SaveSprayProfileDto {
  // Older clients may still send area. The account location is authoritative.
  @IsOptional() @IsString() @MaxLength(160)
  area?: string;
  @ValidateIf((_object, value) => value !== undefined) @IsInt() @Min(1) @Max(500)
  serviceRadiusKm?: number;
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt() @Min(1) @Max(100000)
  ratePerAcre?: number;
  @ValidateIf((_object, value) => value !== undefined)
  @IsString() @IsNotEmpty() @MaxLength(160)
  equipment?: string;
  @ValidateIf((_object, value) => value !== undefined) @IsObject() @IsNotEmptyObject()
  @ValidateNested() @Type(() => SprayServiceRatesDto)
  serviceRates?: SprayServiceRatesDto;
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
  @ValidateIf((_object, value) => value !== undefined) @IsIn(SPRAY_SERVICE_TYPES)
  serviceType?: SprayServiceType;
  @ValidateIf((_object, value) => value !== undefined) @IsInt() @Min(1) @Max(100000)
  expectedRatePerAcre?: number;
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

