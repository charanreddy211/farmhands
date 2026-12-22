import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { LabourGroup } from '../groups/labour-group.entity';
import { IdempotencyModule } from '../requests/idempotency.module';
import { MediaModule } from '../media/media.module';

@Module({
  imports: [TypeOrmModule.forFeature([User, LabourGroup]), IdempotencyModule, MediaModule],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
