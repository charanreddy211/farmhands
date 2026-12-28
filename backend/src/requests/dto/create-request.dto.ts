import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsLatitude, IsLongitude, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class RequestFarmLocationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  address!: string;

  @IsLatitude()
  latitude!: number;

  @IsLongitude()
  longitude!: number;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(/^https?:\/\//i)
  mapLink?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  areaName?: string;
}

export class CreateRequestDto {
  @IsOptional()
  @IsIn(['labour', 'tractor'])
  serviceType?: 'labour' | 'tractor';

  @IsOptional()
  @IsIn(['tractor_driver', 'driver_only'])
  tractorServiceMode?: 'tractor_driver' | 'driver_only';

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  workType!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  crop!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  farmLocationId?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => RequestFarmLocationDto)
  farmLocation?: RequestFarmLocationDto;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  area!: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;

  @IsOptional()
  @IsDateString()
  startAt?: string;

  @IsOptional()
  @IsNumber()
  @Min(1 / 60)
  @Max(24)
  durationHours?: number;

  @IsInt()
  @Min(1)
  @Max(100)
  peopleNeeded!: number;

  @IsInt()
  @Min(1)
  @Max(100000)
  @IsPositive()
  payPerDay!: number;

  @IsUUID()
  farmerId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  workerIds!: string[];

  @IsOptional()
  @IsString()
  @Matches(/^(https?:\/\/|\/(?:api\/)?media\/|\/uploads\/)/)
  @MaxLength(2048)
  imageUrl?: string | null;
}
