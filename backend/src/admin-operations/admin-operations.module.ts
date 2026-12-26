import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Staff, StaffSession } from '../admin/staff.entity';
import { StaffGuard } from '../admin/staff-auth';
import { AdminOperationsController } from './admin-operations.controller';
import { AdminOperationsService } from './admin-operations.service';

@Module({
  imports: [TypeOrmModule.forFeature([Staff, StaffSession])],
  controllers: [AdminOperationsController],
  providers: [AdminOperationsService, StaffGuard],
})
export class AdminOperationsModule {}
