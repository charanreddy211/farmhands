import { Body, Controller, Delete, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { RegisterPushTokenDto } from './dto/register-push-token.dto';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Post(':userId/push-token')
  registerToken(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() input: RegisterPushTokenDto,
  ) {
    return this.notifications.registerToken(userId, input.token);
  }

  @Delete(':userId/push-token')
  unregisterToken(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() input: RegisterPushTokenDto,
  ) {
    return this.notifications.unregisterToken(userId, input.token);
  }
}
