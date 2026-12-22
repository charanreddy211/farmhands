import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Public } from './auth/public.decorator';
import { AsyncJobsService } from './jobs/async-jobs.service';
import { MetricsService } from './observability/metrics.service';

@Controller()
@Public()
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly asyncJobs: AsyncJobsService,
    private readonly metrics: MetricsService,
  ) {}

  @Get('health/live')
  live() {
    return {
      status: 'ok',
      service: 'farmhands-api',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health/ready')
  async ready() {
    const startedAt = Date.now();
    try {
      await this.dataSource.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('Database is not ready.');
    }
    const asyncJobs = await this.asyncJobs.summary();
    return {
      status: 'ok',
      database: 'ok',
      service: 'farmhands-api',
      uptimeSeconds: Math.round(process.uptime()),
      responseTimeMs: Date.now() - startedAt,
      asyncJobs,
      metrics: this.metrics.snapshot(),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health/metrics')
  metricsSnapshot() {
    return {
      status: 'ok',
      service: 'farmhands-api',
      metrics: this.metrics.snapshot(),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health')
  health() {
    return this.ready();
  }
}
