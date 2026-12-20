import { Body, Controller, Get, Param, Post, ParseUUIDPipe } from '@nestjs/common';
import { CreateSupportReportDto } from './dto/create-support-report.dto';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { SupportService } from './support.service';

@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Post('reports')
  createReport(@Body() input: CreateSupportReportDto) {
    return this.supportService.create(input);
  }

  @Post('tickets')
  createTicket(@Body() input: CreateSupportTicketDto) {
    return this.supportService.createTicket(input);
  }

  @Get('tickets/:userId')
  listTickets(@Param('userId', new ParseUUIDPipe()) userId: string) {
    return this.supportService.listTickets(userId);
  }
}
