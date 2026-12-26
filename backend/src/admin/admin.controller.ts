import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Public } from '../auth/public.decorator';
import { AdminService } from './admin.service';
import { StaffAccess, StaffGuard } from './staff-auth';

class PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10000000) offset?: number;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}
class UserQuery extends PageQuery {
  @IsOptional() @IsIn(['farmer', 'labour']) role?: string;
}
class BookingQuery extends PageQuery {
  @IsOptional() @IsIn(['confirmed', 'cancelled', 'completed']) status?: string;
}
class SupportQuery extends PageQuery {
  @IsOptional() @IsIn(['open', 'in_progress', 'resolved']) status?: string;
}
class ReportQuery extends PageQuery {
  @IsOptional() @IsIn(['report', 'block']) action?: string;
}
class DaysQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) days?: number;
}

// The global mobile guard is bypassed here; every route requires the separate staff guard.
@Public()
@UseGuards(StaffGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('metrics') @StaffAccess('admin', 'support', 'verifier', 'analyst')
  metrics(@Query() query: DaysQuery) { return this.admin.metrics(query.days ?? 30); }

  @Get('overview') @StaffAccess('admin', 'support', 'verifier', 'analyst')
  overview(@Query() query: DaysQuery) { return this.admin.overview(query.days ?? 30); }

  @Get('users') @StaffAccess('admin', 'support', 'verifier')
  users(@Query() query: UserQuery) { return this.admin.users(query); }

  @Get('users/:id') @StaffAccess('admin', 'support', 'verifier')
  user(@Param('id', ParseUUIDPipe) id: string) { return this.admin.user(id); }

  @Get('bookings') @StaffAccess('admin', 'support', 'analyst')
  bookings(@Query() query: BookingQuery) { return this.admin.bookings(query); }

  @Get('bookings/:requestId/:workerId') @StaffAccess('admin', 'support', 'analyst')
  booking(@Param('requestId', ParseUUIDPipe) requestId: string, @Param('workerId', ParseUUIDPipe) workerId: string) {
    return this.admin.booking(requestId, workerId);
  }

  @Get('support') @StaffAccess('admin', 'support')
  support(@Query() query: SupportQuery) { return this.admin.support(query); }

  @Get('reports') @StaffAccess('admin', 'support')
  reports(@Query() query: ReportQuery) { return this.admin.reports(query); }
}
