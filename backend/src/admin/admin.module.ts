import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { Staff, StaffSession } from './staff.entity';
import { StaffAuthController, StaffGuard, StaffLoginLimit } from './staff-auth';

@Module({
  imports: [TypeOrmModule.forFeature([Staff, StaffSession])],
  controllers: [AdminController, StaffAuthController],
  providers: [AdminService, StaffGuard, StaffLoginLimit],
})
export class AdminModule {}
