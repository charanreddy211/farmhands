import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RequestsController } from './requests.controller';
import { RequestEntity } from './request.entity';
import { RequestRecipient } from './request-recipient.entity';
import { Booking } from './booking.entity';
import { RequestsService } from './requests.service';
import { User } from '../users/user.entity';
import { FarmerReview } from '../workers/farmer-review.entity';
import { LabourGroup } from '../groups/labour-group.entity';
import { PlacesModule } from '../places/places.module';

@Module({
  imports: [TypeOrmModule.forFeature([RequestEntity, RequestRecipient, Booking, User, FarmerReview, LabourGroup]), PlacesModule],
  controllers: [RequestsController],
  providers: [RequestsService],
})
export class RequestsModule {}
