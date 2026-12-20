import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { ExpoPushToken } from './expo-push-token.entity';

type PushNotification = {
  title: string;
  body: string;
  data: { type: string; requestId?: string; [key: string]: unknown };
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
};

type ExpoPushTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

type ExpoPushResponse = {
  data: ExpoPushTicket[];
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(ExpoPushToken)
    private readonly pushTokens: Repository<ExpoPushToken>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  async registerToken(userId: string, token: string): Promise<{ registered: true }> {
    if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(token)) {
      throw new BadRequestException('A valid Expo push token is required.');
    }
    if (!await this.users.existsBy({ id: userId })) {
      throw new NotFoundException('User profile not found.');
    }

    // A native installation can be reused after signing out and signing in as
    // another account. The Expo token is the device identity, so move it to
    // the current account instead of failing on the token primary key.
    await this.pushTokens.upsert(
      { token, userId },
      ['token'],
    );
    return { registered: true };
  }

  async unregisterToken(userId: string, token: string): Promise<{ deleted: true }> {
    await this.pushTokens.delete({ userId, token });
    return { deleted: true };
  }

  async sendToUsers(userIds: string[], notification: PushNotification): Promise<void> {
    if (!userIds.length) return;

    try {
      const tokens = await this.pushTokens.find({
        where: { userId: In([...new Set(userIds)]) },
        select: { token: true },
      });
      if (!tokens.length) {
        this.logger.warn(`No push token is registered for ${userIds.length} notification recipient(s).`);
        return;
      }

      for (let offset = 0; offset < tokens.length; offset += 100) {
        const batch = tokens.slice(offset, offset + 100);
        const response = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Accept-Encoding': 'gzip, deflate',
            'Content-Type': 'application/json',
            ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
          },
          body: JSON.stringify(batch.map(({ token }) => ({
            to: token,
            sound: 'default',
            title: notification.title,
            body: notification.body,
            data: notification.data,
            priority: notification.priority ?? 'high',
            ...(notification.channelId ? { channelId: notification.channelId } : {}),
          }))),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
          throw new Error(`Expo Push API returned HTTP ${response.status}.`);
        }

        const payload = await response.json() as ExpoPushResponse;
        if (!Array.isArray(payload.data) || payload.data.length !== batch.length) {
          throw new Error('Expo Push API returned an invalid ticket response.');
        }

        const staleTokens: string[] = [];
        payload.data.forEach((ticket, index) => {
          if (ticket.status === 'ok') return;
          if (ticket.details?.error === 'DeviceNotRegistered') {
            staleTokens.push(batch[index].token);
            return;
          }
          this.logger.warn(`Expo push delivery failed: ${ticket.message ?? ticket.details?.error ?? 'unknown error'}`);
        });
        if (staleTokens.length) {
          await this.pushTokens.delete({ token: In(staleTokens) });
        }
      }
    } catch (error) {
      this.logger.error(
        'Could not deliver Expo push notification.',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
