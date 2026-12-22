import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { createSessionToken } from './auth-token';

@Injectable()
export class AuthService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  private normalizeIndianPhone(value: string): string {
    const compact = value.trim().replace(/[\s()-]/g, '');
    const digits = compact.startsWith('+') ? compact.slice(1) : compact;
    const phone = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
    if (!/^[6-9]\d{9}$/.test(phone)) throw new BadRequestException('Enter a valid 10-digit Indian mobile number.');
    return phone;
  }

  requestOtp(phone: string) {
    return { message: 'OTP sent', phone: this.normalizeIndianPhone(phone) };
  }

  async verifyOtp(phone: string) {
    const normalizedPhone = this.normalizeIndianPhone(phone);
    let user = await this.users.findOne({ where: { phone: normalizedPhone } });
    if (!user) {
      user = await this.users.findOne({ where: [{ phone: `91${normalizedPhone}` }, { phone: `+91${normalizedPhone}` }] });
      if (user) user.phone = normalizedPhone;
    }
    if (!user) {
      user = this.users.create({ phone: normalizedPhone, lastLoginAt: new Date() });
    } else {
      user.lastLoginAt = new Date();
    }
    await this.users.save(user);

    return {
      user: { id: user.id, phone: user.phone },
      token: createSessionToken(user.id, user.sessionVersion),
    };
  }

  async revokeSession(userId: string): Promise<{ revoked: true }> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new BadRequestException('Your session has expired. Sign in again.');
    user.sessionVersion += 1;
    await this.users.save(user);
    return { revoked: true };
  }
}
