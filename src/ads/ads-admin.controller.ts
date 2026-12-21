import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { AuditAction } from 'src/audit/decorator/audit.decorator';
import { ActionType } from 'src/audit/enum/action-type.enum';
import { AdFormat, AdPlacement } from './ads.enums';
import { AdminAdCampaignsQueryDto, CreateAdPlanDto, ManualAdPaymentDto, RejectAdCampaignDto, UpdateAdPlanDto } from './dto/ads.dto';
import { AdsAdminService } from './services/ads-admin.service';
import { AdsPaymentService } from './services/ads-payment.service';
import { adsLang } from './services/ads-common.service';

/** Favor Ads — administration (ADMIN / SUPER_ADMIN). Préfixe : /ads/admin */
@Controller('ads/admin')
@UseGuards(AuthentificationGuard)
export class AdsAdminController {
  constructor(
    private readonly admin: AdsAdminService,
    private readonly payments: AdsPaymentService,
  ) { }

  // ----- Forfaits -----
  @Get('plans')
  plans(@Req() req: Request, @CurrentUser() user: UserEntity, @Query('format') format?: AdFormat, @Query('placement') placement?: AdPlacement) {
    return this.admin.listPlans(user, adsLang(req), format, placement);
  }

  @Post('plans')
  @AuditAction(ActionType.CREATE, 'ad_plan')
  createPlan(@Req() req: Request, @Body() dto: CreateAdPlanDto, @CurrentUser() user: UserEntity) {
    return this.admin.createPlan(dto, user, adsLang(req));
  }

  @Patch('plans/:id')
  @AuditAction(ActionType.UPDATE, 'ad_plan')
  updatePlan(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAdPlanDto, @CurrentUser() user: UserEntity) {
    return this.admin.updatePlan(id, dto, user, adsLang(req));
  }

  @Delete('plans/:id')
  @AuditAction(ActionType.DELETE, 'ad_plan')
  disablePlan(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.admin.disablePlan(id, user, adsLang(req));
  }

  // ----- Campagnes -----
  @Get('campaigns')
  list(@Req() req: Request, @Query() q: AdminAdCampaignsQueryDto, @CurrentUser() user: UserEntity) {
    return this.admin.list(q, user, adsLang(req));
  }

  @Get('campaigns/:id')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.admin.detail(id, user, adsLang(req));
  }

  @Patch('campaigns/:id/approve')
  @AuditAction(ActionType.UPDATE, 'ad_campaign')
  approve(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.admin.approve(id, user, adsLang(req));
  }

  @Patch('campaigns/:id/reject')
  @AuditAction(ActionType.UPDATE, 'ad_campaign')
  reject(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectAdCampaignDto, @CurrentUser() user: UserEntity) {
    return this.admin.reject(id, dto, user, adsLang(req));
  }

  /** Paiement reçu hors application (espèces, agence) */
  @Post('campaigns/:id/manual-payment')
  @AuditAction(ActionType.CREATE, 'ad_payment')
  manualPayment(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ManualAdPaymentDto, @CurrentUser() user: UserEntity) {
    return this.payments.manualPayment(id, dto, user, adsLang(req));
  }

  // ----- Recettes et performance -----
  @Get('summary')
  summary(@Req() req: Request, @CurrentUser() user: UserEntity, @Query('from') from?: string, @Query('to') to?: string) {
    return this.admin.summary(user, adsLang(req), from, to);
  }
}
