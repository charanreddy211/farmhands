import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import { SaveLabourGroupDto } from './dto/save-labour-group.dto';
import { GroupsService } from './groups.service';
import { AuthenticatedRequest } from '../auth/auth.guard';
import { getIdempotencyKey, IdempotencyService } from '../requests/idempotency.service';

@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groupsService: GroupsService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get(':leaderId/suggested-name')
  suggestName(@Param('leaderId') _leaderId: string, @Req() request: AuthenticatedRequest) {
    return this.groupsService.suggestName(request.user.id);
  }

  @Get(':leaderId')
  findForLeader(@Param('leaderId') _leaderId: string, @Req() request: AuthenticatedRequest) {
    return this.groupsService.findForLeader(request.user.id);
  }

  @Put(':leaderId')
  save(@Param('leaderId') _leaderId: string, @Body() input: SaveLabourGroupDto, @Req() request: AuthenticatedRequest) {
    return this.idempotency.execute({
      userId: request.user.id,
      scope: 'labour-group.save',
      key: getIdempotencyKey(request),
      payload: input,
      action: () => this.groupsService.save(request.user.id, input),
    });
  }
}
