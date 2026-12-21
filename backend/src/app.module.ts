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
            host: 'localhost',
            port: 5432,
            username: 'farmhands',
            password: 'farmhands',
            database: 'farmhands',
          }
        : { url: databaseUrl! }),
      entities: [User, RequestEntity, RequestRecipient, Booking, BookingMessage, IdempotencyKey, WorkerReview, FarmerReview, WorkerSearchAlert, SavedWorker, LabourGroup, ExpoPushToken, SupportReport, SupportTicket],
      migrations: [__dirname + '/**/migrations/*{.js,.ts}'],
      migrationsRun: isProduction,
      synchronize: !isProduction,
    }),
    AuthModule,
    RequestsModule,
    UsersModule,
    PlacesModule,
    WorkersModule,
    GroupsModule,
    NotificationsModule,
    SupportModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: RequestObservabilityInterceptor },
  ],
})
export class AppModule {}
