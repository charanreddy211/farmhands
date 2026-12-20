import { Body, Controller, Delete, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { RegisterPushTokenDto } from './dto/register-push-token.dto';
import { NotificationsService } from './notifications.service';
import { AuthenticatedRequest } from '../auth/auth.guard';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Post(':userId/push-token')
  registerToken(
    @Param('userId', new ParseUUIDPipe()) _userId: string,
    @Body() input: RegisterPushTokenDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notifications.registerToken(request.user.id, input.token);
  }

  @Delete(':userId/push-token')
  unregisterToken(
    @Param('userId', new ParseUUIDPipe()) _userId: string,
    @Body() input: RegisterPushTokenDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.notifications.unregisterToken(request.user.id, input.token);
  }
}
