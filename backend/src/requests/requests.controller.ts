import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { getImageExtension } from '../image-upload';
import { CreateRequestDto } from './dto/create-request.dto';
import { BookingBucket, BookingPartyRole, RequestsService, RequestStatus, workerRequestBuckets, WorkerRequestBucket } from './requests.service';
import { RespondToRequestDto } from './dto/respond-to-request.dto';
import { CancelBookingDto } from './dto/cancel-booking.dto';
import { RepeatRequestDto, RequestPartyDto } from './dto/request-party.dto';
import { SendBookingMessageDto } from './dto/send-booking-message.dto';
import { UpdateTractorBookingProgressDto } from './dto/update-tractor-booking-progress.dto';
import { AuthenticatedRequest } from '../auth/auth.guard';
import { getIdempotencyKey, IdempotencyService } from './idempotency.service';

function isWorkerRequestBucket(value: string): value is WorkerRequestBucket {
  return workerRequestBuckets.some((bucket) => bucket === value);
}

function isBookingBucket(value: string): value is BookingBucket {
  return value === 'upcoming' || value === 'pending' || value === 'past';
}

function isBookingPartyRole(value: string): value is BookingPartyRole {
  return value === 'farmer' || value === 'labour';
}

@Controller('requests')
export class RequestsController {
  constructor(
    private readonly requestsService: RequestsService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  findAll(@Query('status') status: RequestStatus | undefined, @Req() request: AuthenticatedRequest) {
    return this.requestsService.findAll(status, request.user.id);
  }

  @Get('options')
  getOptions(@Req() request: AuthenticatedRequest) {
    return this.requestsService.getOptions(request.user.id);
  }

  @Get('bookings/:userId')
  listBookings(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Query('role') role?: string,
    @Query('bucket') bucket?: string,
    @Req() request?: AuthenticatedRequest,
  ) {
    if (!role || !isBookingPartyRole(role)) throw new BadRequestException('Choose farmer or labour as the booking role.');
    const selectedBucket = bucket ?? 'upcoming';
    if (!isBookingBucket(selectedBucket)) throw new BadRequestException('Choose upcoming, pending, or past bookings.');
    return this.requestsService.listBookings(request!.user.id, role, selectedBucket);
  }

  @Get('bookings/:requestId/:workerId')
  bookingDetails(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Query('userId', new ParseUUIDPipe()) _userId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.requestsService.getBookingDetails(requestId, workerId, request.user.id);
  }

  @Get('bookings/:requestId/:workerId/messages')
  bookingMessages(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Query('userId', new ParseUUIDPipe()) _userId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.requestsService.listBookingMessages(requestId, workerId, request.user.id);
  }

  @Post('bookings/:requestId/:workerId/messages')
  sendBookingMessage(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Body() input: SendBookingMessageDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'booking.message',
      key: getIdempotencyKey(request),
      payload: { requestId, workerId, message: input.message },
      action: () => this.requestsService.sendBookingMessage(requestId, workerId, request.user.id, input.message),
    });
  }

  @Post('bookings/:requestId/:workerId/cancel')
  cancelBooking(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Body() input: CancelBookingDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'booking.cancel',
      key: getIdempotencyKey(request),
      payload: { requestId, workerId, reason: input.reason },
      action: () => this.requestsService.cancelBooking(requestId, workerId, request.user.id, input.reason),
    });
  }

  @Post('bookings/:requestId/:workerId/progress')
  updateTractorBookingProgress(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Param('workerId', new ParseUUIDPipe()) workerId: string,
    @Body() input: UpdateTractorBookingProgressDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'booking.progress',
      key: getIdempotencyKey(request),
      payload: { requestId, workerId, progress: input.progress },
      action: () => this.requestsService.updateTractorBookingProgress(
        requestId,
        workerId,
        request.user.id,
        input.progress,
      ),
    });
  }

  @Get('worker/:workerId')
  findForWorker(
    @Param('workerId', new ParseUUIDPipe()) _workerId: string,
    @Query('bucket') bucket?: string,
    @Req() request?: AuthenticatedRequest,
  ) {
    const selectedBucket = bucket ?? 'new';
    if (!isWorkerRequestBucket(selectedBucket)) {
      throw new BadRequestException('Choose new, accepted, or past requests.');
    }
    return this.requestsService.findForWorker(request!.user.id, selectedBucket);
  }

  @Post()
  create(@Body() input: CreateRequestDto, @Req() request: AuthenticatedRequest) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'request.create',
      key: getIdempotencyKey(request),
      payload: input,
      action: () => this.requestsService.create({ ...input, farmerId: request.user.id }),
    });
  }

  @Post(':requestId/cancel')
  cancelRequest(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: RequestPartyDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'request.cancel',
      key: getIdempotencyKey(request),
      payload: { requestId, reason: input.reason ?? null },
      action: () => this.requestsService.cancelRequest(requestId, request.user.id, input.reason),
    });
  }

  @Post(':requestId/repeat')
  repeatRequest(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: RepeatRequestDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'request.repeat',
      key: getIdempotencyKey(request),
      payload: { requestId, workerId: input.workerId },
      action: () => this.requestsService.repeatRequest(requestId, request.user.id, input.workerId),
    });
  }

  @Post(':requestId/respond')
  respond(
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() input: RespondToRequestDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'request.respond',
      key: getIdempotencyKey(request),
      payload: { requestId, status: input.status, declineReason: input.declineReason ?? null },
      action: () => this.requestsService.respond(requestId, request.user.id, input.status, input.declineReason),
    });
  }

  @Post('image')
  @UseInterceptors(FileInterceptor('file', {
    dest: join(__dirname, '..', '..', 'uploads', 'request-images'),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_request, file, callback) => {
      if (!getImageExtension(file.mimetype)) {
        callback(new BadRequestException('Upload a JPEG, PNG, WebP, or HEIC image.'), false);
        return;
      }
      callback(null, true);
    },
  }))
  async uploadRequestImage(@UploadedFile() file: { path: string; mimetype: string } | undefined) {
    if (!file) throw new BadRequestException('Choose an image to upload.');
    const extension = getImageExtension(file.mimetype);
    if (!extension) throw new BadRequestException('Upload a JPEG, PNG, WebP, or HEIC image.');
    const fileName = `${randomUUID()}${extension}`;
    await rename(file.path, join(__dirname, '..', '..', 'uploads', 'request-images', fileName));
    return { url: `/uploads/request-images/${fileName}` };
  }
}
