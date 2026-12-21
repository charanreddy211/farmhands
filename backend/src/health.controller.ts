import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Public } from './auth/public.decorator';

@Controller()
@Public()
export class HealthController {
  constructor(private readonly dataSource: DataSource) {}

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
    return {
      status: 'ok',
      database: 'ok',
      service: 'farmhands-api',
      uptimeSeconds: Math.round(process.uptime()),
      responseTimeMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health')
  health() {
    return this.ready();
  }
}
