import { Body, Controller, Get, Param, Post, ParseUUIDPipe, Req } from '@nestjs/common';
import { CreateSupportReportDto } from './dto/create-support-report.dto';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { SupportService } from './support.service';
import { AuthenticatedRequest } from '../auth/auth.guard';

@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Post('reports')
  createReport(@Body() input: CreateSupportReportDto, @Req() request: AuthenticatedRequest) {
    return this.supportService.create({ ...input, reporterId: request.user.id });
  }

  @Post('tickets')
  createTicket(@Body() input: CreateSupportTicketDto, @Req() request: AuthenticatedRequest) {
    return this.supportService.createTicket({ ...input, requesterId: request.user.id });
  }

  @Get('tickets/:userId')
  listTickets(@Param('userId', new ParseUUIDPipe()) _userId: string, @Req() request: AuthenticatedRequest) {
    return this.supportService.listTickets(request.user.id);
  }
}
