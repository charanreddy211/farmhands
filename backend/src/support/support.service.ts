import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { CreateSupportReportDto } from './dto/create-support-report.dto';
import { SupportReport } from './support-report.entity';
import { SupportTicket } from './support-ticket.entity';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';

@Injectable()
export class SupportService {
  constructor(
    @InjectRepository(SupportReport) private readonly reports: Repository<SupportReport>,
    @InjectRepository(SupportTicket) private readonly tickets: Repository<SupportTicket>,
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

  async createTicket(input: CreateSupportTicketDto) {
    const requester = await this.users.findOne({ where: { id: input.requesterId } });
    if (!requester) throw new NotFoundException('Your profile was not found. Please sign in again.');
    const ticket = this.tickets.create({
      requesterId: input.requesterId,
      subject: input.subject.trim(),
      message: input.message.trim(),
      status: 'open',
    });
    const saved = await this.tickets.save(ticket);
    return { id: saved.id, status: saved.status, createdAt: saved.createdAt };
  }

  async listTickets(requesterId: string) {
    const requester = await this.users.findOne({ where: { id: requesterId } });
    if (!requester) throw new NotFoundException('Your profile was not found. Please sign in again.');
    return this.tickets.find({
      where: { requesterId },
      order: { createdAt: 'DESC' },
      take: 20,
    });
  }
}
