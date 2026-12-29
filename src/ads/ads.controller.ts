import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { AuditAction } from 'src/audit/decorator/audit.decorator';
import { ActionType } from 'src/audit/enum/action-type.enum';
import { AdPlansQueryDto, CreateAdCampaignDto, MyAdCampaignsQueryDto, PayAdCampaignDto, UpdateAdCampaignDto } from './dto/ads.dto';
import { AdsCampaignService } from './services/ads-campaign.service';
import { AdsPaymentService } from './services/ads-payment.service';
import { adsLang } from './services/ads-common.service';

/**
 * Favor Ads — espace de l'entreprise (Favor Seller). Entreprise = entreprise active de l'utilisateur.
 * Préfixe : /ads
 */
@Controller('ads')
@UseGuards(AuthentificationGuard)
export class AdsController {
  constructor(
    private readonly campaigns: AdsCampaignService,
    private readonly payments: AdsPaymentService,
  ) { }

  /** Forfaits proposés à mon entreprise (?format=PRODUCT&placement=SEARCH&categoryId=…) */
  @Get('plans')
  plans(@Req() req: Request, @Query() q: AdPlansQueryDto, @CurrentUser() user: UserEntity) {
    return this.campaigns.plans(q, user, adsLang(req));
  }

  /** Créer une campagne (multipart si bannière : champ « banner ») — reste en brouillon jusqu'au paiement */
  @Post('campaigns')
  @AuditAction(ActionType.CREATE, 'ad_campaign')
  @UseInterceptors(FileInterceptor('banner'))
  create(@Req() req: Request, @Body() dto: CreateAdCampaignDto, @UploadedFile() file: Express.Multer.File, @CurrentUser() user: UserEntity) {
    return this.campaigns.create(dto, file, user, adsLang(req));
  }

  @Get('campaigns/mine')
  mine(@Req() req: Request, @Query() q: MyAdCampaignsQueryDto, @CurrentUser() user: UserEntity) {
    return this.campaigns.mine(q, user, adsLang(req));
  }

  @Get('campaigns/:id')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.campaigns.detail(id, user, adsLang(req));
  }

  @Get('campaigns/:id/stats')
  stats(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.campaigns.stats(id, user, adsLang(req));
  }

  /** Modifier (brouillon, en validation ou refusée — une campagne refusée repart en validation) */
  @Patch('campaigns/:id')
  @AuditAction(ActionType.UPDATE, 'ad_campaign')
  @UseInterceptors(FileInterceptor('banner'))
  update(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAdCampaignDto,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: UserEntity,
  ) {
    return this.campaigns.update(id, dto, file, user, adsLang(req));
  }

  /** Annuler un brouillon */
  @Delete('campaigns/:id')
  @AuditAction(ActionType.DELETE, 'ad_campaign')
  cancel(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.campaigns.cancel(id, user, adsLang(req));
  }

  @Patch('campaigns/:id/pause')
  pause(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.campaigns.pause(id, user, adsLang(req));
  }

  @Patch('campaigns/:id/resume')
  resume(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.campaigns.resume(id, user, adsLang(req));
  }

  /** Payer le forfait (FPAY ou MOBILE_MONEY) → la campagne passe en validation */
  @Post('campaigns/:id/pay')
  @AuditAction(ActionType.CREATE, 'ad_payment')
  pay(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PayAdCampaignDto, @CurrentUser() user: UserEntity) {
    return this.payments.pay(id, dto, user, adsLang(req));
  }

  /** Suivi d'un paiement Mobile Money */
  @Get('payments/:id/status')
  paymentStatus(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.payments.checkStatus(id, user, adsLang(req));
  }
}
