import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { IdempotencyKey } from './idempotency-key.entity';
import type { AuthenticatedRequest } from '../auth/auth.guard';

export function getIdempotencyKey(request: AuthenticatedRequest): string | undefined {
  const raw = request.headers['idempotency-key'];
  return Array.isArray(raw) ? raw[0] : raw;
}

type IdempotencyAction<T> = () => Promise<T>;
const PROCESSING_LEASE_MS = 10 * 60 * 1000;

type ExecuteOptions<T> = {
  userId: string;
  scope: string;
  key: string | undefined;
  payload: unknown;
  action: IdempotencyAction<T>;
};

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, nestedValue) => {
    if (!nestedValue || typeof nestedValue !== 'object' || Array.isArray(nestedValue)) return nestedValue;
    return Object.keys(nestedValue as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((sorted, key) => {
        sorted[key] = (nestedValue as Record<string, unknown>)[key];
        return sorted;
      }, {});
  });
}

function hashPayload(payload: unknown): string {
  return createHash('sha256').update(stableJson(payload)).digest('hex');
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === '23505');
}

@Injectable()
export class IdempotencyService {
  constructor(
    @InjectRepository(IdempotencyKey) private readonly repository: Repository<IdempotencyKey>,
    private readonly dataSource: DataSource,
  ) {}

  async execute<T>({ userId, scope, key, payload, action }: ExecuteOptions<T>): Promise<T> {
    const normalizedKey = key?.trim();
    if (!normalizedKey) return action();
    if (normalizedKey.length > 200) {
      throw new BadRequestException('The idempotency key is too long. Please try again.');
    }
    if (!scope || scope.length > 100) {
      throw new BadRequestException('The idempotency scope is invalid.');
    }

    const requestHash = hashPayload(payload);
    const claim = await this.claim(userId, scope, normalizedKey, requestHash);
    if (claim.replay) return claim.value as T;

    try {
      const value = await action();
      try {
        const record = await this.repository.findOneByOrFail({ id: claim.recordId });
        record.status = 'completed';
        record.responseBody = value as Record<string, unknown>;
        record.completedAt = new Date();
        record.processingUntil = null;
        await this.repository.save(record);
      } catch {
        // Keep the processing row. A retry must not execute the business action
        // a second time after the action succeeded but persistence failed.
        throw new ServiceUnavailableException('The action completed but its result could not be saved. Refresh before retrying.');
      }
      return value;
    } catch (error) {
      if (error instanceof ServiceUnavailableException && error.message.startsWith('The action completed')) throw error;
      await this.repository.delete(claim.recordId).catch(() => undefined);
      throw error;
    }
  }

  private async claim(userId: string, scope: string, key: string, requestHash: string): Promise<{
    recordId: string;
    replay: boolean;
    value: unknown;
  }> {
    try {
      const claimResult = await this.dataSource.transaction(async (manager) => {
        const existing = await manager.getRepository(IdempotencyKey).findOne({ where: { userId, scope, key } });
        if (existing) return { record: existing, created: false };
        const record = await manager.getRepository(IdempotencyKey).save({
          userId,
          scope,
          key,
          requestHash,
          status: 'processing',
          responseBody: null,
          completedAt: null,
          processingUntil: new Date(Date.now() + PROCESSING_LEASE_MS),
        });
        return { record, created: true };
      });
      const { record, created } = claimResult;

      if (record.requestHash !== requestHash) {
        throw new ConflictException('This idempotency key was already used for a different request.');
      }
      if (record.status === 'completed') {
        return { recordId: record.id, replay: true, value: record.responseBody };
      }
      if (created) return { recordId: record.id, replay: false, value: null };
      if (record.processingUntil && record.processingUntil.getTime() <= Date.now()) {
        record.requestHash = requestHash;
        record.status = 'processing';
        record.responseBody = null;
        record.completedAt = null;
        record.processingUntil = new Date(Date.now() + PROCESSING_LEASE_MS);
        const recovered = await this.repository.save(record);
        return { recordId: recovered.id, replay: false, value: null };
      }
      throw new ConflictException('This action is already being processed. Refresh before trying again.');
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.repository.findOne({ where: { userId, scope, key } });
      if (!existing) throw error;
      if (existing.requestHash !== requestHash) {
        throw new ConflictException('This idempotency key was already used for a different request.');
      }
      if (existing.status === 'completed') {
        return { recordId: existing.id, replay: true, value: existing.responseBody };
      }
      if (existing.processingUntil && existing.processingUntil.getTime() <= Date.now()) {
        existing.requestHash = requestHash;
        existing.status = 'processing';
        existing.responseBody = null;
        existing.completedAt = null;
        existing.processingUntil = new Date(Date.now() + PROCESSING_LEASE_MS);
        const recovered = await this.repository.save(existing);
        return { recordId: recovered.id, replay: false, value: null };
      }
      throw new ConflictException('This action is already being processed. Refresh before trying again.');
    }
  }
}
