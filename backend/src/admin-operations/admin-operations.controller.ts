import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Public } from '../auth/public.decorator';
import { StaffAccess, StaffGuard, StaffRequest } from '../admin/staff-auth';
import { AdminOperationsService } from './admin-operations.service';
import { REVIEW_STATUSES, ReviewStatus, TICKET_STATUSES, TicketStatus } from './admin-operations.types';
import { STAFF_ROLES, StaffRole } from '../admin/staff.entity';

class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000000) offset?: number;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(20) status?: string;
}

class TicketUpdate {
  @IsIn(TICKET_STATUSES) status!: TicketStatus;
  @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

class ReportUpdate {
  @IsIn(REVIEW_STATUSES) status!: ReviewStatus;
  @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

class StaffUpdate {
  @IsOptional() @IsIn(STAFF_ROLES) role?: StaffRole;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}
class StaffCreate {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(14) @MaxLength(128) password!: string;
  @IsIn(['admin', 'support', 'analyst']) role!: StaffRole;
}

@Public()
@UseGuards(StaffGuard)
@Controller('admin')
export class AdminOperationsController {
  constructor(private readonly operations: AdminOperationsService) {}

  @Get('notifications') @StaffAccess('admin', 'support')
  notifications(@Query() query: PageQuery) { return this.operations.notifications(query); }

  @Get('staff') @StaffAccess('admin')
  staff(@Query() query: PageQuery) { return this.operations.staff(query); }

  @Get('audit') @StaffAccess('admin')
  audit(@Query() query: PageQuery) { return this.operations.audit(query); }

  @Post('staff') @StaffAccess('admin')
  createStaff(@Body() body: StaffCreate, @Req() req: StaffRequest) { return this.operations.createStaff(body, req); }

  @Patch('staff/:id') @StaffAccess('admin')
  updateStaff(@Param('id', ParseUUIDPipe) id: string, @Body() body: StaffUpdate, @Req() req: StaffRequest) {
    return this.operations.updateStaff(id, body, req);
  }

  @Patch('support/:id') @StaffAccess('admin', 'support')
  updateSupport(@Param('id', ParseUUIDPipe) id: string, @Body() body: TicketUpdate, @Req() req: StaffRequest) {
    return this.operations.updateSupport(id, body.status, body.reason, req);
  }

  @Patch('reports/:id') @StaffAccess('admin', 'support')
  updateReport(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReportUpdate, @Req() req: StaffRequest) {
    return this.operations.updateReport(id, body.status, body.reason, req);
  }
}
