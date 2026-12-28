import { IsISO8601, IsInt, IsString, Length, Max, Min } from 'class-validator';

export class CreateTractorManualBlockDto {
  @IsISO8601({ strict: true })
  startAt!: string;

  @IsInt() @Min(1) @Max(24)
  durationHours!: number;

  @IsString() @Length(1, 80)
  farmerName!: string;
}
