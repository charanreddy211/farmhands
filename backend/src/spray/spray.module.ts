import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity';
import { NotificationOutbox } from '../notifications/notification-outbox.entity';
import { SprayBooking, SprayOperatorProfile } from './spray.entity';
import { SprayController } from './spray.controller';
import { SprayService } from './spray.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, NotificationOutbox, SprayBooking, SprayOperatorProfile])],
  controllers: [SprayController],
  providers: [SprayService],
})
export class SprayModule {}

