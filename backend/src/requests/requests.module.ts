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
import { NotificationsModule } from '../notifications/notifications.module';
import { BookingMessage } from './booking-message.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([RequestEntity, RequestRecipient, Booking, BookingMessage, User, FarmerReview, LabourGroup]),
    PlacesModule,
    NotificationsModule,
  ],
  controllers: [RequestsController],
  providers: [RequestsService],
})
export class RequestsModule {}
