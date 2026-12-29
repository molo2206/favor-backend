import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthentificationGuard } from '../users/utility/guards/authentification.guard';
import { CurrentUser } from '../users/utility/decorators/current-user-decorator';
import { Public } from '../users/utility/decorators/public.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { CompanyFollowService } from './company-follow.service';
import { MuteDto } from './dto/follow.dto';

@UseGuards(AuthentificationGuard)
@Controller('companies')
export class CompanyFollowController {
  constructor(private readonly service: CompanyFollowService) {}

  /** S'abonner à une entreprise. */
  @Post(':companyId/follow')
  async follow(@CurrentUser() user: UserEntity, @Param('companyId') companyId: string) {
    const data = await this.service.follow(user.id, companyId);
    return { message: 'Abonnement effectué.', data };
  }

  /** Se désabonner. */
  @Delete(':companyId/follow')
  async unfollow(@CurrentUser() user: UserEntity, @Param('companyId') companyId: string) {
    const data = await this.service.unfollow(user.id, companyId);
    return { message: 'Désabonnement effectué.', data };
  }

  /** Mettre en silencieux / réactiver (3ᵉ état). */
  @Patch(':companyId/follow/mute')
  async mute(
    @CurrentUser() user: UserEntity,
    @Param('companyId') companyId: string,
    @Body() dto: MuteDto,
  ) {
    const data = await this.service.setMute(user.id, companyId, dto?.muted);
    return { message: data.muted ? 'Entreprise mise en silencieux.' : 'Notifications réactivées.', data };
  }

  /** Mon état vis-à-vis de l'entreprise (suivi ? silencieux ? nb d'abonnés). */
  @Get(':companyId/follow/status')
  async status(@CurrentUser() user: UserEntity, @Param('companyId') companyId: string) {
    const data = await this.service.status(user.id, companyId);
    return { message: 'Statut de suivi.', data };
  }

  /** Nombre d'abonnés (public). */
  @Public()
  @Get(':companyId/followers/count')
  async count(@Param('companyId') companyId: string) {
    const count = await this.service.countFollowers(companyId);
    return { message: "Nombre d'abonnés.", data: { count } };
  }

  /** Liste paginée des abonnés d'une entreprise. */
  @Get(':companyId/followers')
  async followers(
    @Param('companyId') companyId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const res = await this.service.listFollowers(companyId, Number(page) || 1, Number(limit) || 20);
    return { message: "Liste des abonnés.", ...res };
  }
}
