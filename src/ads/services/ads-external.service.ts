import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { UserEntity } from 'src/users/entities/user.entity';
import { FilesService } from 'src/files/files.service';
import { AdCampaign } from '../entities/ad-campaign.entity';
import { AdPayment } from '../entities/ad-payment.entity';
import { AdAdvertiser } from '../entities/ad-advertiser.entity';
import { AdBannerTarget, AdCampaignStatus, AdFormat, AdPaymentMethod, AdPaymentStatus, AdPlacement, AdSource } from '../ads.enums';
import {
  AdAdvertisersQueryDto, AddExternalPaymentDto, CreateAdAdvertiserDto, CreateExternalCampaignDto,
  ExternalCampaignsQueryDto, UpdateAdAdvertiserDto, UpdateExternalCampaignDto,
} from '../dto/ads-external.dto';
import { AdsCommonService, adsPage, adsReference } from './ads-common.service';
import { AdsServingService } from './ads-serving.service';

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * 📣 PUBLICITÉS EXTERNES : annonceurs qui ne sont pas des entreprises de la plateforme.
 * - l'admin crée l'annonceur, puis la campagne (bannière + lien vers son site, dates libres, montant du contrat) ;
 * - pas de forfait ni de validation : la campagne est diffusée entre ses dates de début et de fin ;
 * - le paiement est fait EN ENTIER (montant du contrat), enregistré à la main par l'admin (espèces, virement, Mobile Money) ;
 * - un lien de rapport sécurisé (vues, clics) peut être envoyé à l'annonceur.
 */
@Injectable()
export class AdsExternalService {
  constructor(
    private readonly common: AdsCommonService,
    private readonly files: FilesService,
    private readonly serving: AdsServingService,
  ) {}

  private get m() {
    return this.common.m;
  }

  // ============================================================
  // ANNONCEURS
  // ============================================================
  async listAdvertisers(q: AdAdvertisersQueryDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const qb = this.m.createQueryBuilder(AdAdvertiser, 'a');
    if (q.isActive !== undefined) qb.andWhere('a.isActive = :a', { a: q.isActive ? 1 : 0 });
    if (q.search?.trim()) qb.andWhere('(a.name LIKE :s OR a.contactName LIKE :s OR a.email LIKE :s OR a.phone LIKE :s)', { s: `%${q.search.trim()}%` });
    const list = await qb.orderBy('a.name', 'ASC').getMany();
    const counts: any[] = list.length
      ? await this.common.dataSource.query(
          `SELECT advertiserId, COUNT(*) AS campaigns, SUM(status IN ('ACTIVE','PAUSED')) AS running
             FROM ad_campaigns WHERE advertiserId IN (?) GROUP BY advertiserId`,
          [list.map((a) => a.id)],
        )
      : [];
    const byId = new Map(counts.map((c) => [String(c.advertiserId), c]));
    return {
      message: 'Annonceurs externes.',
      data: list.map((a) => ({ ...a, campaigns: Number(byId.get(a.id)?.campaigns || 0), running: Number(byId.get(a.id)?.running || 0) })),
    };
  }

  private async uploadImage(file: Express.Multer.File | undefined, folder: 'banner' | 'default'): Promise<string | null> {
    if (!file) return null;
    if (!/^image\//.test(file.mimetype || '')) throw new BadRequestException('Le fichier doit être une image.');
    const uploaded: any = await this.files.uploadFile(file, 'ads', folder);
    if (typeof uploaded?.data !== 'string') throw new BadRequestException("L'image n'a pas pu être enregistrée.");
    return uploaded.data;
  }

  async createAdvertiser(dto: CreateAdAdvertiserDto, logo: Express.Multer.File | undefined, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const saved = await this.m.save(
      AdAdvertiser,
      this.m.create(AdAdvertiser, {
        name: dto.name.trim(),
        contactName: dto.contactName?.trim() || null,
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim().toLowerCase() || null,
        website: dto.website?.trim() || null,
        sector: dto.sector?.trim() || null,
        notes: dto.notes?.trim() || null,
        isActive: dto.isActive ?? true,
        logo: await this.uploadImage(logo, 'default'),
        createdById: admin.id,
      }),
    );
    return { message: 'Annonceur enregistré.', data: saved };
  }

  private async findAdvertiser(id: string) {
    const a = await this.m.findOne(AdAdvertiser, { where: { id } });
    if (!a) throw new NotFoundException('Annonceur introuvable.');
    return a;
  }

  async updateAdvertiser(id: string, dto: UpdateAdAdvertiserDto, logo: Express.Multer.File | undefined, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const a = await this.findAdvertiser(id);
    for (const k of ['name', 'contactName', 'phone', 'website', 'sector', 'notes'] as const) {
      if (dto[k] !== undefined) (a as any)[k] = dto[k]?.trim() || (k === 'name' ? a.name : null);
    }
    if (dto.email !== undefined) a.email = dto.email?.trim().toLowerCase() || null;
    if (dto.isActive !== undefined) a.isActive = dto.isActive;
    const url = await this.uploadImage(logo, 'default');
    if (url) a.logo = url;
    return { message: 'Annonceur modifié.', data: await this.m.save(AdAdvertiser, a) };
  }

  /** Un annonceur qui a des campagnes est désactivé (jamais supprimé : l'historique est gardé) */
  async removeAdvertiser(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const a = await this.findAdvertiser(id);
    const used = await this.m.count(AdCampaign, { where: { advertiserId: id } });
    if (used) {
      await this.m.update(AdAdvertiser, { id }, { isActive: false });
      return { message: `Annonceur désactivé (${used} campagne(s) gardée(s) dans l'historique).`, data: { id, deactivated: true } };
    }
    await this.m.delete(AdAdvertiser, { id: a.id });
    return { message: 'Annonceur supprimé.', data: { id, deleted: true } };
  }

  // ============================================================
  // CAMPAGNES EXTERNES
  // ============================================================
  private async findExternal(id: string) {
    const c = await this.m.findOne(AdCampaign, { where: { id } });
    if (!c || c.source !== AdSource.EXTERNAL) throw new NotFoundException("Campagne d'annonceur externe introuvable.");
    return c;
  }

  private checkDates(start: Date, end: Date) {
    if (isNaN(start.getTime()) || isNaN(end.getTime())) throw new BadRequestException('Dates invalides.');
    if (end <= start) throw new BadRequestException('La date de fin doit être après la date de début.');
  }

  /** État lisible : programmée, en cours, en pause, terminée */
  private stateOf(c: AdCampaign): string {
    const now = Date.now();
    if (c.status === AdCampaignStatus.PAUSED) return 'PAUSED';
    if (c.status === AdCampaignStatus.EXPIRED || c.status === AdCampaignStatus.CANCELLED || (c.endsAt && new Date(c.endsAt).getTime() <= now)) return 'ENDED';
    if (c.startsAt && new Date(c.startsAt).getTime() > now) return 'SCHEDULED';
    return 'RUNNING';
  }

  private async paidOf(campaignIds: string[]): Promise<Map<string, number>> {
    if (!campaignIds.length) return new Map();
    const rows: any[] = await this.common.dataSource.query(
      `SELECT campaignId, SUM(amount) AS paid FROM ad_payments WHERE status = 'SUCCESS' AND campaignId IN (?) GROUP BY campaignId`,
      [campaignIds],
    );
    return new Map(rows.map((r) => [String(r.campaignId), r2(r.paid)]));
  }

  /** Paiement en entier : la campagne est payée ou non (pas de paiement partiel) */
  private money(c: AdCampaign, paid: number) {
    return { contractAmount: r2(c.contractAmount ?? 0), isPaid: paid > 0, currency: 'USD' };
  }

  async listCampaigns(q: ExternalCampaignsQueryDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const { page, limit, skip } = adsPage(q.page, q.limit);
    const qb = this.m
      .createQueryBuilder(AdCampaign, 'c')
      .leftJoin(AdAdvertiser, 'a', 'a.id = c.advertiserId')
      .addSelect(['a.name', 'a.logo'])
      .where('c.source = :src', { src: AdSource.EXTERNAL });
    if (q.advertiserId) qb.andWhere('c.advertiserId = :adv', { adv: q.advertiserId });
    if (q.status) qb.andWhere('c.status = :s', { s: q.status });
    if (q.search?.trim()) qb.andWhere('(c.title LIKE :t OR c.reference LIKE :t OR a.name LIKE :t)', { t: `%${q.search.trim()}%` });
    const total = await qb.getCount();
    const { entities, raw } = await qb.orderBy('c.startsAt', 'DESC').skip(skip).take(limit).getRawAndEntities();
    const paid = await this.paidOf(entities.map((c) => c.id));
    const data = entities.map((c, i) => ({
      ...c,
      advertiserName: raw[i]?.a_name ?? null,
      advertiserLogo: raw[i]?.a_logo ?? null,
      state: this.stateOf(c),
      ...this.money(c, paid.get(c.id) || 0),
      ctr: c.impressions ? Math.round((c.clicks / c.impressions) * 10000) / 100 : 0,
    }));
    return { message: 'Campagnes des annonceurs externes.', data, meta: { page, limit, total, hasMore: skip + data.length < total } };
  }

  /** ✅ Créer la campagne d'un annonceur externe (multipart : image dans le champ « banner ») */
  async createCampaign(dto: CreateExternalCampaignDto, file: Express.Multer.File | undefined, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const adv = await this.findAdvertiser(dto.advertiserId);
    if (!adv.isActive) throw new BadRequestException('Cet annonceur est désactivé.');
    if (!file) throw new BadRequestException("L'image de la bannière est obligatoire (champ « banner »).");
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    this.checkDates(startsAt, endsAt);
    if (endsAt.getTime() <= Date.now()) throw new BadRequestException('La date de fin est déjà passée.');
    const now = new Date();
    const saved = await this.m.save(
      AdCampaign,
      this.m.create(AdCampaign, {
        reference: adsReference('ADX'),
        source: AdSource.EXTERNAL,
        advertiserId: adv.id,
        companyId: null,
        createdById: admin.id,
        format: AdFormat.BANNER,
        placement: dto.placement as AdPlacement,
        planId: null,
        planSnapshot: null,
        title: dto.title.trim(),
        cityId: dto.cityId || null,
        countryId: dto.countryId || null,
        categoryId: dto.categoryId || null,
        keywords: null,
        bannerImage: await this.uploadImage(file, 'banner'),
        bannerTargetType: AdBannerTarget.URL,
        bannerTargetId: null,
        bannerUrl: dto.url.trim(),
        status: AdCampaignStatus.ACTIVE,
        priority: dto.priority ?? 1,
        startsAt,
        endsAt,
        contractAmount: dto.contractAmount ?? 0,
        reviewedById: admin.id,
        reviewedAt: now,
      } as any),
    );
    this.serving.invalidate();
    return { message: startsAt > now ? 'Campagne programmée.' : 'Campagne créée et diffusée.', data: { ...saved, state: this.stateOf(saved), ...this.money(saved, 0) } };
  }

  async updateCampaign(id: string, dto: UpdateExternalCampaignDto, file: Express.Multer.File | undefined, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    if (c.status === AdCampaignStatus.CANCELLED) throw new BadRequestException('Campagne annulée : elle ne peut plus être modifiée.');
    if (dto.title !== undefined) c.title = dto.title.trim() || c.title;
    if (dto.placement !== undefined) c.placement = dto.placement as AdPlacement;
    if (dto.url !== undefined) c.bannerUrl = dto.url.trim();
    if (dto.contractAmount !== undefined && r2(dto.contractAmount) !== r2(c.contractAmount ?? 0)) {
      const paidCount = await this.m.count(AdPayment, { where: { campaignId: c.id, status: AdPaymentStatus.SUCCESS } });
      if (paidCount) throw new BadRequestException('Campagne déjà payée : annulez le paiement avant de changer le montant du contrat.');
      c.contractAmount = dto.contractAmount;
    }
    if (dto.priority !== undefined) c.priority = dto.priority;
    if (dto.cityId !== undefined) c.cityId = dto.cityId || null;
    if (dto.countryId !== undefined) c.countryId = dto.countryId || null;
    if (dto.categoryId !== undefined) c.categoryId = dto.categoryId || null;
    if (dto.startsAt !== undefined) c.startsAt = new Date(dto.startsAt);
    if (dto.endsAt !== undefined) c.endsAt = new Date(dto.endsAt);
    this.checkDates(new Date(c.startsAt as any), new Date(c.endsAt as any));
    // Prolongée après la fin : de nouveau diffusée
    if (c.status === AdCampaignStatus.EXPIRED && c.endsAt && new Date(c.endsAt).getTime() > Date.now()) {
      c.status = AdCampaignStatus.ACTIVE;
      c.reminderSent = false;
    }
    const url = await this.uploadImage(file, 'banner');
    if (url) c.bannerImage = url;
    const saved = await this.m.save(AdCampaign, c);
    this.serving.invalidate();
    const paid = (await this.paidOf([c.id])).get(c.id) || 0;
    return { message: 'Campagne modifiée.', data: { ...saved, state: this.stateOf(saved), ...this.money(saved, paid) } };
  }

  async pause(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    if (c.status !== AdCampaignStatus.ACTIVE) throw new BadRequestException('Seule une campagne en cours ou programmée peut être mise en pause.');
    await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.PAUSED });
    this.serving.invalidate();
    return { message: 'Campagne en pause (la date de fin ne change pas).', data: { id, status: AdCampaignStatus.PAUSED } };
  }

  async resume(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    if (c.status !== AdCampaignStatus.PAUSED) throw new BadRequestException("Cette campagne n'est pas en pause.");
    if (c.endsAt && new Date(c.endsAt).getTime() <= Date.now()) {
      await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.EXPIRED });
      throw new BadRequestException('La date de fin est passée : prolongez la campagne (date de fin) pour la relancer.');
    }
    await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.ACTIVE });
    this.serving.invalidate();
    return { message: 'Campagne relancée.', data: { id, status: AdCampaignStatus.ACTIVE } };
  }

  /** Arrêter maintenant (fin anticipée) */
  async stop(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    if (c.status === AdCampaignStatus.EXPIRED) throw new BadRequestException('Cette campagne est déjà terminée.');
    const now = new Date();
    await this.m.update(AdCampaign, { id }, { status: AdCampaignStatus.EXPIRED, endsAt: now });
    this.serving.invalidate();
    return { message: 'Campagne arrêtée.', data: { id, status: AdCampaignStatus.EXPIRED, endsAt: now } };
  }

  async detail(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    const advertiser = c.advertiserId ? await this.m.findOne(AdAdvertiser, { where: { id: c.advertiserId } }) : null;
    const payments = await this.m.find(AdPayment, { where: { campaignId: id }, order: { paidAt: 'DESC', createdAt: 'DESC' } });
    const paid = payments.filter((p) => p.status === AdPaymentStatus.SUCCESS).reduce((s, p) => s + Number(p.amount || 0), 0);
    return {
      message: "Campagne d'annonceur externe.",
      data: {
        ...c,
        state: this.stateOf(c),
        advertiser,
        ...this.money(c, paid),
        payments,
        ctr: c.impressions ? Math.round((c.clicks / c.impressions) * 10000) / 100 : 0,
        reportUrl: c.reportToken ? this.reportUrl(c.reportToken) : null,
      },
    };
  }

  // ============================================================
  // PAIEMENTS (enregistrés par l'admin)
  // ============================================================
  async addPayment(id: string, dto: AddExternalPaymentDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    const contract = r2(c.contractAmount ?? 0);
    if (contract <= 0) throw new BadRequestException("Indiquez d'abord le montant du contrat de la campagne.");
    const already = await this.m.count(AdPayment, { where: { campaignId: c.id, status: AdPaymentStatus.SUCCESS } });
    if (already) throw new BadRequestException('Cette campagne est déjà payée.');
    // Paiement en entier : le montant est celui du contrat
    if (dto.amount !== undefined && r2(dto.amount) !== contract) {
      throw new BadRequestException(`Le paiement doit être fait en entier : ${contract} USD (montant du contrat).`);
    }
    const amount = contract;
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    if (isNaN(paidAt.getTime())) throw new BadRequestException('Date de paiement invalide.');
    const saved = await this.m.save(
      AdPayment,
      this.m.create(AdPayment, {
        reference: adsReference('ADXP'),
        campaignId: c.id,
        companyId: null,
        advertiserId: c.advertiserId ?? null,
        userId: admin.id,
        planId: null,
        planSnapshot: null,
        amount,
        transactionFee: 0,
        transactionFeeRate: 0,
        totalAmount: amount,
        currency: 'USD',
        method: AdPaymentMethod.MANUAL,
        status: AdPaymentStatus.SUCCESS,
        provider: dto.method,
        transactionReference: dto.reference?.trim() || null,
        applied: true,
        paidAt,
        validatedById: admin.id,
      } as any),
    );
    return { message: 'Paiement enregistré : campagne payée.', data: { payment: saved, ...this.money(c, amount) } };
  }

  /** Annuler un paiement saisi par erreur (gardé dans l'historique, marqué annulé) */
  async cancelPayment(id: string, paymentId: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    const p = await this.m.findOne(AdPayment, { where: { id: paymentId, campaignId: c.id } });
    if (!p) throw new NotFoundException('Paiement introuvable sur cette campagne.');
    if (p.status !== AdPaymentStatus.SUCCESS) throw new BadRequestException('Ce paiement est déjà annulé.');
    await this.m.update(AdPayment, { id: p.id }, { status: AdPaymentStatus.FAILED, failureReason: `Annulé par un administrateur (${admin.id})` });
    return { message: 'Paiement annulé : la campagne est de nouveau « non payée ».', data: { paymentId, ...this.money(c, 0) } };
  }

  // ============================================================
  // RAPPORT (vues, clics) + lien sécurisé pour l'annonceur
  // ============================================================
  private reportUrl(token: string) {
    const base = (process.env.ADS_REPORT_BASE_URL || 'https://api-prod.favorhelp.com/api/v1').replace(/\/+$/, '');
    return `${base}/ads/public/external-report/${token}`;
  }

  private async reportData(c: AdCampaign) {
    const days: any[] = await this.common.dataSource.query(
      'SELECT day, impressions, clicks FROM ad_stats_daily WHERE campaignId = ? ORDER BY day ASC',
      [c.id],
    );
    const daily = days.map((d) => {
      const i = Number(d.impressions || 0);
      const k = Number(d.clicks || 0);
      return { day: String(d.day instanceof Date ? d.day.toISOString().slice(0, 10) : d.day).slice(0, 10), impressions: i, clicks: k, ctr: i ? Math.round((k / i) * 10000) / 100 : 0 };
    });
    return {
      totals: { impressions: c.impressions, clicks: c.clicks, ctr: c.impressions ? Math.round((c.clicks / c.impressions) * 10000) / 100 : 0, days: daily.length },
      daily,
    };
  }

  async report(id: string, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    return { message: 'Rapport de la campagne.', data: { campaignId: c.id, title: c.title, state: this.stateOf(c), startsAt: c.startsAt, endsAt: c.endsAt, ...(await this.reportData(c)), reportUrl: c.reportToken ? this.reportUrl(c.reportToken) : null } };
  }

  /** Crée (ou renouvelle avec regenerate=true, l'ancien lien ne marche plus) le lien de rapport de l'annonceur */
  async reportLink(id: string, regenerate: boolean, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const c = await this.findExternal(id);
    let token = c.reportToken;
    if (!token || regenerate) {
      token = randomBytes(24).toString('hex');
      await this.m.update(AdCampaign, { id }, { reportToken: token });
    }
    return { message: 'Lien de rapport pour l’annonceur.', data: { reportUrl: this.reportUrl(token) } };
  }

  /** 🌍 Rapport public (sans compte), par le lien sécurisé : aucune information financière */
  async publicReport(token: string) {
    if (!token || token.length < 32) throw new NotFoundException('Rapport introuvable.');
    const c = await this.m.findOne(AdCampaign, { where: { reportToken: token } });
    if (!c || c.source !== AdSource.EXTERNAL) throw new NotFoundException('Rapport introuvable.');
    const adv = c.advertiserId ? await this.m.findOne(AdAdvertiser, { where: { id: c.advertiserId }, select: { id: true, name: true, logo: true } as any }) : null;
    return {
      message: 'Rapport de campagne.',
      data: {
        reference: c.reference,
        title: c.title,
        advertiser: adv ? { name: adv.name, logo: adv.logo ?? null } : null,
        placement: c.placement,
        bannerImage: c.bannerImage,
        url: c.bannerUrl,
        state: this.stateOf(c),
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        ...(await this.reportData(c)),
        generatedAt: new Date(),
      },
    };
  }
}
