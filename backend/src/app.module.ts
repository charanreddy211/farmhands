import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { RequestsModule } from './requests/requests.module';
import { RequestEntity } from './requests/request.entity';
import { RequestRecipient } from './requests/request-recipient.entity';
import { Booking } from './requests/booking.entity';
import { User } from './users/user.entity';
import { UsersModule } from './users/users.module';
import { PlacesModule } from './places/places.module';
import { WorkersModule } from './workers/workers.module';
import { WorkerReview } from './workers/worker-review.entity';
import { FarmerReview } from './workers/farmer-review.entity';
import { WorkerSearchAlert } from './workers/worker-search-alert.entity';
import { SavedWorker } from './workers/saved-worker.entity';
import { LabourGroup } from './groups/labour-group.entity';
import { GroupsModule } from './groups/groups.module';
import { ExpoPushToken } from './notifications/expo-push-token.entity';
import { NotificationOutbox } from './notifications/notification-outbox.entity';
import { NotificationsModule } from './notifications/notifications.module';
import { BookingMessage } from './requests/booking-message.entity';
import { IdempotencyKey } from './requests/idempotency-key.entity';
import { SupportModule } from './support/support.module';
import { SupportReport } from './support/support-report.entity';
import { SupportTicket } from './support/support-ticket.entity';
import { USE_LOCAL_SERVICES } from './environment';
import { HealthController } from './health.controller';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ApiExceptionFilter } from './observability/api-exception.filter';
import { RequestObservabilityInterceptor } from './observability/request-observability.interceptor';
import { AsyncJobsModule } from './jobs/async-jobs.module';
import { AsyncJob } from './jobs/async-job.entity';
import { ObservabilityModule } from './observability/observability.module';
import { MediaModule } from './media/media.module';
import { RateLimitInterceptor } from './observability/rate-limit.interceptor';
import { AdminModule } from './admin/admin.module';
import { AdminOperationsModule } from './admin-operations/admin-operations.module';
import { AdminOperationAudit, AdminReportReview } from './admin-operations/admin-operations.entity';
import { Staff, StaffSession } from './admin/staff.entity';
import { SprayModule } from './spray/spray.module';
import { SprayBooking, SprayOperatorProfile } from './spray/spray.entity';

const isProduction = process.env.NODE_ENV === 'production';
const databaseUrl = USE_LOCAL_SERVICES ? undefined : process.env.DATABASE_URL;

if (isProduction && USE_LOCAL_SERVICES) {
  throw new Error('USE_LOCAL_SERVICES must be false in production.');
}

if (!USE_LOCAL_SERVICES && !databaseUrl) {
  throw new Error('DATABASE_URL must be set when USE_LOCAL_SERVICES is false.');
}

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      ...(USE_LOCAL_SERVICES
        ? {
            host: process.env.DB_HOST ?? '127.0.0.1',
            port: Number(process.env.DB_PORT ?? 5432),
            username: process.env.DB_USERNAME ?? 'farmhands',
            password: process.env.DB_PASSWORD ?? 'farmhands',
            database: process.env.DB_DATABASE ?? 'farmhands',
          }
        : { url: databaseUrl! }),
      entities: [User, RequestEntity, RequestRecipient, Booking, BookingMessage, IdempotencyKey, WorkerReview, FarmerReview, WorkerSearchAlert, SavedWorker, LabourGroup, ExpoPushToken, NotificationOutbox, AsyncJob, SupportReport, SupportTicket, Staff, StaffSession, AdminOperationAudit, AdminReportReview, SprayBooking, SprayOperatorProfile],
      migrations: [__dirname + '/**/migrations/*{.js,.ts}'],
      // Local development may synchronize the disposable Docker database.
      // Staging and production must use reviewed migrations only.
      migrationsRun: !USE_LOCAL_SERVICES,
      synchronize: USE_LOCAL_SERVICES && !isProduction,
    }),
    AuthModule,
    RequestsModule,
    UsersModule,
    PlacesModule,
    WorkersModule,
    GroupsModule,
    NotificationsModule,
    SupportModule,
    AsyncJobsModule,
    ObservabilityModule,
    MediaModule,
    AdminModule,
    AdminOperationsModule,
    SprayModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: RequestObservabilityInterceptor },
    { provide: APP_INTERCEPTOR, useClass: RateLimitInterceptor },
  ],
})
export class AppModule {}
