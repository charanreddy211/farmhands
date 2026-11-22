import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateFarmerReviewDto {
  @IsUUID()
  requestId!: string;

  @IsUUID()
  workerId!: string;

  @IsUUID()
  farmerId!: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}
