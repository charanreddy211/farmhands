import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AsyncJob } from './async-job.entity';

type AsyncJobHandler = (payload: Record<string, unknown>) => Promise<void>;

const POLL_INTERVAL_MS = 5_000;
const LOCK_DURATION_MS = 60_000;
const MAX_ATTEMPTS = 5;

@Injectable()
export class AsyncJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AsyncJobsService.name);
  private readonly handlers = new Map<string, AsyncJobHandler>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private processing = false;

  constructor(
    @InjectRepository(AsyncJob)
    private readonly jobs: Repository<AsyncJob>,
    private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    this.pollTimer = setInterval(() => { void this.processDueJobs(); }, POLL_INTERVAL_MS);
    void this.processDueJobs();
  }

  onModuleDestroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  registerHandler(type: string, handler: AsyncJobHandler): void {
    this.handlers.set(type, handler);
  }

  async ensureRecurringJob(
    jobKey: string,
    type: string,
    payload: Record<string, unknown> = {},
    runAt = new Date(),
  ): Promise<void> {
    await this.dataSource.query(`
      INSERT INTO "async_jobs" ("jobKey", "type", "payload", "status", "attemptCount", "runAt", "lockedUntil", "lastError", "completedAt")
      VALUES ($1, $2, $3::jsonb, 'pending', 0, $4, NULL, NULL, NULL)
      ON CONFLICT ("jobKey") DO NOTHING
    `, [jobKey, type, JSON.stringify(payload), runAt]);
    const existing = await this.jobs.findOne({ where: { jobKey } });
    if (!existing) return;

    if (existing.status === 'failed' || existing.status === 'completed') {
      existing.status = 'pending';
      existing.attemptCount = 0;
      existing.runAt = runAt;
      existing.lockedUntil = null;
      existing.lastError = null;
      existing.completedAt = null;
      await this.jobs.save(existing);
    }
  }

  async scheduleNow(jobKey: string): Promise<void> {
    await this.jobs.createQueryBuilder()
      .update(AsyncJob)
      .set({ status: 'pending', runAt: new Date(), lockedUntil: null, lastError: null })
      .where('"jobKey" = :jobKey', { jobKey })
      .andWhere('"status" <> :processing', { processing: 'processing' })
      .execute();
  }

  async summary(): Promise<Record<string, number>> {
    const rows = await this.jobs.createQueryBuilder('job')
      .select('job.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('job.status')
      .getRawMany<{ status: string; count: string }>();
    const summary = rows.reduce<Record<string, number>>((result, row) => {
      result[row.status] = Number(row.count);
      return result;
    }, {});
    summary.total = rows.reduce((total, row) => total + Number(row.count), 0);
    return summary;
  }

  private async processDueJobs(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      for (let index = 0; index < 25; index += 1) {
        const job = await this.claimNextJob();
        if (!job) break;
        await this.run(job);
      }
    } catch (error) {
      this.logger.error('Async job worker failed.', error instanceof Error ? error.stack : String(error));
    } finally {
      this.processing = false;
    }
  }

  private async claimNextJob(): Promise<AsyncJob | null> {
    return this.dataSource.transaction(async (manager) => {
      const job = await manager.getRepository(AsyncJob)
        .createQueryBuilder('job')
        .where(`
          (job.status = :pending AND job.runAt <= NOW())
          OR (job.status = :processing AND job.lockedUntil <= NOW())
        `, { pending: 'pending', processing: 'processing' })
        .orderBy('job.runAt', 'ASC')
        .addOrderBy('job.createdAt', 'ASC')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getOne();
      if (!job) return null;

      job.status = 'processing';
      job.attemptCount += 1;
      job.lockedUntil = new Date(Date.now() + LOCK_DURATION_MS);
      return manager.getRepository(AsyncJob).save(job);
    });
  }

  private async run(job: AsyncJob): Promise<void> {
    const handler = this.handlers.get(job.type);
    if (!handler) {
      await this.fail(job, new Error(`No handler registered for async job type ${job.type}.`));
      return;
    }

    try {
      await handler(job.payload);
      await this.jobs.update({ id: job.id }, {
        status: 'pending',
        runAt: new Date(Date.now() + POLL_INTERVAL_MS),
        lockedUntil: null,
        lastError: null,
        attemptCount: 0,
        completedAt: new Date(),
      });
    } catch (error) {
      await this.fail(job, error);
    }
  }

  private async fail(job: AsyncJob, error: unknown): Promise<void> {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
    const exhausted = job.attemptCount >= MAX_ATTEMPTS;
    const backoffMs = Math.min(30 * 60_000, 5_000 * (2 ** Math.max(0, job.attemptCount - 1)));
    await this.jobs.update({ id: job.id }, {
      status: exhausted ? 'failed' : 'pending',
      runAt: new Date(Date.now() + backoffMs),
      lockedUntil: null,
      lastError: message,
    });
    if (exhausted) {
      this.logger.error(`Async job ${job.jobKey} failed after ${job.attemptCount} attempts: ${message}`);
    } else {
      this.logger.warn(`Async job ${job.jobKey} failed; retry scheduled: ${message}`);
    }
  }
}
