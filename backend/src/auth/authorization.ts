import { ForbiddenException } from '@nestjs/common';

export function assertSelf(actorId: string, targetId: string): void {
  if (actorId !== targetId) throw new ForbiddenException('You can only manage your own account.');
}
