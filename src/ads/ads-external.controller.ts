import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { AuditAction } from 'src/audit/decorator/audit.decorator';
import { ActionType } from 'src/audit/enum/action-type.enum';
import {
  AdAdvertisersQueryDto, AddExternalPaymentDto, CreateAdAdvertiserDto, CreateExternalCampaignDto,
  ExternalCampaignsQueryDto, UpdateAdAdvertiserDto, UpdateExternalCampaignDto,
} from './dto/ads-external.dto';
import { AdsExternalService } from './services/ads-external.service';
import { adsLang } from './services/ads-common.service';

/**
 * 📣 Publicités EXTERNES — administration : permission sur la ressource ADS (SUPER_ADMIN : tous les droits)
 *
 *  Annonceurs
 *   GET    /ads/admin/advertisers                              (?search=&isActive=)
 *   POST   /ads/admin/advertisers                              multipart (logo facultatif : champ « logo »)
 *   PATCH  /ads/admin/advertisers/:id
 *   DELETE /ads/admin/advertisers/:id                          désactivé s'il a des campagnes
 *
 *  Campagnes (bannières avec lien vers le site de l'annonceur)
 *   GET    /ads/admin/external-campaigns                       (?advertiserId=&status=&search=&page=&limit=)
 *   POST   /ads/admin/external-campaigns                       multipart (image : champ « banner »)
 *   GET    /ads/admin/external-campaigns/:id                   détail + paiement (payée / non payée)
 *   PATCH  /ads/admin/external-campaigns/:id                   (prolonger, changer le lien, l'image…)
 *   PATCH  /ads/admin/external-campaigns/:id/pause | resume | stop
 *   POST   /ads/admin/external-campaigns/:id/payments          { method, reference, paidAt } : paiement EN ENTIER (montant du contrat)
 *   DELETE /ads/admin/external-campaigns/:id/payments/:pid     annuler un paiement saisi par erreur
 *   GET    /ads/admin/external-campaigns/:id/report            vues, clics, jour par jour
 *   POST   /ads/admin/external-campaigns/:id/report-link       lien sécurisé pour l'annonceur (?regenerate=true)
 */
@Controller('ads/admin')
@UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
export class AdsExternalAdminController {
  constructor(private readonly external: AdsExternalService) {}

  // ---- Annonceurs ----
  @Get('advertisers')
  @Permissions({ resource: 'ADS', action: 'canRead' })
  listAdvertisers(@Req() req: Request, @Query() q: AdAdvertisersQueryDto, @CurrentUser() admin: UserEntity) {
    return this.external.listAdvertisers(q, admin, adsLang(req));
  }

  @Post('advertisers')
  @Permissions({ resource: 'ADS', action: 'canCreate' })
  @AuditAction(ActionType.CREATE, 'ad_advertiser')
  @UseInterceptors(FileInterceptor('logo'))
  createAdvertiser(@Req() req: Request, @Body() dto: CreateAdAdvertiserDto, @UploadedFile() logo: Express.Multer.File, @CurrentUser() admin: UserEntity) {
    return this.external.createAdvertiser(dto, logo, admin, adsLang(req));
  }

  @Patch('advertisers/:id')
  @Permissions({ resource: 'ADS', action: 'canUpdate' })
  @AuditAction(ActionType.UPDATE, 'ad_advertiser')
  @UseInterceptors(FileInterceptor('logo'))
  updateAdvertiser(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAdAdvertiserDto,
    @UploadedFile() logo: Express.Multer.File,
    @CurrentUser() admin: UserEntity,
  ) {
    return this.external.updateAdvertiser(id, dto, logo, admin, adsLang(req));
  }

  @Delete('advertisers/:id')
  @Permissions({ resource: 'ADS', action: 'canDelete' })
  @AuditAction(ActionType.DELETE, 'ad_advertiser')
  removeAdvertiser(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: UserEntity) {
    return this.external.removeAdvertiser(id, admin, adsLang(req));
  }

  // ---- Campagnes externes ----
  @Get('external-campaigns')
  @Permissions({ resource: 'ADS', action: 'canRead' })
  listCampaigns(@Req() req: Request, @Query() q: ExternalCampaignsQueryDto, @CurrentUser() admin: UserEntity) {
    return this.external.listCampaigns(q, admin, adsLang(req));
  }

  /** Créer la campagne d'un annonceur externe : diffusée entre startsAt et endsAt, sans forfait ni validation */
  @Post('external-campaigns')
  @Permissions({ resource: 'ADS', action: 'canCreate' })
  @AuditAction(ActionType.CREATE, 'ad_campaign_external')
  @UseInterceptors(FileInterceptor('banner'))
  createCampaign(@Req() req: Request, @Body() dto: CreateExternalCampaignDto, @UploadedFile() file: Express.Multer.File, @CurrentUser() admin: UserEntity) {
    return this.external.createCampaign(dto, file, admin, adsLang(req));
  }

  @Get('external-campaigns/:id')
  @Permissions({ resource: 'ADS', action: 'canRead' })
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: UserEntity) {
    return this.external.detail(id, admin, adsLang(req));
  }

  @Patch('external-campaigns/:id')
  @Permissions({ resource: 'ADS', action: 'canUpdate' })
  @AuditAction(ActionType.UPDATE, 'ad_campaign_external')
  @UseInterceptors(FileInterceptor('banner'))
  updateCampaign(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExternalCampaignDto,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() admin: UserEntity,
  ) {
    return this.external.updateCampaign(id, dto, file, admin, adsLang(req));
  }

  @Patch('external-campaigns/:id/pause')
  @Permissions({ resource: 'ADS', action: 'canUpdate' })
  pause(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: UserEntity) {
    return this.external.pause(id, admin, adsLang(req));
  }

  @Patch('external-campaigns/:id/resume')
  @Permissions({ resource: 'ADS', action: 'canUpdate' })
  resume(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: UserEntity) {
    return this.external.resume(id, admin, adsLang(req));
  }

  @Patch('external-campaigns/:id/stop')
  @Permissions({ resource: 'ADS', action: 'canUpdate' })
  @AuditAction(ActionType.UPDATE, 'ad_campaign_external')
  stop(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: UserEntity) {
    return this.external.stop(id, admin, adsLang(req));
  }

  // ---- Paiements ----
  @Post('external-campaigns/:id/payments')
  @Permissions({ resource: 'ADS', action: 'canCreate' })
  @AuditAction(ActionType.CREATE, 'ad_payment_external')
  addPayment(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddExternalPaymentDto, @CurrentUser() admin: UserEntity) {
    return this.external.addPayment(id, dto, admin, adsLang(req));
  }

  @Delete('external-campaigns/:id/payments/:paymentId')
  @Permissions({ resource: 'ADS', action: 'canDelete' })
  @AuditAction(ActionType.DELETE, 'ad_payment_external')
  cancelPayment(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @CurrentUser() admin: UserEntity,
  ) {
    return this.external.cancelPayment(id, paymentId, admin, adsLang(req));
  }

  // ---- Rapport ----
  @Get('external-campaigns/:id/report')
  @Permissions({ resource: 'ADS', action: 'canRead' })
  report(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() admin: UserEntity) {
    return this.external.report(id, admin, adsLang(req));
  }

  @Post('external-campaigns/:id/report-link')
  @Permissions({ resource: 'ADS', action: 'canUpdate' })
  reportLink(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Query('regenerate') regenerate: string, @CurrentUser() admin: UserEntity) {
    return this.external.reportLink(id, ['true', '1'].includes(String(regenerate ?? '')), admin, adsLang(req));
  }
}

/** 🌍 Rapport d'une campagne externe pour l'annonceur, par lien sécurisé (sans compte, sans montant) */
@Controller('ads/public/external-report')
export class AdsExternalPublicController {
  constructor(private readonly external: AdsExternalService) {}

  @Get(':token')
  report(@Param('token') token: string) {
    return this.external.publicReport(token);
  }
}
