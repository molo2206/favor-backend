import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { In, LessThan, Like, MoreThan } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { FpayService } from 'src/fpay/fpay.service';
import { PawapayService } from 'src/pawapay/pawapay.service';
import { PaymentAttemptType } from 'src/pawapay/entity/payment-attempt.entity';
import { UserPaymentMethodsService } from 'src/users/payment-methods/user-payment-methods.service';
import { ClientRequisition } from '../entities/requisition.entity';
import { ClientRequisitionPayment } from '../entities/requisition-payment.entity';
import { RequisitionPaymentMethod, RequisitionPaymentStatus, RequisitionStatus } from '../requisitions.enums';
import { ManualRequisitionPaymentDto, PayRequisitionDto } from '../dto/requisitions.dto';
import { RequisitionsCommonService, r2, reqReference } from './requisitions-common.service';
import { RequisitionsService } from './requisitions.service';

const PAWAPAY_SUCCESS = ['COMPLETED'];
const PAWAPAY_FAILED = ['REJECTED', 'FAILED', 'CANCELED', 'CANCELLED', 'EXPIRED'];
const PENDING_MAX_HOURS = 24;
const TIMEOUT_MARK = '[TIMEOUT]';

/**
 * 💳 Paiement d'une réquisition : EN ENTIER (total de l'offre acceptée), en USD.
 * Client : FPay ou Mobile Money (Pawapay, suivi automatique 24 h). Back-office : paiement manuel.
 */
@Injectable()
export class RequisitionsPaymentService {
  private readonly logger = new Logger('RequisitionsPayment');

  constructor(
    private readonly common: RequisitionsCommonService,
    private readonly requisitions: RequisitionsService,
    private readonly fpay: FpayService,
    private readonly pawapay: PawapayService,
    private readonly userPaymentMethods: UserPaymentMethodsService,
  ) {}

  private get m() {
    return this.common.m;
  }

  private payable(p: ClientRequisitionPayment) {
    return p.totalAmount != null ? Number(p.totalAmount) : Number(p.amount);
  }

  private assertPayable(r: ClientRequisition) {
    if (r.status === RequisitionStatus.PAID || r.status === RequisitionStatus.DELIVERED) throw new BadRequestException('Cette demande est déjà payée.');
    if (r.status !== RequisitionStatus.ACCEPTED || !r.acceptedOfferId || !(Number(r.amountDue) > 0)) {
      throw new BadRequestException("Acceptez d'abord une offre : le paiement se fait sur l'offre acceptée.");
    }
  }

  // ============================================================
  // CLIENT
  // ============================================================
  async pay(id: string, dto: PayRequisitionDto, user: UserEntity) {
    await this.userPaymentMethods.applyTo(dto as any, user.id, 'fr', { allowed: ['MOBILE_MONEY', 'FPAY'] });
    const r = await this.requisitions.loadForPayment(id, user);
    const settled = await this.settleLateDeposits(r.id);
    if (settled) return settled;
    this.assertPayable(r);
    if (![RequisitionPaymentMethod.FPAY, RequisitionPaymentMethod.MOBILE_MONEY].includes(dto.paymentMethod)) {
      throw new BadRequestException('Moyen de paiement non valide (FPAY ou MOBILE_MONEY).');
    }
    const amount = r2(r.amountDue);
    const fee = r2(dto.transactionFee ?? 0);
    const payment = await this.m.save(
      ClientRequisitionPayment,
      this.m.create(ClientRequisitionPayment, {
        reference: reqReference('PRQ'),
        requisitionId: r.id,
        offerId: r.acceptedOfferId,
        userId: user.id,
        amount,
        transactionFee: fee,
        totalAmount: r2(amount + fee),
        currency: 'USD',
        method: dto.paymentMethod,
        status: RequisitionPaymentStatus.PENDING,
        provider: dto.provider ?? null,
        phone: dto.phone ?? null,
      }),
    );
    const description = `Réquisition ${r.reference}`;
    if (dto.paymentMethod === RequisitionPaymentMethod.FPAY) return this.payFpay(payment, dto, user, description);
    return this.payMobileMoney(payment, dto, description);
  }

  private async payFpay(payment: ClientRequisitionPayment, dto: PayRequisitionDto, user: UserEntity, description: string) {
    if (!dto.access_token) {
      await this.fail(payment, 'Jeton FPay manquant (access_token).');
      throw new BadRequestException('Jeton FPay manquant (access_token).');
    }
    try {
      const res: any = await this.fpay.makePayment({ amount: this.payable(payment), currency: payment.currency, description, access_token: dto.access_token } as any, user);
      const tx = res?.data?.transaction;
      if (tx?.status === 'SUCCESS') return this.succeed(payment, { transactionId: tx.id ?? null, transactionReference: tx.reference ?? null });
      await this.fail(payment, res?.message || 'Paiement refusé.');
      throw new BadRequestException(res?.message || 'Paiement refusé.');
    } catch (e: any) {
      if (e instanceof BadRequestException) throw e;
      const msg = e?.response?.message || e?.message || 'Paiement refusé.';
      await this.fail(payment, String(msg));
      throw new BadRequestException(msg);
    }
  }

  private async payMobileMoney(payment: ClientRequisitionPayment, dto: PayRequisitionDto, description: string) {
    if (!dto.provider || !dto.phone) {
      await this.fail(payment, 'Opérateur et numéro Mobile Money obligatoires.');
      throw new BadRequestException('Opérateur (provider) et numéro (phone) Mobile Money obligatoires.');
    }
    let res: any;
    try {
      res = await this.pawapay.createDepositSimple(
        { amount: String(this.payable(payment)), currency: payment.currency, provider: dto.provider, phone: dto.phone.replace(/^\+/, '') },
        undefined,
        { type: PaymentAttemptType.REQUISITION, referenceId: payment.id, referenceLabel: payment.reference, userId: payment.userId ?? null, guard: false, lang: 'fr' } as any,
      );
    } catch (e: any) {
      const msg = e?.response?.data?.failureReason?.failureMessage || e?.message || 'Paiement refusé.';
      await this.fail(payment, String(msg));
      throw new BadRequestException(msg);
    }
    const depositId = res?.deposit?.depositId ?? res?.depositId ?? null;
    const status = String(res?.finalStatus?.data?.status || res?.status || '').toUpperCase();
    const failureMessage = res?.finalStatus?.data?.failureReason?.failureMessage || res?.failureReason?.failureMessage;
    await this.m.update(ClientRequisitionPayment, { id: payment.id }, { externalId: depositId });
    payment.externalId = depositId;
    if (PAWAPAY_SUCCESS.includes(status)) return this.succeed(payment, await this.fpayTrace(payment, description));
    if (PAWAPAY_FAILED.includes(status)) {
      const msg = failureMessage || res?.message || 'Paiement refusé.';
      await this.fail(payment, msg);
      throw new BadRequestException(msg);
    }
    const msg = "Paiement pas encore confirmé : validez-le sur votre téléphone. Nous le vérifions automatiquement.";
    await this.fail(payment, `${TIMEOUT_MARK} ${msg}`);
    throw new BadRequestException({ message: msg, code: 'PAYMENT_NOT_CONFIRMED', paymentId: payment.id });
  }

  private async fpayTrace(payment: ClientRequisitionPayment, description: string) {
    try {
      const r: any = await this.fpay.payWithMobileMoney(this.payable(payment), payment.currency, description, 'MOBILE_MONEY', undefined, 'fr');
      const tx = r?.data?.transaction;
      if (tx?.status === 'SUCCESS') return { transactionId: tx.id ?? null, transactionReference: tx.reference ?? null };
    } catch (e: any) {
      this.logger.warn(`Trace FPay Mobile Money ignorée: ${e?.message}`);
    }
    return {};
  }

  private async fail(payment: ClientRequisitionPayment, reason: string) {
    await this.m.update(ClientRequisitionPayment, { id: payment.id }, { status: RequisitionPaymentStatus.FAILED, failureReason: String(reason).slice(0, 500) });
  }

  /** Paiement réussi : la demande passe PAYÉE (une seule fois) */
  private async succeed(payment: ClientRequisitionPayment, extra: { transactionId?: string | null; transactionReference?: string | null }, staffId?: string | null) {
    await this.m.update(ClientRequisitionPayment, { id: payment.id }, { status: RequisitionPaymentStatus.SUCCESS, paidAt: payment.paidAt ?? new Date(), ...extra });
    const lock = await this.m
      .createQueryBuilder()
      .update(ClientRequisition)
      .set({ status: RequisitionStatus.PAID, paidAt: new Date() })
      .where('id = :id AND status = :s', { id: payment.requisitionId, s: RequisitionStatus.ACCEPTED })
      .execute();
    const r = await this.common.load(payment.requisitionId);
    if (lock.affected) {
      await this.common.event(r.id, 'PAID', `Paiement reçu : ${r2(payment.amount)} USD (${payment.method === 'MANUAL' ? `manuel, ${payment.provider}` : payment.method}).`, staffId ?? payment.userId ?? null);
      void this.common.notifyClient(r, 'Paiement reçu', `Le paiement de votre demande ${r.reference} (${r2(payment.amount)} USD) est confirmé. Nous préparons la livraison.`, 'paid');
      if (!staffId) void this.common.notifyCompany(r, 'Réquisition payée', `Le client a payé la réquisition ${r.reference} (${r2(payment.amount)} USD).`, 'paid');
    }
    return {
      message: 'Paiement confirmé.',
      data: { payment: await this.m.findOne(ClientRequisitionPayment, { where: { id: payment.id } }), requisition: { id: r.id, status: r.status, paidAt: r.paidAt } },
    };
  }

  async checkStatus(paymentId: string, user: UserEntity) {
    const payment = await this.m.findOne(ClientRequisitionPayment, { where: { id: paymentId } });
    if (!payment || payment.userId !== user.id) throw new NotFoundException('Paiement introuvable.');
    if (this.isTracked(payment)) await this.refreshPending(payment);
    const current = await this.m.findOne(ClientRequisitionPayment, { where: { id: paymentId } });
    if (current?.failureReason) current.failureReason = current.failureReason.replace(TIMEOUT_MARK, '').trim();
    const r = await this.common.load(payment.requisitionId);
    return { message: 'État du paiement.', data: { payment: current, requisition: { id: r.id, status: r.status, paidAt: r.paidAt } } };
  }

  private isTracked(p: ClientRequisitionPayment) {
    return p.status === RequisitionPaymentStatus.PENDING || (p.status === RequisitionPaymentStatus.FAILED && String(p.failureReason || '').startsWith(TIMEOUT_MARK));
  }

  private async settleLateDeposits(requisitionId: string) {
    const since = new Date(Date.now() - PENDING_MAX_HOURS * 3600000);
    const list = await this.m.find(ClientRequisitionPayment, {
      where: [
        { requisitionId, status: RequisitionPaymentStatus.PENDING, createdAt: MoreThan(since) },
        { requisitionId, status: RequisitionPaymentStatus.FAILED, failureReason: Like(`${TIMEOUT_MARK}%`), createdAt: MoreThan(since) },
      ],
      order: { createdAt: 'DESC' },
    });
    for (const p of list) {
      await this.refreshPending(p);
      const fresh = await this.m.findOne(ClientRequisitionPayment, { where: { id: p.id } });
      if (fresh?.status === RequisitionPaymentStatus.SUCCESS) {
        const r = await this.common.load(requisitionId);
        return { message: 'Paiement déjà confirmé.', data: { payment: fresh, requisition: { id: r.id, status: r.status, paidAt: r.paidAt } } };
      }
      await this.m.update(ClientRequisitionPayment, { id: p.id, status: In([RequisitionPaymentStatus.PENDING, RequisitionPaymentStatus.FAILED]) }, {
        status: RequisitionPaymentStatus.FAILED,
        failureReason: String(fresh?.failureReason || 'Paiement non confirmé.').replace(TIMEOUT_MARK, '').trim().slice(0, 500),
      });
    }
    return null;
  }

  private async refreshPending(payment: ClientRequisitionPayment) {
    const tooOld = Date.now() - new Date(payment.createdAt).getTime() > PENDING_MAX_HOURS * 3600000;
    const stop = (reason: string) =>
      this.m.update(ClientRequisitionPayment, { id: payment.id }, { status: RequisitionPaymentStatus.FAILED, failureReason: String(reason).replace(TIMEOUT_MARK, '').trim().slice(0, 500) });
    if (payment.method !== RequisitionPaymentMethod.MOBILE_MONEY || !payment.externalId) {
      if (tooOld || payment.status === RequisitionPaymentStatus.FAILED) await stop('Paiement expiré.');
      return;
    }
    try {
      const res: any = await this.pawapay.checkDepositStatus(payment.externalId);
      const data = Array.isArray(res) ? res[0] : res?.data ?? res;
      const status = String(data?.status || '').toUpperCase();
      if (PAWAPAY_SUCCESS.includes(status)) await this.succeed(payment, await this.fpayTrace(payment, `Réquisition — paiement ${payment.reference}`));
      else if (PAWAPAY_FAILED.includes(status)) await stop(data?.failureReason?.failureMessage || status);
      else if (tooOld) await stop('Paiement expiré.');
    } catch (e: any) {
      this.logger.warn(`Vérification Pawapay ${payment.reference}: ${e?.message}`);
    }
  }

  /** Dépôts Mobile Money non confirmés à temps : rattrapage toutes les 2 minutes pendant 24 h */
  @Cron('45 */2 * * * *')
  async sweepPending() {
    try {
      const since = new Date(Date.now() - PENDING_MAX_HOURS * 3600000 - 3600000);
      const list = await this.m.find(ClientRequisitionPayment, {
        where: [
          { status: RequisitionPaymentStatus.PENDING, createdAt: LessThan(new Date(Date.now() - 60000)) },
          { status: RequisitionPaymentStatus.FAILED, failureReason: Like(`${TIMEOUT_MARK}%`), createdAt: MoreThan(since) },
        ],
        take: 50,
        order: { createdAt: 'ASC' },
      });
      for (const p of list) await this.refreshPending(p);
    } catch (e: any) {
      this.logger.warn(`Suivi des paiements réquisitions : ${e?.message}`);
    }
  }

  // ============================================================
  // BACK-OFFICE : paiement manuel (en entier)
  // ============================================================
  async manual(id: string, dto: ManualRequisitionPaymentDto, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    this.assertPayable(r);
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    if (isNaN(paidAt.getTime())) throw new BadRequestException('Date de paiement invalide.');
    const amount = r2(r.amountDue);
    const payment = await this.m.save(
      ClientRequisitionPayment,
      this.m.create(ClientRequisitionPayment, {
        reference: reqReference('PRQ'),
        requisitionId: r.id,
        offerId: r.acceptedOfferId,
        userId: r.clientUserId ?? null,
        amount,
        transactionFee: 0,
        totalAmount: amount,
        currency: 'USD',
        method: RequisitionPaymentMethod.MANUAL,
        status: RequisitionPaymentStatus.PENDING,
        provider: dto.method,
        transactionReference: dto.reference?.trim() || null,
        paidAt,
        validatedById: staff.id,
      }),
    );
    return this.succeed(payment, { transactionReference: dto.reference?.trim() || null }, staff.id);
  }
}
