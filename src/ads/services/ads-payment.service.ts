import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { In, LessThan, Like, MoreThan } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { FpayService } from 'src/fpay/fpay.service';
import { PawapayService } from 'src/pawapay/pawapay.service';
import { PaymentAttemptType } from 'src/pawapay/entity/payment-attempt.entity';
import { UserPaymentMethodsService } from 'src/users/payment-methods/user-payment-methods.service';
import { AdCampaign } from '../entities/ad-campaign.entity';
import { AdPayment } from '../entities/ad-payment.entity';
import { AdPricingPlan } from '../entities/ad-pricing-plan.entity';
import { AD_PAYABLE_STATUSES, AdCampaignStatus, AdPaymentMethod, AdPaymentStatus } from '../ads.enums';
import { ManualAdPaymentDto, PayAdCampaignDto } from '../dto/ads.dto';
import { AdsCommonService, adsReference } from './ads-common.service';
import { AdsCampaignService } from './ads-campaign.service';

const PAWAPAY_SUCCESS = ['COMPLETED'];
const PAWAPAY_FAILED = ['REJECTED', 'FAILED', 'CANCELED', 'CANCELLED', 'EXPIRED'];
/** Un dépôt Mobile Money non confirmé reste suivi pendant ce délai */
const PENDING_MAX_HOURS = 24;
/** Marque d'un dépôt non confirmé à temps : paiement échoué, mais encore suivi 24 h */
const TIMEOUT_MARK = '[TIMEOUT]';

/**
 * Paiement d'une campagne publicitaire (forfait de durée) avec les canaux déjà en place :
 * FPay (jeton du client) ou Mobile Money (Pawapay, puis trace FPay), comme les annonces.
 * Après paiement, la campagne passe en validation (un admin la met en ligne).
 */
@Injectable()
export class AdsPaymentService {
  private readonly logger = new Logger(AdsPaymentService.name);

  constructor(
    private readonly common: AdsCommonService,
    private readonly campaigns: AdsCampaignService,
    private readonly fpay: FpayService,
    private readonly pawapay: PawapayService,
    private readonly userPaymentMethods: UserPaymentMethodsService,
  ) { }

  private get m() {
    return this.common.m;
  }

  private payable(p: AdPayment): number {
    return p.totalAmount != null ? Number(p.totalAmount) : Number(p.amount);
  }

  private snapshot(plan: AdPricingPlan) {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      format: plan.format,
      placement: plan.placement,
      durationDays: plan.durationDays,
      price: Number(plan.price),
      currency: plan.currency,
      maxItems: plan.maxItems,
      priority: plan.priority,
      cityId: plan.cityId ?? null,
      countryId: plan.countryId ?? null,
      categoryId: plan.categoryId ?? null,
      companyType: plan.companyType ?? null,
    };
  }

  // ============================================================
  // PAYER
  // ============================================================
  async pay(campaignId: string, dto: PayAdCampaignDto, user: UserEntity, lang: string) {
    await this.userPaymentMethods.applyTo(dto as any, user.id, lang, { allowed: ['MOBILE_MONEY', 'FPAY'] });
    const campaign = await this.m.findOne(AdCampaign, { where: { id: campaignId } });
    if (!campaign) throw new NotFoundException(this.common.t('ads.campaign_not_found', lang));
    if (campaign.source === 'EXTERNAL' || !campaign.companyId) throw new BadRequestException(this.common.t('ads.not_payable', lang, { status: campaign.status }));
    if (!(await this.common.canManageCompany(user, campaign.companyId))) throw new ForbiddenException(this.common.t('ads.company_forbidden', lang));
    if (!AD_PAYABLE_STATUSES.includes(campaign.status)) throw new BadRequestException(this.common.t('ads.not_payable', lang, { status: campaign.status }));

    // Un ancien dépôt validé entre-temps : pas de double paiement
    const settled = await this.settleLateDeposits(campaignId, lang);
    if (settled) return settled;

    // Le forfait doit toujours être proposé à cette entreprise
    const company = await this.common.resolveCompany(user, lang, campaign.companyId ?? undefined);
    const plans = await this.campaigns.resolvePlans(company, campaign.format, campaign.placement, campaign.categoryId);
    const plan = plans.find((p) => p.id === campaign.planId);
    if (!plan) throw new BadRequestException(this.common.t('ads.plan_not_available', lang));

    const amount = Number(plan.price);
    const isFree = amount <= 0;
    const method = isFree ? AdPaymentMethod.MANUAL : dto.paymentMethod;
    if (!isFree && ![AdPaymentMethod.FPAY, AdPaymentMethod.MOBILE_MONEY].includes(method)) {
      throw new BadRequestException(this.common.t('ads.invalid_payment_method', lang));
    }
    const transactionFee = isFree ? 0 : Number(dto.transactionFee || 0);
    const payment = await this.m.save(
      AdPayment,
      this.m.create(AdPayment, {
        reference: adsReference('PAD'),
        campaignId,
        companyId: campaign.companyId,
        userId: user.id,
        planId: plan.id,
        planSnapshot: this.snapshot(plan),
        amount,
        transactionFee,
        transactionFeeRate: isFree ? 0 : Number(dto.appliedFeeRate || 0),
        totalAmount: Math.round((amount + transactionFee) * 100) / 100,
        currency: dto.currency || plan.currency,
        method,
        status: AdPaymentStatus.PENDING,
        provider: dto.provider ?? null,
        phone: dto.phone ?? null,
        transactionReference: isFree ? 'FREE' : null,
      }),
    );
    const description = `Publicité « ${campaign.title.slice(0, 60)} » — ${plan.name}`;

    if (isFree) return this.succeed(payment, lang, {});
    if (method === AdPaymentMethod.FPAY) return this.payFpay(payment, dto, user, description, lang);
    return this.payMobileMoney(payment, dto, description, lang);
  }

  private async payFpay(payment: AdPayment, dto: PayAdCampaignDto, user: UserEntity, description: string, lang: string) {
    if (!dto.access_token) {
      await this.fail(payment, this.common.t('ads.fpay_token_required', lang), lang, false);
      throw new BadRequestException(this.common.t('ads.fpay_token_required', lang));
    }
    try {
      const res: any = await this.fpay.makePayment(
        { amount: this.payable(payment), currency: payment.currency, description, access_token: dto.access_token } as any,
        user,
      );
      const tx = res?.data?.transaction;
      if (tx?.status === 'SUCCESS') return this.succeed(payment, lang, { transactionId: tx.id ?? null, transactionReference: tx.reference ?? null });
      await this.fail(payment, res?.message || this.common.t('ads.payment_failed', lang), lang);
      throw new BadRequestException(res?.message || this.common.t('ads.payment_failed', lang));
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      const msg = e?.response?.message || e?.message || this.common.t('ads.payment_failed', lang);
      await this.fail(payment, String(msg), lang);
      throw new BadRequestException(msg);
    }
  }

  private async payMobileMoney(payment: AdPayment, dto: PayAdCampaignDto, description: string, lang: string) {
    if (!dto.provider || !dto.phone) {
      await this.fail(payment, this.common.t('ads.mobile_money_required', lang), lang, false);
      throw new BadRequestException(this.common.t('ads.mobile_money_required', lang));
    }
    let res: any;
    try {
      res = await this.pawapay.createDepositSimple(
        { amount: String(this.payable(payment)), currency: payment.currency, provider: dto.provider, phone: dto.phone.replace(/^\+/, '') },
        undefined,
        { type: PaymentAttemptType.ADS, referenceId: payment.id, referenceLabel: payment.reference, userId: payment.userId ?? null, guard: false, lang },
      );
    } catch (e: any) {
      const msg = e?.response?.data?.failureReason?.failureMessage || e?.message || this.common.t('ads.payment_failed', lang);
      await this.fail(payment, String(msg), lang);
      throw new BadRequestException(msg);
    }
    const depositId = res?.deposit?.depositId ?? res?.depositId ?? null;
    const status = String(res?.finalStatus?.data?.status || res?.status || '').toUpperCase();
    const failureMessage = res?.finalStatus?.data?.failureReason?.failureMessage || res?.failureReason?.failureMessage;
    await this.m.update(AdPayment, { id: payment.id }, { externalId: depositId });
    payment.externalId = depositId;

    if (PAWAPAY_SUCCESS.includes(status)) return this.succeed(payment, lang, await this.fpayTrace(payment, description, lang));
    if (PAWAPAY_FAILED.includes(status)) {
      const msg = failureMessage || res?.message || this.common.t('ads.payment_failed', lang);
      await this.fail(payment, msg, lang);
      throw new BadRequestException(msg);
    }
    // Non confirmé à temps : échec immédiat (la campagne reste en brouillon), mais le dépôt reste suivi 24 h
    const msg = this.common.t('ads.payment_not_confirmed', lang);
    await this.fail(payment, `${TIMEOUT_MARK} ${msg}`, lang, false);
    throw new BadRequestException({ message: msg, code: 'PAYMENT_NOT_CONFIRMED', paymentId: payment.id });
  }

  /** Trace du paiement Mobile Money côté FPay (comme commandes, colis et annonces) — n'échoue jamais */
  private async fpayTrace(payment: AdPayment, description: string, lang: string) {
    try {
      const r: any = await this.fpay.payWithMobileMoney(this.payable(payment), payment.currency, description, 'MOBILE_MONEY', undefined, lang);
      const tx = r?.data?.transaction;
      if (tx?.status === 'SUCCESS') return { transactionId: tx.id ?? null, transactionReference: tx.reference ?? null };
    } catch (e: any) {
      this.logger.warn(`Trace FPay Mobile Money ignorée: ${e?.message}`);
    }
    return {};
  }

  private async fail(payment: AdPayment, reason: string, lang: string, notify = true) {
    await this.m.update(AdPayment, { id: payment.id }, { status: AdPaymentStatus.FAILED, failureReason: String(reason).slice(0, 500) });
    if (notify) {
      const c = await this.m.findOne(AdCampaign, { where: { id: payment.campaignId }, select: ['id', 'title', 'createdById'] });
      await this.common.notify(c?.createdById || payment.userId, 'payment_failed', { title: c?.title ?? '' }, { campaignId: payment.campaignId, paymentId: payment.id }, lang);
    }
  }

  private async succeed(payment: AdPayment, lang: string, extra: { transactionId?: string | null; transactionReference?: string | null }) {
    await this.m.update(AdPayment, { id: payment.id }, { status: AdPaymentStatus.SUCCESS, paidAt: new Date(), ...extra });
    const campaign = await this.applyPlan(payment.id, lang);
    return {
      message: this.common.t('ads.paid_pending_review', lang),
      data: { payment: await this.m.findOne(AdPayment, { where: { id: payment.id } }), campaign },
    };
  }

  /** Applique le forfait payé UNE SEULE FOIS : la campagne passe en validation, la durée démarre à la validation */
  async applyPlan(paymentId: string, lang: string): Promise<AdCampaign | null> {
    return this.common.dataSource.transaction(async (m) => {
      const lock = await m
        .createQueryBuilder()
        .update(AdPayment)
        .set({ applied: true })
        .where('id = :id AND applied = 0 AND status = :s', { id: paymentId, s: AdPaymentStatus.SUCCESS })
        .execute();
      const payment = await m.findOne(AdPayment, { where: { id: paymentId } });
      if (!payment) return null;
      const campaign = await m.findOne(AdCampaign, { where: { id: payment.campaignId } });
      if (!lock.affected || !campaign) return campaign ?? null;

      const snap: any = payment.planSnapshot || {};
      campaign.planSnapshot = snap;
      campaign.priority = Number(snap.priority) || campaign.priority || 1;
      campaign.pendingDays = (campaign.pendingDays || 0) + (Number(snap.durationDays) || 7);
      if ([AdCampaignStatus.DRAFT, AdCampaignStatus.REJECTED].includes(campaign.status)) campaign.status = AdCampaignStatus.PENDING_REVIEW;
      await m.save(AdCampaign, campaign);
      void this.common.notify(campaign.createdById, 'pending_review', { title: campaign.title }, { campaignId: campaign.id }, lang);
      return campaign;
    });
  }

  // ============================================================
  // SUIVI DES PAIEMENTS MOBILE MONEY
  // ============================================================
  async checkStatus(paymentId: string, user: UserEntity, lang: string) {
    const payment = await this.m.findOne(AdPayment, { where: { id: paymentId } });
    if (!payment || (payment.userId !== user.id && !this.common.isAdmin(user) && !(payment.companyId && (await this.common.canManageCompany(user, payment.companyId))))) {
      throw new NotFoundException(this.common.t('ads.payment_not_found', lang));
    }
    if (this.isTracked(payment)) await this.refreshPending(payment, lang);
    const current = await this.m.findOne(AdPayment, { where: { id: paymentId } });
    if (current?.failureReason) current.failureReason = current.failureReason.replace(TIMEOUT_MARK, '').trim();
    return {
      message: this.common.t('ads.payment_status', lang),
      data: { payment: current, campaign: await this.m.findOne(AdCampaign, { where: { id: payment.campaignId } }) },
    };
  }

  private isTracked(p: AdPayment): boolean {
    return p.status === AdPaymentStatus.PENDING || (p.status === AdPaymentStatus.FAILED && String(p.failureReason || '').startsWith(TIMEOUT_MARK));
  }

  private async settleLateDeposits(campaignId: string, lang: string) {
    const since = new Date(Date.now() - PENDING_MAX_HOURS * 3600000);
    const list = await this.m.find(AdPayment, {
      where: [
        { campaignId, status: AdPaymentStatus.PENDING, createdAt: MoreThan(since) },
        { campaignId, status: AdPaymentStatus.FAILED, failureReason: Like(`${TIMEOUT_MARK}%`), createdAt: MoreThan(since) },
      ],
      order: { createdAt: 'DESC' },
    });
    for (const p of list) {
      await this.refreshPending(p, lang);
      const fresh = await this.m.findOne(AdPayment, { where: { id: p.id } });
      if (fresh?.status === AdPaymentStatus.SUCCESS) {
        return { message: this.common.t('ads.paid_pending_review', lang), data: { payment: fresh, campaign: await this.m.findOne(AdCampaign, { where: { id: campaignId } }) } };
      }
      await this.m.update(AdPayment, { id: p.id, status: In([AdPaymentStatus.PENDING, AdPaymentStatus.FAILED]) }, {
        status: AdPaymentStatus.FAILED,
        failureReason: String(fresh?.failureReason || this.common.t('ads.payment_not_confirmed', lang)).replace(TIMEOUT_MARK, '').trim().slice(0, 500),
      });
    }
    return null;
  }

  private async refreshPending(payment: AdPayment, lang = 'fr') {
    const tooOld = Date.now() - new Date(payment.createdAt).getTime() > PENDING_MAX_HOURS * 3600000;
    const late = payment.status === AdPaymentStatus.FAILED;
    const stopTracking = (reason: string) =>
      late
        ? this.m.update(AdPayment, { id: payment.id }, { failureReason: String(reason).replace(TIMEOUT_MARK, '').trim().slice(0, 500) })
        : this.fail(payment, reason, lang);

    if (payment.method !== AdPaymentMethod.MOBILE_MONEY || !payment.externalId) {
      if (tooOld || late) await stopTracking(this.common.t('ads.payment_expired', lang));
      return;
    }
    try {
      const res: any = await this.pawapay.checkDepositStatus(payment.externalId);
      const data = Array.isArray(res) ? res[0] : res?.data ?? res;
      const status = String(data?.status || '').toUpperCase();
      if (PAWAPAY_SUCCESS.includes(status)) {
        const trace = await this.fpayTrace(payment, `Publicité — paiement ${payment.reference}`, lang);
        await this.succeed(payment, lang, trace);
      } else if (PAWAPAY_FAILED.includes(status)) {
        await stopTracking(data?.failureReason?.failureMessage || status);
      } else if (tooOld) {
        await stopTracking(this.common.t('ads.payment_expired', lang));
      }
    } catch (e: any) {
      this.logger.warn(`Vérification Pawapay ${payment.reference}: ${e?.message}`);
    }
  }

  /** Dépôts non confirmés à temps : rattrapage toutes les 2 minutes pendant 24 h */
  @Cron('30 */2 * * * *')
  async sweepPending() {
    try {
      const since = new Date(Date.now() - PENDING_MAX_HOURS * 3600000 - 3600000);
      const list = await this.m.find(AdPayment, {
        where: [
          { status: AdPaymentStatus.PENDING, createdAt: LessThan(new Date(Date.now() - 60000)) },
          { status: AdPaymentStatus.FAILED, failureReason: Like(`${TIMEOUT_MARK}%`), createdAt: MoreThan(since) },
        ],
        take: 50,
        order: { createdAt: 'ASC' },
      });
      for (const p of list) await this.refreshPending(p);
    } catch (e: any) {
      this.logger.warn(`Suivi des paiements publicité : ${e?.message}`);
    }
  }

  // ============================================================
  // ADMINISTRATION
  // ============================================================
  /** Paiement reçu hors application (espèces, agence) : l'admin applique le forfait de la campagne */
  async manualPayment(campaignId: string, dto: ManualAdPaymentDto, admin: UserEntity, lang: string) {
    this.common.assertAdmin(admin, lang);
    const campaign = await this.m.findOne(AdCampaign, { where: { id: campaignId } });
    if (!campaign) throw new NotFoundException(this.common.t('ads.campaign_not_found', lang));
    if (!AD_PAYABLE_STATUSES.includes(campaign.status)) throw new BadRequestException(this.common.t('ads.not_payable', lang, { status: campaign.status }));
    const plan = campaign.planId ? await this.m.findOne(AdPricingPlan, { where: { id: campaign.planId } }) : null;
    if (!plan) throw new NotFoundException(this.common.t('ads.plan_not_found', lang));
    const payment = await this.m.save(
      AdPayment,
      this.m.create(AdPayment, {
        reference: adsReference('PAD'),
        campaignId,
        companyId: campaign.companyId,
        userId: campaign.createdById ?? null,
        planId: plan.id,
        planSnapshot: this.snapshot(plan),
        amount: Number(plan.price),
        transactionFee: 0,
        transactionFeeRate: 0,
        totalAmount: Number(plan.price),
        currency: plan.currency,
        method: AdPaymentMethod.MANUAL,
        status: AdPaymentStatus.PENDING,
        transactionReference: dto.reference ?? null,
        validatedById: admin.id,
      }),
    );
    return this.succeed(payment, lang, {});
  }
}
