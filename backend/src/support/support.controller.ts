import { Body, Controller, Post } from '@nestjs/common';
import { CreateSupportReportDto } from './dto/create-support-report.dto';
import { SupportService } from './support.service';

@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Post('reports')
  createReport(@Body() input: CreateSupportReportDto) {
    return this.supportService.create(input);
  }
}
