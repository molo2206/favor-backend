import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthentificationGuard } from '../users/utility/guards/authentification.guard';
import { CurrentUser } from '../users/utility/decorators/current-user-decorator';
import { UserEntity } from '../users/entities/user.entity';
import { CompanyFollowService } from './company-follow.service';

@UseGuards(AuthentificationGuard)
@Controller('me')
export class MeNotificationsController {
  constructor(private readonly follows: CompanyFollowService) {}

  /** Les entreprises que je suis. */
  @Get('follows')
  async myFollows(
    @CurrentUser() user: UserEntity,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const res = await this.follows.myFollows(user.id, Number(page) || 1, Number(limit) || 20);
    return { message: 'Entreprises suivies.', ...res };
  }
}
