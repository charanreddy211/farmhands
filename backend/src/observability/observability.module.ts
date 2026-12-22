import { Global, Module } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { RateLimitService } from './rate-limit.service';

@Global()
@Module({
  providers: [MetricsService, RateLimitService],
  exports: [MetricsService, RateLimitService],
})
export class ObservabilityModule {}
