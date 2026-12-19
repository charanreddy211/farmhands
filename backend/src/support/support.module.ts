import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity';
import { SupportController } from './support.controller';
import { SupportReport } from './support-report.entity';
import { SupportService } from './support.service';

@Module({
  imports: [TypeOrmModule.forFeature([SupportReport, User])],
  controllers: [SupportController],
  providers: [SupportService],
})
export class SupportModule {}
