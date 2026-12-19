import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { FarmerPaymentStatus, FarmerReviewTag } from '../farmer-review.entity';

const farmerReviewTags: FarmerReviewTag[] = ['clear_instructions', 'good_farm', 'late_payment'];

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

  @IsOptional()
  @IsIn(['paid', 'not_paid'])
  paymentStatus?: FarmerPaymentStatus;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(farmerReviewTags, { each: true })
  tags?: FarmerReviewTag[];
}
