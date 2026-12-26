import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { ExpoPushToken } from './expo-push-token.entity';
import { NotificationOutbox, PushNotificationPayload } from './notification-outbox.entity';
import { AsyncJobsService } from '../jobs/async-jobs.service';

type ExpoPushTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

type ExpoPushResponse = { data: ExpoPushTicket[] };

const DELIVERY_LOCK_MS = 60_000;
const MAX_ATTEMPTS = 5;

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(ExpoPushToken)
    private readonly pushTokens: Repository<ExpoPushToken>,
    @InjectRepository(NotificationOutbox)
    private readonly outbox: Repository<NotificationOutbox>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly asyncJobs: AsyncJobsService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.asyncJobs.registerHandler('notifications.delivery', async () => {
      await this.processDueNotifications();
    });
    await this.asyncJobs.ensureRecurringJob('notifications-delivery', 'notifications.delivery');
  }

  async registerToken(userId: string, token: string): Promise<{ registered: true }> {
    if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(token)) {
      throw new BadRequestException('A valid Expo push token is required.');
    }
    if (!await this.users.existsBy({ id: userId })) {
      throw new NotFoundException('User profile not found.');
    }

    await this.pushTokens.upsert({ token, userId }, ['token']);
    return { registered: true };
  }

  async unregisterToken(userId: string, token: string): Promise<{ deleted: true }> {
    await this.pushTokens.delete({ userId, token });
    return { deleted: true };
  }

  /** Persist first, then deliver asynchronously so Expo cannot break a business transaction. */
  async sendToUsers(userIds: string[], notification: PushNotificationPayload): Promise<void> {
    const recipientIds = [...new Set(userIds)].filter(Boolean);
    if (!recipientIds.length) return;

    await this.outbox.save(this.outbox.create({
      recipientIds,
      payload: notification,
      status: 'pending',
      attemptCount: 0,
      nextAttemptAt: new Date(),
      lockedUntil: null,
      lastError: null,
      sentAt: null,
    }));
    await this.asyncJobs.scheduleNow('notifications-delivery');
  }

  private async processDueNotifications(): Promise<void> {
    for (let index = 0; index < 25; index += 1) {
      const item = await this.claimNextNotification();
      if (!item) break;
      await this.deliver(item);
    }
  }

  private async claimNextNotification(): Promise<NotificationOutbox | null> {
    return this.dataSource.transaction(async (manager) => {
      const item = await manager.getRepository(NotificationOutbox)
        .createQueryBuilder('outbox')
        .where(`
          (outbox.status = :pending AND outbox.nextAttemptAt <= NOW())
          OR (outbox.status = :processing AND outbox.lockedUntil <= NOW())
        `, { pending: 'pending', processing: 'processing' })
        .orderBy('outbox.nextAttemptAt', 'ASC')
        .addOrderBy('outbox.createdAt', 'ASC')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getOne();
      if (!item) return null;

      item.status = 'processing';
      item.attemptCount += 1;
      item.lockedUntil = new Date(Date.now() + DELIVERY_LOCK_MS);
      return manager.getRepository(NotificationOutbox).save(item);
    });
  }

  private async deliver(item: NotificationOutbox): Promise<void> {
    try {
      const tokens = await this.pushTokens.find({
        where: { userId: In(item.recipientIds) },
        select: { token: true, userId: true },
      });
      if (!tokens.length) {
        await this.markSent(item.id);
        this.logger.debug(`Notification ${item.id} marked sent without push tokens.`);
        return;
      }

      for (let offset = 0; offset < tokens.length; offset += 100) {
        await this.sendExpoBatch(tokens.slice(offset, offset + 100), item.payload);
      }
      await this.markSent(item.id);
    } catch (error) {
      await this.scheduleRetry(item, error);
    }
  }

  private async sendExpoBatch(tokens: Array<Pick<ExpoPushToken, 'token' | 'userId'>>, notification: PushNotificationPayload): Promise<void> {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
        ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(tokens.map(({ token, userId }) => ({
        to: token,
        sound: 'default',
        title: notification.title,
        body: notification.body,
        data: { ...notification.data, recipientUserId: userId },
        priority: notification.priority ?? 'high',
        ...(notification.channelId ? { channelId: notification.channelId } : {}),
      }))),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Expo Push API returned HTTP ${response.status}.`);

    const payload = await response.json() as ExpoPushResponse;
    if (!Array.isArray(payload.data) || payload.data.length !== tokens.length) {
      throw new Error('Expo Push API returned an invalid ticket response.');
    }

    const staleTokens = payload.data
      .map((ticket, index) => ticket.details?.error === 'DeviceNotRegistered' ? tokens[index].token : null)
      .filter((token): token is string => Boolean(token));
    if (staleTokens.length) await this.pushTokens.delete({ token: In(staleTokens) });

    const failedTickets = payload.data.filter((ticket) => ticket.status !== 'ok' && ticket.details?.error !== 'DeviceNotRegistered');
    if (failedTickets.length) throw new Error(`Expo rejected ${failedTickets.length} notification ticket(s).`);
  }

  private async markSent(id: string): Promise<void> {
    await this.outbox.update({ id }, {
      status: 'sent',
      lockedUntil: null,
      lastError: null,
      sentAt: new Date(),
    });
  }

  private async scheduleRetry(item: NotificationOutbox, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    const exhausted = item.attemptCount >= MAX_ATTEMPTS;
    const nextAttemptAt = new Date(Date.now() + Math.min(30 * 60_000, 5_000 * (2 ** Math.max(0, item.attemptCount - 1))));
    await this.outbox.update({ id: item.id }, {
      status: exhausted ? 'failed' : 'pending',
      lockedUntil: null,
      lastError: message.slice(0, 1000),
      nextAttemptAt,
    });
    if (exhausted) this.logger.error(`Notification ${item.id} failed after ${item.attemptCount} attempts: ${message}`);
    else this.logger.warn(`Notification ${item.id} delivery failed; retry scheduled: ${message}`);
  }
}
