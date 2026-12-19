import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CreateSupportReportDto {
  @IsUUID()
  reporterId!: string;

  @IsOptional()
  @IsUUID()
  reportedUserId?: string | null;

  @IsIn(['report', 'block'])
  action!: 'report' | 'block';

  @IsIn(['unsafe', 'no_show', 'wrong_details', 'inappropriate', 'other'])
  reason!: 'unsafe' | 'no_show' | 'wrong_details' | 'inappropriate' | 'other';

  @IsOptional()
  @IsString()
  @MinLength(0)
  @MaxLength(1000)
  details?: string;
}
