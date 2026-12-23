import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { UserEntity } from 'src/users/entities/user.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { AdCampaign } from '../entities/ad-campaign.entity';
import { AdPricingPlan } from '../entities/ad-pricing-plan.entity';
import { AdCampaignStatus, AdFormat, AdPlacement } from '../ads.enums';
import { AdminAdCampaignsQueryDto, CreateAdPlanDto, RejectAdCampaignDto, UpdateAdPlanDto } from '../dto/ads.dto';
import { AdsCommonService, adsAddDays, adsPage } from './ads-common.service';
import { AdsCampaignService } from './ads-campaign.service';
import { AdsServingService } from './ads-serving.service';

/** Administration de Favor Ads : forfaits, validation des campagnes, recettes */
@Injectable()
export class AdsAdminService {
  constructor(
    private readonly common: AdsCommonService,
    private readonly campaigns: AdsCampaignService,
    private readonly serving: AdsServingService,
  ) { }

  private get m() {
    return this.common.m;
  }

  // ============================================================
  // FORFAITS
  // ============================================================
  async listPlans(admin: UserEntity, lang: string, format?: AdFormat, placement?: AdPlacement) {
    this.common.assertAdmin(admin, lang);
    const qb = this.m.createQueryBuilder(AdPricingPlan, 'p');
    if (format) qb.andWhere('p.format = :format', { format });
    if (placement) qb.andWhere('p.placement = :placement', { placement });
    const data = await qb.orderBy('p.format', 'ASC').addOrderBy('p.placement', 'ASC').addOrderBy('p.position', 'ASC').addOrderBy('p.price', 'ASC').getMany();
    return { message: this.common.t('ads.plans_list', lang), data };
  }

  async createPlan(dto: CreateAdPlanDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const exists = await this.m.findOne(AdPricingPlan, { where: { code: dto.code } });
    if (exists) throw new BadRequestException(this.common.t('ads.plan_code_exists', lang, { code: dto.code }));
    const plan = await this.m.save(
      AdPricingPlan,
      this.m.create(AdPricingPlan, {
        ...dto,
        companyType: dto.companyType && dto.companyType.toUpperCase() !== 'ALL' ? dto.companyType.toUpperCase() : null,
        currency: dto.currency || 'USD',
        maxItems: dto.maxItems ?? 5,
        priority: dto.priority ?? 1,
        isActive: dto.isActive ?? true,
        position: dto.position ?? 0,
      }),
    );
    return { message: this.common.t('ads.plan_created', lang), data: plan };
  }

  async updatePlan(id: string, dto: UpdateAdPlanDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const plan = await this.m.findOne(AdPricingPlan, { where: { id } });
    if (!plan) throw new NotFoundException(this.common.t('ads.plan_not_found', lang));
    if (dto.code && dto.code !== plan.code) {
      const exists = await this.m.findOne(AdPricingPlan, { where: { code: dto.code } });
      if (exists) throw new BadRequestException(this.common.t('ads.plan_code_exists', lang, { code: dto.code }));
    }
    Object.assign(plan, dto);
    if (dto.companyType !== undefined) plan.companyType = dto.companyType && dto.companyType.toUpperCase() !== 'ALL' ? dto.companyType.toUpperCase() : null;
    await this.m.save(AdPricingPlan, plan);
    return { message: this.common.t('ads.plan_updated', lang), data: plan };
  }

  /** Désactivation (les campagnes déjà payées gardent leur copie du forfait) */
  async disablePlan(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const res = await this.m.update(AdPricingPlan, { id }, { isActive: false });
    if (!res.affected) throw new NotFoundException(this.common.t('ads.plan_not_found', lang));
    return { message: this.common.t('ads.plan_disabled', lang) };
  }

  // ============================================================
  // CAMPAGNES
  // ============================================================
  async list(query: AdminAdCampaignsQueryDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const { page, limit, skip } = adsPage(query.page, query.limit);
    const qb = this.m
      .createQueryBuilder(AdCampaign, 'c')
      .leftJoin(CompanyEntity, 'co', 'co.id = c.companyId')
      .leftJoin('ad_advertisers', 'adv', 'adv.id = c.advertiserId')
      .addSelect(['co.companyName', 'co.logo'])
      .addSelect('adv.name', 'adv_name');
    if ((query as any).source) qb.andWhere('c.source = :src', { src: String((query as any).source).toUpperCase() });
    if (query.status) qb.andWhere('c.status = :s', { s: query.status });
    if (query.format) qb.andWhere('c.format = :f', { f: query.format });
    if (query.companyId) qb.andWhere('c.companyId = :cid', { cid: query.companyId });
    if (query.cityId) qb.andWhere('c.cityId = :city', { city: query.cityId });
    const total = await qb.getCount();
    const { entities, raw } = await qb.orderBy('c.createdAt', 'DESC').skip(skip).take(limit).getRawAndEntities();
    const data = entities.map((c, i) => ({ ...c, companyName: raw[i]?.co_companyName ?? null, companyLogo: raw[i]?.co_logo ?? null, advertiserName: raw[i]?.adv_name ?? null }));
    return { message: this.common.t('ads.campaigns_list', lang), data, meta: { page, limit, total, hasMore: skip + data.length < total } };
  }

  async detail(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const data = await this.campaigns.detailData(id);
    if (!data) throw new NotFoundException(this.common.t('ads.campaign_not_found', lang));
    return { message: this.common.t('ads.campaign_detail', lang), data };
  }

  /** Valider : la campagne est diffusée tout de suite pour la durée payée */
  async approve(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.m.findOne(AdCampaign, { where: { id } });
    if (!c) throw new NotFoundException(this.common.t('ads.campaign_not_found', lang));
    if (c.status !== AdCampaignStatus.PENDING_REVIEW) throw new BadRequestException(this.common.t('ads.only_pending_approve', lang));
    const days = Number(c.pendingDays) || Number((c.planSnapshot as any)?.durationDays) || 7;
    const now = new Date();
    c.status = AdCampaignStatus.ACTIVE;
    c.startsAt = now;
    c.endsAt = adsAddDays(now, days);
    c.pendingDays = null;
    c.reviewedById = admin.id;
    c.reviewedAt = now;
    c.rejectionReason = null;
    c.reminderSent = false;
    await this.m.save(AdCampaign, c);
    this.serving.invalidate();
    void this.common.notify(c.createdById, 'approved', { title: c.title, date: c.endsAt.toISOString().slice(0, 10) }, { campaignId: c.id }, lang);
    return { message: this.common.t('ads.campaign_approved', lang), data: c };
  }

  /**
   * Refuser (avec un motif). La durée payée est conservée : l'entreprise corrige et la campagne
   * repart en validation sans nouveau paiement. Une campagne déjà diffusée garde les jours restants.
   */
  async reject(id: string, dto: RejectAdCampaignDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.m.findOne(AdCampaign, { where: { id } });
    if (!c) throw new NotFoundException(this.common.t('ads.campaign_not_found', lang));
    if ((c as any).source === 'EXTERNAL') throw new BadRequestException("Campagne d'annonceur externe : utilisez « arrêter » (/ads/admin/external-campaigns/:id/stop).");
    if (![AdCampaignStatus.PENDING_REVIEW, AdCampaignStatus.ACTIVE, AdCampaignStatus.PAUSED].includes(c.status)) {
      throw new BadRequestException(this.common.t('ads.cannot_reject', lang));
    }
    if (c.status !== AdCampaignStatus.PENDING_REVIEW && c.endsAt) {
      const remaining = Math.max(0, Math.ceil((new Date(c.endsAt).getTime() - Date.now()) / 86400000));
      c.pendingDays = remaining || null;
      c.endsAt = null;
    }
    c.status = AdCampaignStatus.REJECTED;
    c.rejectionReason = dto.reason.trim();
    c.reviewedById = admin.id;
    c.reviewedAt = new Date();
    await this.m.save(AdCampaign, c);
    this.serving.invalidate();
    void this.common.notify(c.createdById, 'rejected', { title: c.title, reason: c.rejectionReason }, { campaignId: c.id }, lang);
    return { message: this.common.t('ads.campaign_rejected', lang), data: c };
  }

  // ============================================================
  // RECETTES ET PERFORMANCE
  // ============================================================
  async summary(admin: UserEntity, lang: string, from?: string, to?: string) {
    this.common.assertAdmin(admin, lang);
    const start = from ? new Date(from) : new Date(Date.now() - 30 * 86400000);
    const end = to ? new Date(to) : new Date();
    const q = (sql: string, params: any[] = []) => this.common.dataSource.query(sql, params);

    const [revenue, byFormat, byStatus, top] = await Promise.all([
      q(
        `SELECT currency, COUNT(*) AS payments, SUM(amount) AS revenue
           FROM ad_payments WHERE status = 'SUCCESS' AND paidAt BETWEEN ? AND ?
          GROUP BY currency`,
        [start, end],
      ),
      q(
        `SELECT c.format, p.currency, COUNT(*) AS payments, SUM(p.amount) AS revenue
           FROM ad_payments p JOIN ad_campaigns c ON c.id = p.campaignId
          WHERE p.status = 'SUCCESS' AND p.paidAt BETWEEN ? AND ?
          GROUP BY c.format, p.currency`,
        [start, end],
      ),
      q(`SELECT status, COUNT(*) AS campaigns FROM ad_campaigns GROUP BY status`),
      q(
        `SELECT c.id, c.title, c.format, c.status, c.source, COALESCE(co.companyName, adv.name) AS companyName, c.impressions, c.clicks,
                ROUND(IF(c.impressions > 0, c.clicks * 100 / c.impressions, 0), 2) AS ctr
           FROM ad_campaigns c LEFT JOIN company co ON co.id = c.companyId LEFT JOIN ad_advertisers adv ON adv.id = c.advertiserId
          WHERE c.status IN ('ACTIVE', 'PAUSED', 'EXPIRED')
          ORDER BY c.clicks DESC LIMIT 10`,
      ),
    ]);
    return {
      message: this.common.t('ads.summary', lang),
      data: {
        period: { from: start, to: end },
        revenue: revenue.map((r: any) => ({ currency: r.currency, payments: Number(r.payments), revenue: Number(r.revenue) })),
        byFormat: byFormat.map((r: any) => ({ format: r.format, currency: r.currency, payments: Number(r.payments), revenue: Number(r.revenue) })),
        byStatus: byStatus.map((r: any) => ({ status: r.status, campaigns: Number(r.campaigns) })),
        topCampaigns: top.map((r: any) => ({ ...r, impressions: Number(r.impressions), clicks: Number(r.clicks), ctr: Number(r.ctr) })),
        pendingReview: Number(byStatus.find((r: any) => r.status === AdCampaignStatus.PENDING_REVIEW)?.campaigns || 0),
      },
    };
  }
}
