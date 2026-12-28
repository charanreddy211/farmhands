import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { CreateWorkerSearchAlertDto } from './dto/create-worker-search-alert.dto';
import { CreateWorkerReviewDto } from './dto/create-worker-review.dto';
import { CreateFarmerReviewDto } from './dto/create-farmer-review.dto';
import { SaveWorkerDto } from './dto/save-worker.dto';
import { WorkersService } from './workers.service';
import { AuthenticatedRequest } from '../auth/auth.guard';
import { getIdempotencyKey, IdempotencyService } from '../requests/idempotency.service';

@Controller('workers')
export class WorkersController {
  constructor(
    private readonly workersService: WorkersService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('tractor-availability/:driverId')
  tractorAvailability(
    @Param('driverId', new ParseUUIDPipe()) driverId: string,
    @Query('date') date: string | undefined,
    @Query('durationHours') durationHours: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.workersService.tractorAvailability(request.user.id, driverId, date, durationHours);
  }

  @Post('alerts')
  saveAlert(@Body() input: CreateWorkerSearchAlertDto, @Req() request: AuthenticatedRequest) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'worker-search-alert.create',
      key: getIdempotencyKey(request),
      payload: input,
      action: () => this.workersService.saveAlert({ ...input, farmerId: request.user.id }),
    });
  }

  @Get(':farmerId/alerts')
  listAlerts(@Param('farmerId', new ParseUUIDPipe()) _farmerId: string, @Req() request: AuthenticatedRequest) {
    return this.workersService.listAlerts(request.user.id);
  }

  @Post('reviews')
  submitReview(@Body() input: CreateWorkerReviewDto, @Req() request: AuthenticatedRequest) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'worker-review.create',
      key: getIdempotencyKey(request),
      payload: input,
      action: () => this.workersService.submitReview({ ...input, farmerId: request.user.id }),
    });
  }

  @Get('reviews/:requestId/:workerId')
  getBookingReview(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Query('farmerId', new ParseUUIDPipe()) _farmerId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.workersService.getBookingReview(requestId, workerId, request.user.id);
  }

  @Get('reviews-received/:userId')
  getReceivedReviews(
    @Param('userId', new ParseUUIDPipe()) _userId: string,
    @Query('role') role?: 'farmer' | 'labour',
    @Req() request?: AuthenticatedRequest,
  ) {
    if (role !== 'farmer' && role !== 'labour') throw new BadRequestException('Choose a valid profile role.');
    return this.workersService.getReceivedReviews(request!.user.id, role);
  }

  @Post('farmer-reviews')
  submitFarmerReview(@Body() input: CreateFarmerReviewDto, @Req() request: AuthenticatedRequest) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'farmer-review.create',
      key: getIdempotencyKey(request),
      payload: input,
      action: () => this.workersService.submitFarmerReview({ ...input, workerId: request.user.id }),
    });
  }

  @Get('farmer-reviews/booking/:requestId/:workerId')
  getBookingFarmerReview(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Query('workerId', new ParseUUIDPipe()) _actorId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.workersService.getBookingFarmerReview(requestId, workerId, request.user.id);
  }

  @Get('farmer-reviews/:farmerId/summary')
  getFarmerRatingSummary(@Param('farmerId', new ParseUUIDPipe()) farmerId: string) {
    return this.workersService.getFarmerRatingSummary(farmerId);
  }

  @Get(':farmerId/saved')
  listSavedWorkers(
    @Param('farmerId', new ParseUUIDPipe()) _farmerId: string,
    @Query('freeToday') freeToday?: string,
    @Req() request?: AuthenticatedRequest,
  ) {
    if (freeToday !== undefined && freeToday !== 'true' && freeToday !== 'false') {
      throw new BadRequestException('freeToday must be true or false.');
    }
    return this.workersService.listSavedWorkers(request!.user.id, freeToday === 'true');
  }

  @Put(':farmerId/saved/:workerId')
  saveWorker(
    @Param('farmerId', new ParseUUIDPipe()) _farmerId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Body() input: SaveWorkerDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'saved-worker.save',
      key: getIdempotencyKey(request),
      payload: { workerId, input },
      action: () => this.workersService.saveWorker(request.user.id, workerId, input),
    });
  }

  @Patch(':farmerId/saved/:workerId/alerts')
  updateSavedWorkerAlert(
    @Param('farmerId', new ParseUUIDPipe()) _farmerId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Body() input: SaveWorkerDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'saved-worker.alert',
      key: getIdempotencyKey(request),
      payload: { workerId, input },
      action: () => this.workersService.updateSavedWorkerAlert(request.user.id, workerId, input),
    });
  }

  @Delete(':farmerId/saved/:workerId')
  removeSavedWorker(
    @Param('farmerId', new ParseUUIDPipe()) _farmerId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'saved-worker.remove',
      key: getIdempotencyKey(request),
      payload: { workerId },
      action: () => this.workersService.removeSavedWorker(request.user.id, workerId),
    });
  }

  @Get()
  findAll(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('latitude') latitude?: string,
    @Query('longitude') longitude?: string,
    @Query('maxDistanceKm') maxDistanceKm?: string,
    @Query('minRating') minRating?: string,
    @Query('skill') skill?: string,
    @Query('query') query?: string,
    @Query('farmerId') _farmerId?: string,
    @Query('workedWithMe') workedWithMe?: string,
    @Query('serviceType') serviceType?: 'labour' | 'tractor',
    @Query('tractorMode') tractorMode?: 'with_tractor' | 'driver_only' | 'all',
    @Query('durationHours') durationHours?: string,
    @Query('startAt') startAt?: string,
    @Query('date') date?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Req() request?: AuthenticatedRequest,
  ) {
    return this.workersService.findAll({
      from,
      to,
      latitude,
      longitude,
      maxDistanceKm,
      minRating,
      skill,
      query,
      farmerId: request?.user.id,
      workedWithMe: workedWithMe === 'true',
      serviceType,
      tractorMode,
      durationHours,
      startAt,
      date,
      page,
      pageSize,
    });
  }
}
