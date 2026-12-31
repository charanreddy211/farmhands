import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { AuthenticatedRequest } from '../auth/auth.guard';
import { getIdempotencyKey } from '../requests/idempotency.service';
import { CreateSprayBookingDto, RespondSprayBookingDto, SaveSprayProfileDto } from './spray.dto';
import { SprayService } from './spray.service';

class SprayOperatorQuery {
  @IsOptional() @Type(() => Number) @IsLatitude()
  latitude?: number;
  @IsOptional() @Type(() => Number) @IsLongitude()
  longitude?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(500)
  radiusKm?: number;
  @IsOptional() @IsString()
  date?: string;
}

@Controller('spray')
export class SprayController {
  constructor(private readonly spray: SprayService) {}

  @Get('operators')
  operators(@Query() query: SprayOperatorQuery) {
    return this.spray.listOperators(query);
  }

  @Get('operators/:id/slots')
  slots(@Param('id', new ParseUUIDPipe()) id: string, @Query('date') date: string, @Query('durationMinutes') duration?: string) {
    return duration === undefined ? this.spray.getSlots(id, date) : this.spray.getSlots(id, date, Number(duration));
  }

  @Get('operators/:id')
  operator(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.spray.getOperator(id);
  }

  @Get('operator-profile')
  profile(@Req() request: AuthenticatedRequest) {
    return this.spray.getProfile(request.user.id);
  }

  @Put('operator-profile')
  saveProfile(@Body() input: SaveSprayProfileDto, @Req() request: AuthenticatedRequest) {
    return this.spray.saveProfile(request.user.id, input);
  }

  @Get('operator-home')
  home(@Req() request: AuthenticatedRequest) {
    return this.spray.home(request.user.id);
  }

  @Get('bookings')
  farmerBookings(@Req() request: AuthenticatedRequest) {
    return this.spray.farmerBookings(request.user.id);
  }

  @Post('bookings')
  book(@Body() input: CreateSprayBookingDto, @Req() request: AuthenticatedRequest) {
    return this.spray.book(request.user.id, getIdempotencyKey(request), input);
  }

  @Post('bookings/:id/cancel')
  cancel(@Param('id', new ParseUUIDPipe()) id: string, @Req() request: AuthenticatedRequest) {
    return this.spray.cancel(id, request.user.id);
  }

  @Post('bookings/:id/respond')
  respond(@Param('id', new ParseUUIDPipe()) id: string, @Body() input: RespondSprayBookingDto, @Req() request: AuthenticatedRequest) {
    return this.spray.respond(id, request.user.id, input.status);
  }
}

