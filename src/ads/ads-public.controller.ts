import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { createHash } from 'crypto';
import { AdPlacement } from './ads.enums';
import { AdEventsDto, SponsoredQueryDto } from './dto/ads.dto';
import { AdsServingService } from './services/ads-serving.service';
import { AdsCommonService } from './services/ads-common.service';

/**
 * Favor Ads — routes publiques (sans connexion) : diffusion et mesure.
 * Préfixe : /ads/public
 * ⚠️ Déclaré avant les autres contrôleurs du module.
 */
@Controller('ads/public')
export class AdsPublicController {
  constructor(
    private readonly serving: AdsServingService,
    private readonly common: AdsCommonService,
  ) { }

  private async categoryIds(categoryId?: string) {
    return categoryId ? this.common.categoryWithChildren(categoryId) : null;
  }

  /** Produits sponsorisés d'une page de catégorie (ou de l'accueil avec placement=HOME) */
  @Get('sponsored-products')
  async sponsoredProducts(@Query() q: SponsoredQueryDto) {
    const data = await this.serving.sponsoredProducts(
      { placement: q.placement || (q.categoryId ? AdPlacement.CATEGORY : AdPlacement.HOME), cityId: q.cityId, countryId: q.countryId, categoryIds: await this.categoryIds(q.categoryId) },
      q.limit || 4,
    );
    return { data };
  }

  /** Boutiques sponsorisées (accueil, catégorie) */
  @Get('sponsored-companies')
  async sponsoredCompanies(@Query() q: SponsoredQueryDto) {
    const data = await this.serving.sponsoredCompanies(
      { placement: q.placement || (q.categoryId ? AdPlacement.CATEGORY : AdPlacement.HOME), cityId: q.cityId, countryId: q.countryId, categoryIds: await this.categoryIds(q.categoryId) },
      q.limit || 6,
    );
    return { data };
  }

  /** Bannières (accueil par défaut, ou catégorie) */
  @Get('banners')
  async banners(@Query() q: SponsoredQueryDto) {
    const data = await this.serving.banners(
      { placement: q.placement || (q.categoryId ? AdPlacement.CATEGORY : AdPlacement.HOME), cityId: q.cityId, countryId: q.countryId, categoryIds: await this.categoryIds(q.categoryId) },
      q.limit || 5,
    );
    return { data };
  }

  /**
   * Affichages / clics vus par l'appli (envoyés par lots).
   * { "impressions": ["<adCampaignId>", ...], "clicks": ["<adCampaignId>"] }
   */
  @Post('events')
  @HttpCode(200)
  async events(@Req() req: Request, @Body() dto: AdEventsDto) {
    const ip = String((req.headers['x-forwarded-for'] as string) || req.socket?.remoteAddress || '').split(',')[0].trim();
    const ua = String(req.headers['user-agent'] || '');
    const fingerprint = createHash('sha1').update(`${ip}|${ua}`).digest('hex');
    const user: any = (req as any).currentUser;
    const data = await this.serving.track(dto, { userId: user?.id ?? null, companyId: user?.activeCompanyId ?? null, fingerprint });
    return { data };
  }
}
