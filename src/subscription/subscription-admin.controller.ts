import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { RolesGuard } from 'src/users/utility/decorators/roles.guard';
import { Roles } from 'src/users/utility/decorators/roles.decorator';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { SubscriptionService } from './subscription.service';
import {
  AttachResourcesDto,
  GrantSubscriptionDto,
  SetPlanModulesDto,
  UpsertModuleDto,
  UpsertPlanDto,
} from './dto/subscription.dto';

/**
 * ⚙️ Back-office SUPER_ADMIN : modules, plans et leur contenu.
 */
@Controller('admin/subscriptions')
@UseGuards(AuthentificationGuard, RolesGuard)
@Roles('SUPER_ADMIN')
export class SubscriptionAdminController {
  constructor(private readonly subscription: SubscriptionService) {}

  // ---- Modules ----
  @Get('modules')
  listModules() {
    return this.subscription.listModules();
  }

  @Get('modules/:idOrCode')
  getModule(@Param('idOrCode') idOrCode: string) {
    return this.subscription.getModule(idOrCode);
  }

  @Post('modules')
  createModule(@Body() dto: UpsertModuleDto) {
    return this.subscription.createModule(dto);
  }

  @Patch('modules/:id')
  updateModule(@Param('id') id: string, @Body() dto: UpsertModuleDto) {
    return this.subscription.updateModule(id, dto);
  }

  @Delete('modules/:id')
  deleteModule(@Param('id') id: string) {
    return this.subscription.deleteModule(id);
  }

  /** Rattacher des ressources (par nom ou id) à un module */
  @Post('modules/:idOrCode/resources')
  attach(@Param('idOrCode') idOrCode: string, @Body() dto: AttachResourcesDto) {
    return this.subscription.attachResources(idOrCode, dto);
  }

  /** Détacher des ressources de tout module */
  @Delete('modules/resources/detach')
  detach(@Body() dto: AttachResourcesDto) {
    return this.subscription.detachResources(dto);
  }

  // ---- Plans ----
  @Get('plans')
  listPlans(@Query('onlyActive') onlyActive?: string) {
    return this.subscription.listPlans(['true', '1', 'yes'].includes(String(onlyActive ?? '').toLowerCase()));
  }

  @Post('plans')
  createPlan(@Body() dto: UpsertPlanDto) {
    return this.subscription.createPlan(dto);
  }

  @Patch('plans/:id')
  updatePlan(@Param('id') id: string, @Body() dto: UpsertPlanDto) {
    return this.subscription.updatePlan(id, dto);
  }

  @Delete('plans/:id')
  deletePlan(@Param('id') id: string) {
    return this.subscription.deletePlan(id);
  }

  /** Définir la liste des modules d'un plan (codes ou ids) */
  @Put('plans/:id/modules')
  setPlanModules(@Param('id') id: string, @Body() dto: SetPlanModulesDto) {
    return this.subscription.setPlanModules(id, dto);
  }

  // ---- Attribution d'un abonnement à une entreprise (sans paiement) ----
  /**
   * L'admin attribue directement un abonnement ACTIF à une entreprise.
   * Body : { companyId, plan?, modules?[], billingPeriod?, months?, autoRenew? }
   */
  @Post('grant')
  grant(@Body() dto: GrantSubscriptionDto, @CurrentUser() user: UserEntity) {
    return this.subscription.grantSubscription(dto, user?.id);
  }
}
