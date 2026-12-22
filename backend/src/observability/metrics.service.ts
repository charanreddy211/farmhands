import { Injectable } from '@nestjs/common';

export type RequestMetricSnapshot = {
  requestCount: number;
  errorCount: number;
  averageDurationMs: number;
  statusCounts: Record<string, number>;
  lastErrorAt: string | null;
  updatedAt: string;
};

@Injectable()
export class MetricsService {
  private requestCount = 0;
  private errorCount = 0;
  private durationTotalMs = 0;
  private lastErrorAt: string | null = null;
  private readonly statusCounts = new Map<string, number>();

  record(statusCode: number, durationMs: number): void {
    this.requestCount += 1;
    this.durationTotalMs += Math.max(0, durationMs);
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    this.statusCounts.set(statusClass, (this.statusCounts.get(statusClass) ?? 0) + 1);
    if (statusCode >= 500) {
      this.errorCount += 1;
      this.lastErrorAt = new Date().toISOString();
    }
  }

  snapshot(): RequestMetricSnapshot {
    return {
      requestCount: this.requestCount,
      errorCount: this.errorCount,
      averageDurationMs: this.requestCount === 0
        ? 0
        : Math.round((this.durationTotalMs / this.requestCount) * 100) / 100,
      statusCounts: Object.fromEntries(this.statusCounts.entries()),
      lastErrorAt: this.lastErrorAt,
      updatedAt: new Date().toISOString(),
    };
  }
}
