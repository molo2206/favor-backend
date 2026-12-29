import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { In } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { FilesService } from 'src/files/files.service';
import { Product } from 'src/products/entities/product.entity';
import { ProductStatus } from 'src/products/enum/product.status.enum';
import { ListingType } from 'src/products/enum/listing-type.enum';
import { CompanyStatus } from 'src/company/enum/company-status.enum';
import { CategoryEntity } from 'src/category/entities/category.entity';
import { AdCampaign } from '../entities/ad-campaign.entity';
import { AdCampaignItem } from '../entities/ad-campaign-item.entity';
import { AdPricingPlan } from '../entities/ad-pricing-plan.entity';
import { AdPayment } from '../entities/ad-payment.entity';
import { AdStatDaily } from '../entities/ad-stat-daily.entity';
import { AdBannerTarget, AdCampaignStatus, AdFormat, AdPlacement } from '../ads.enums';
import { AdPlansQueryDto, CreateAdCampaignDto, MyAdCampaignsQueryDto, UpdateAdCampaignDto } from '../dto/ads.dto';
import { AdCompanyRow, AdsCommonService, adsPage, adsReference } from './ads-common.service';
import { AdsServingService } from './ads-serving.service';

/** Formats autorisés par emplacement */
const ALLOWED_PLACEMENTS: Record<AdFormat, AdPlacement[]> = {
  [AdFormat.PRODUCT]: [AdPlacement.SEARCH, AdPlacement.CATEGORY, AdPlacement.HOME],
  [AdFormat.COMPANY]: [AdPlacement.SEARCH, AdPlacement.CATEGORY, AdPlacement.HOME],
  [AdFormat.BANNER]: [AdPlacement.HOME, AdPlacement.CATEGORY],
};

/** Une campagne se modifie tant qu'elle n'est pas diffusée */
const EDITABLE_STATUSES = [AdCampaignStatus.DRAFT, AdCampaignStatus.REJECTED, AdCampaignStatus.PENDING_REVIEW];

/** Campagnes publicitaires : espace de l'entreprise */
@Injectable()
export class AdsCampaignService {
  constructor(
    private readonly common: AdsCommonService,
    private readonly files: FilesService,
    private readonly serving: AdsServingService,
  ) { }

  private get m() {
    return this.common.m;
  }

  // ============================================================
  // FORFAITS DISPONIBLES
  // ============================================================
  /**
   * Forfaits proposés à une entreprise pour un format / emplacement : ceux de sa ville (ou toutes villes),
   * de son pays (ou tous pays), de la catégorie ciblée ou d'une catégorie parente (ou toutes), de son type.
   * Les plus précis passent en premier.
   */
  async resolvePlans(company: AdCompanyRow, format?: AdFormat, placement?: AdPlacement, categoryId?: string | null) {
    const chain = await this.common.categoryChain(categoryId);
    const qb = this.m.createQueryBuilder(AdPricingPlan, 'p').where('p.isActive = 1');
    if (format) qb.andWhere('p.format = :format', { format });
    if (placement) qb.andWhere('p.placement = :placement', { placement });
    qb.andWhere('(p.cityId IS NULL OR p.cityId = :cityId)', { cityId: company.cityId || '' });
    qb.andWhere('(p.countryId IS NULL OR p.countryId = :countryId)', { countryId: company.countryId || '' });
    qb.andWhere('(p.companyType IS NULL OR p.companyType = :ctype)', { ctype: company.typeCompany || '' });
    if (chain.length) qb.andWhere('(p.categoryId IS NULL OR p.categoryId IN (:...chain))', { chain });
    else qb.andWhere('p.categoryId IS NULL');
    const plans = await qb.getMany();
    const score = (p: AdPricingPlan) => (p.cityId ? 4 : 0) + (p.categoryId ? 2 : 0) + (p.companyType ? 1 : 0);
    return plans.sort((a, b) => score(b) - score(a) || a.position - b.position || Number(a.price) - Number(b.price));
  }

  async plans(query: AdPlansQueryDto, user: UserEntity, lang: string) {
    const company = await this.common.resolveCompany(user, lang);
    const data = await this.resolvePlans(company, query.format, query.placement, query.categoryId);
    return { message: this.common.t('ads.plans_list', lang), data };
  }

  // ============================================================
  // CONTRÔLES
  // ============================================================
  /**
   * ✅ Seuls les produits CONFORMES peuvent être sponsorisés :
   * produit de l'entreprise, publié, au moins une photo, et des variations actives si sa catégorie exige une taille / pointure.
   */
  private async checkProducts(productIds: string[], company: AdCompanyRow, lang: string) {
    const ids = [...new Set(productIds)];
    if (!ids.length) throw new BadRequestException(this.common.t('ads.products_required', lang));
    const products = await this.m.find(Product, {
      where: { id: In(ids) },
      relations: ['company', 'category', 'images'],
      select: { id: true, name: true, status: true, listingType: true, company: { id: true }, category: { id: true }, images: { id: true } } as any,
    });
    const problems: { productId: string; name?: string; reason: string }[] = [];
    const found = new Map(products.map((p) => [p.id, p] as [string, Product]));
    for (const id of ids) {
      const p: any = found.get(id);
      if (!p) {
        problems.push({ productId: id, reason: this.common.t('ads.product_not_found', lang) });
        continue;
      }
      if (p.company?.id !== company.id) problems.push({ productId: id, name: p.name, reason: this.common.t('ads.product_not_yours', lang) });
      else if (p.listingType !== ListingType.PRODUCT) problems.push({ productId: id, name: p.name, reason: this.common.t('ads.product_not_eligible', lang) });
      else if (p.status !== ProductStatus.PUBLISHED) problems.push({ productId: id, name: p.name, reason: this.common.t('ads.product_not_published', lang) });
      else if (!p.images?.length) problems.push({ productId: id, name: p.name, reason: this.common.t('ads.product_no_image', lang) });
    }
    // Taille / pointure obligatoire dans la catégorie → au moins une variation active
    const valid = ids.filter((id) => !problems.some((x) => x.productId === id));
    if (valid.length) {
      const rows: { id: string }[] = await this.common.dataSource.query(
        `SELECT p.id FROM products p
          JOIN category_attributes ca ON ca.categoryId = p.category_id AND ca.isRequired = 1
          JOIN attributes a ON a.id = ca.attributeId AND a.slug IN ('taille', 'pointure', 'taille-enfant', 'pointure-enfant')
          WHERE p.id IN (?)
            AND NOT EXISTS (SELECT 1 FROM product_variations v WHERE v.productId = p.id AND v.deletedAt IS NULL AND v.isActive = 1)
          GROUP BY p.id`,
        [valid],
      );
      for (const r of rows) {
        const p: any = found.get(r.id);
        problems.push({ productId: r.id, name: p?.name, reason: this.common.t('ads.product_no_sizes', lang) });
      }
    }
    if (problems.length) {
      throw new BadRequestException({ message: this.common.t('ads.products_not_compliant', lang), code: 'ADS_PRODUCTS_NOT_COMPLIANT', problems });
    }
    return ids;
  }

  private async checkBannerTarget(dto: { bannerTargetType?: AdBannerTarget; bannerTargetId?: string; bannerUrl?: string }, company: AdCompanyRow, lang: string) {
    const type = dto.bannerTargetType || AdBannerTarget.COMPANY;
    if (type === AdBannerTarget.URL) {
      if (!dto.bannerUrl) throw new BadRequestException(this.common.t('ads.banner_url_required', lang));
      return { bannerTargetType: type, bannerTargetId: null, bannerUrl: dto.bannerUrl };
    }
    if (type === AdBannerTarget.COMPANY) return { bannerTargetType: type, bannerTargetId: company.id, bannerUrl: null };
    if (!dto.bannerTargetId) throw new BadRequestException(this.common.t('ads.banner_target_required', lang));
    if (type === AdBannerTarget.PRODUCT) {
      const p: any = await this.m.findOne(Product, { where: { id: dto.bannerTargetId }, relations: ['company'], select: { id: true, company: { id: true } } as any });
      if (!p || p.company?.id !== company.id) throw new BadRequestException(this.common.t('ads.product_not_yours', lang));
    }
    if (type === AdBannerTarget.CATEGORY) {
      const c = await this.m.findOne(CategoryEntity, { where: { id: dto.bannerTargetId } });
      if (!c) throw new BadRequestException(this.common.t('ads.category_not_found', lang));
    }
    return { bannerTargetType: type, bannerTargetId: dto.bannerTargetId, bannerUrl: null };
  }

  private async uploadBanner(file: Express.Multer.File | undefined, lang: string): Promise<string | null> {
    if (!file) return null;
    if (!/^image\//.test(file.mimetype || '')) throw new BadRequestException(this.common.t('ads.banner_invalid_file', lang));
    const uploaded: any = await this.files.uploadFile(file, 'ads', 'banner');
    if (typeof uploaded?.data !== 'string') throw new BadRequestException(this.common.t('ads.banner_upload_failed', lang));
    return uploaded.data;
  }

  private async findOwned(id: string, user: UserEntity, lang: string) {
    const campaign = await this.m.findOne(AdCampaign, { where: { id } });
    // Les campagnes d'annonceurs externes se gèrent uniquement par /ads/admin/external-campaigns
    if (!campaign || campaign.source === 'EXTERNAL' || !campaign.companyId) throw new NotFoundException(this.common.t('ads.campaign_not_found', lang));
    if (!(await this.common.canManageCompany(user, campaign.companyId))) throw new ForbiddenException(this.common.t('ads.company_forbidden', lang));
    return campaign;
  }

  // ============================================================
  // CRÉER / MODIFIER
  // ============================================================
  async create(dto: CreateAdCampaignDto, file: Express.Multer.File | undefined, user: UserEntity, lang: string) {
    const company = await this.common.resolveCompany(user, lang);
    if (company.status !== CompanyStatus.VALIDATED) throw new BadRequestException(this.common.t('ads.company_not_validated', lang));
    if (!ALLOWED_PLACEMENTS[dto.format]?.includes(dto.placement)) throw new BadRequestException(this.common.t('ads.placement_not_allowed', lang));

    const plans = await this.resolvePlans(company, dto.format, dto.placement, dto.categoryId);
    const plan = plans.find((p) => p.id === dto.planId);
    if (!plan) throw new BadRequestException(this.common.t('ads.plan_not_available', lang));

    let productIds: string[] = [];
    if (dto.format === AdFormat.PRODUCT) {
      productIds = await this.checkProducts(dto.productIds || [], company, lang);
      if (productIds.length > plan.maxItems) throw new BadRequestException(this.common.t('ads.too_many_products', lang, { max: plan.maxItems }));
    }
    let banner: any = {};
    if (dto.format === AdFormat.BANNER) {
      if (!file) throw new BadRequestException(this.common.t('ads.banner_image_required', lang));
      banner = { ...(await this.checkBannerTarget(dto, company, lang)), bannerImage: await this.uploadBanner(file, lang) };
    }

    const campaign = await this.m.save(
      AdCampaign,
      this.m.create(AdCampaign, {
        reference: adsReference('ADS'),
        companyId: company.id,
        createdById: user.id,
        format: dto.format,
        placement: dto.placement,
        planId: plan.id,
        title: dto.title.trim(),
        cityId: dto.cityId || company.cityId || null,
        countryId: company.countryId || null,
        categoryId: dto.categoryId || null,
        keywords: dto.keywords?.trim() || null,
        priority: plan.priority || 1,
        status: AdCampaignStatus.DRAFT,
        ...banner,
      }),
    );
    if (productIds.length) {
      await this.m.save(AdCampaignItem, productIds.map((productId) => this.m.create(AdCampaignItem, { campaignId: campaign.id, productId })));
    }
    return { message: this.common.t('ads.campaign_created', lang), data: await this.detailData(campaign.id) };
  }

  async update(id: string, dto: UpdateAdCampaignDto, file: Express.Multer.File | undefined, user: UserEntity, lang: string) {
    const campaign = await this.findOwned(id, user, lang);
    if (!EDITABLE_STATUSES.includes(campaign.status)) throw new BadRequestException(this.common.t('ads.campaign_not_editable', lang));
    const company = await this.common.resolveCompany(user, lang, campaign.companyId ?? undefined);

    // Le format et le forfait ne changent plus une fois payé
    const paid = campaign.status !== AdCampaignStatus.DRAFT;
    if (dto.format && dto.format !== campaign.format) throw new BadRequestException(this.common.t('ads.format_locked', lang));
    if (!paid && dto.planId && dto.planId !== campaign.planId) {
      const plans = await this.resolvePlans(company, campaign.format, dto.placement || campaign.placement, dto.categoryId ?? campaign.categoryId);
      if (!plans.some((p) => p.id === dto.planId)) throw new BadRequestException(this.common.t('ads.plan_not_available', lang));
      campaign.planId = dto.planId;
      if (dto.placement) campaign.placement = dto.placement;
    }
    if (dto.title !== undefined) campaign.title = dto.title.trim();
    if (dto.categoryId !== undefined) campaign.categoryId = dto.categoryId || null;
    if (dto.keywords !== undefined) campaign.keywords = dto.keywords?.trim() || null;
    if (dto.cityId !== undefined) campaign.cityId = dto.cityId || company.cityId || null;

    if (campaign.format === AdFormat.PRODUCT && dto.productIds) {
      const ids = await this.checkProducts(dto.productIds, company, lang);
      const plan = await this.m.findOne(AdPricingPlan, { where: { id: campaign.planId! } });
      const max = Number((campaign.planSnapshot as any)?.maxItems || plan?.maxItems || 5);
      if (ids.length > max) throw new BadRequestException(this.common.t('ads.too_many_products', lang, { max }));
      await this.m.delete(AdCampaignItem, { campaignId: campaign.id });
      await this.m.save(AdCampaignItem, ids.map((productId) => this.m.create(AdCampaignItem, { campaignId: campaign.id, productId })));
    }
    if (campaign.format === AdFormat.BANNER) {
      if (dto.bannerTargetType || dto.bannerTargetId || dto.bannerUrl) Object.assign(campaign, await this.checkBannerTarget(dto, company, lang));
      if (file) campaign.bannerImage = await this.uploadBanner(file, lang);
    }

    // Une campagne refusée et corrigée repart en validation (sans nouveau paiement)
    if (campaign.status === AdCampaignStatus.REJECTED) {
      campaign.status = AdCampaignStatus.PENDING_REVIEW;
      campaign.rejectionReason = null;
    }
    await this.m.save(AdCampaign, campaign);
    return { message: this.common.t('ads.campaign_updated', lang), data: await this.detailData(campaign.id) };
  }

  /** Annuler une campagne pas encore payée */
  async cancel(id: string, user: UserEntity, lang: string) {
    const campaign = await this.findOwned(id, user, lang);
    if (campaign.status !== AdCampaignStatus.DRAFT) throw new BadRequestException(this.common.t('ads.only_draft_cancel', lang));
    await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.CANCELLED });
    return { message: this.common.t('ads.campaign_cancelled', lang) };
  }

  /** Pause (la durée payée continue de s'écouler) / reprise */
  async pause(id: string, user: UserEntity, lang: string) {
    const campaign = await this.findOwned(id, user, lang);
    if (campaign.status !== AdCampaignStatus.ACTIVE) throw new BadRequestException(this.common.t('ads.only_active_pause', lang));
    await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.PAUSED });
    this.serving.invalidate();
    return { message: this.common.t('ads.campaign_paused', lang) };
  }

  async resume(id: string, user: UserEntity, lang: string) {
    const campaign = await this.findOwned(id, user, lang);
    if (campaign.status !== AdCampaignStatus.PAUSED) throw new BadRequestException(this.common.t('ads.only_paused_resume', lang));
    if (campaign.endsAt && new Date(campaign.endsAt) <= new Date()) {
      await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.EXPIRED });
      throw new BadRequestException(this.common.t('ads.campaign_already_ended', lang));
    }
    await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.ACTIVE });
    this.serving.invalidate();
    return { message: this.common.t('ads.campaign_resumed', lang) };
  }

  // ============================================================
  // CONSULTER
  // ============================================================
  async mine(query: MyAdCampaignsQueryDto, user: UserEntity, lang: string) {
    const company = await this.common.resolveCompany(user, lang);
    const { page, limit, skip } = adsPage(query.page, query.limit);
    const qb = this.m.createQueryBuilder(AdCampaign, 'c').where('c.companyId = :cid', { cid: company.id });
    if (query.status) qb.andWhere('c.status = :s', { s: query.status });
    else qb.andWhere('c.status <> :cancelled', { cancelled: AdCampaignStatus.CANCELLED });
    if (query.format) qb.andWhere('c.format = :f', { f: query.format });
    const [items, total] = await qb.orderBy('c.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    return {
      message: this.common.t('ads.campaigns_list', lang),
      data: items.map((c) => this.withRates(c)),
      meta: { page, limit, total, hasMore: skip + items.length < total },
    };
  }

  async detail(id: string, user: UserEntity, lang: string) {
    await this.findOwned(id, user, lang);
    return { message: this.common.t('ads.campaign_detail', lang), data: await this.detailData(id) };
  }

  async detailData(id: string) {
    const campaign = await this.m.findOne(AdCampaign, { where: { id } });
    if (!campaign) return null;
    const items = await this.m.find(AdCampaignItem, { where: { campaignId: id } });
    const products = items.length
      ? await this.m.find(Product, { where: { id: In(items.map((i) => i.productId)) }, relations: ['images'], select: { id: true, name: true, slug: true, price: true, detail: true, images: { id: true, url: true } } as any })
      : [];
    const plan = campaign.planId ? await this.m.findOne(AdPricingPlan, { where: { id: campaign.planId } }) : null;
    const payments = await this.m.find(AdPayment, { where: { campaignId: id }, order: { createdAt: 'DESC' }, take: 10 });
    return { ...this.withRates(campaign), plan, products, payments };
  }

  /** Statistiques par jour (90 derniers jours) + totaux */
  async stats(id: string, user: UserEntity, lang: string) {
    const campaign = await this.findOwned(id, user, lang);
    const days = await this.m
      .createQueryBuilder(AdStatDaily, 's')
      .where('s.campaignId = :id', { id })
      .orderBy('s.day', 'DESC')
      .take(90)
      .getMany();
    return {
      message: this.common.t('ads.campaign_stats', lang),
      data: {
        campaignId: id,
        status: campaign.status,
        startsAt: campaign.startsAt,
        endsAt: campaign.endsAt,
        totals: this.rates(campaign.impressions, campaign.clicks),
        daily: days.reverse().map((d) => ({ day: d.day, ...this.rates(d.impressions, d.clicks) })),
      },
    };
  }

  private rates(impressions: number, clicks: number) {
    const i = Number(impressions) || 0;
    const c = Number(clicks) || 0;
    return { impressions: i, clicks: c, ctr: i ? Math.round((c / i) * 10000) / 100 : 0 };
  }

  private withRates(c: AdCampaign) {
    return { ...c, ctr: this.rates(c.impressions, c.clicks).ctr };
  }
}
