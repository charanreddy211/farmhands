import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { CreateSupportReportDto } from './dto/create-support-report.dto';
import { SupportReport } from './support-report.entity';

@Injectable()
export class SupportService {
  constructor(
    @InjectRepository(SupportReport) private readonly reports: Repository<SupportReport>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async create(input: CreateSupportReportDto) {
    const reporter = await this.users.findOne({ where: { id: input.reporterId } });
    if (!reporter) throw new NotFoundException('Your profile was not found. Please sign in again.');
    if (input.reportedUserId === input.reporterId) throw new BadRequestException('You cannot report your own profile.');
    if (input.reportedUserId) {
      const reported = await this.users.findOne({ where: { id: input.reportedUserId } });
      if (!reported) throw new NotFoundException('That profile is no longer available.');
    }
    const report = this.reports.create({
      reporterId: input.reporterId,
      reportedUserId: input.reportedUserId ?? null,
      action: input.action,
      reason: input.reason,
      details: input.details?.trim() ?? '',
    });
    await this.reports.save(report);
    return { submitted: true };
  }
}
