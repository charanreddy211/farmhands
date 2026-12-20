import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity';
import { SupportController } from './support.controller';
import { SupportReport } from './support-report.entity';
import { SupportService } from './support.service';
import { SupportTicket } from './support-ticket.entity';

@Module({
  imports: [TypeOrmModule.forFeature([SupportReport, SupportTicket, User])],
  controllers: [SupportController],
  providers: [SupportService],
})
export class SupportModule {}
