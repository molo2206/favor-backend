import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { PawapayService } from 'src/pawapay/pawapay.service';
import { FpayService } from 'src/fpay/fpay.service';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity';
import { BackofficeModuleEntity } from './entities/backoffice-module.entity';
import { CompanySubscriptionEntity } from './entities/company-subscription.entity';
import { SubscriptionPlanEntity } from './entities/subscription-plan.entity';
import { SubscriptionService } from './subscription.service';
import { SubscribeDto } from './dto/subscription.dto';
import { BillingPeriod, SubscriptionPaymentStatus } from './enums/subscription.enums';

interface Prep {
  subscription: CompanySubscriptionEntity;
  plan: SubscriptionPlanEntity | null;
  alaCarteModules: BackofficeModuleEntity[];
  amount: number;
  currency: string;
  billingPeriod: BillingPeriod;
}

@Injectable()
export class SubscriptionPaymentService {
  private readonly logger = new Logger('SubscriptionPayment');

  constructor(
    @InjectRepository(SubscriptionPaymentEntity)
    private readonly payments: Repository<SubscriptionPaymentEntity>,
    private readonly pawapayService: PawapayService,
    private readonly fpayService: FpayService,
    private readonly subscriptionService: SubscriptionService,
  ) {}

  /**
   * Paye un abonnement avec le MÊME mécanisme que la commande :
   *   - MOBILE_MONEY → Pawapay (createDepositSimple), on attend COMPLETED
   *   - FPAY         → FpayService.makePayment (access_token), on attend SUCCESS
   */
  async pay(companyId: string, user: UserEntity, prep: Prep, dto: SubscribeDto) {
    const { subscription, plan, alaCarteModules, amount, currency, billingPeriod } = prep;

    const payment = await this.payments.save(this.payments.create({
      companyId,
      subscriptionId: subscription.id,
      amount,
      currency,
      method: dto.paymentMethod,
      provider: dto.provider || null,
      phone: dto.phone || null,
      status: SubscriptionPaymentStatus.PENDING,
    }));

    const description = `Abonnement ${plan?.name || 'modules'} – entreprise ${companyId}`;

    // Montant nul (ex. uniquement des modules gratuits) → activation directe
    if (!amount || amount <= 0) {
      await this.subscriptionService.activateSubscription(subscription, billingPeriod, alaCarteModules);
      return this.markPaid(payment, subscription, billingPeriod, null, null);
    }

    // ---- MOBILE MONEY (Pawapay) ----
    if (dto.paymentMethod === PaymentMethod.MOBILE_MONEY) {
      if (!dto.provider || !dto.phone) {
        throw new BadRequestException('provider et phone sont requis pour le paiement Mobile Money');
      }
      const pawapayData = {
        amount: amount.toString(),
        currency: currency || 'USD',
        provider: dto.provider,
        phone: dto.phone.trim(),
      };

      let pawapayResponse: any;
      try {
        pawapayResponse = await this.pawapayService.createDepositSimple(pawapayData);
      } catch (error: any) {
        this.logger.error(`Erreur Pawapay: ${error?.message}`);
        throw new BadRequestException(error?.message || 'Le paiement a échoué');
      }

      const depositStatus = pawapayResponse?.finalStatus?.data?.status;
      const failureReason = pawapayResponse?.finalStatus?.data?.failureReason;

      if (depositStatus === 'COMPLETED') {
        await this.subscriptionService.activateSubscription(subscription, billingPeriod, alaCarteModules);
        return this.markPaid(payment, subscription, billingPeriod, pawapayResponse?.depositId || null, dto.provider);
      }
      if (['REJECTED', 'FAILED', 'CANCELED', 'EXPIRED'].includes(depositStatus)) {
        payment.status = SubscriptionPaymentStatus.FAILED;
        await this.payments.save(payment);
        throw new BadRequestException(failureReason?.failureMessage || `Paiement ${depositStatus}`);
      }
      // ACCEPTED / PENDING / PROCESSING / WAITING / TIMEOUT → en attente
      this.logger.log(`Abonnement en attente de confirmation (${depositStatus})`);
      return { status: 'PENDING', paymentId: payment.id, subscriptionId: subscription.id, depositStatus };
    }

    // ---- F-PAY ----
    if (dto.paymentMethod === PaymentMethod.FPAY) {
      if (!dto.access_token) {
        throw new BadRequestException('access_token est requis pour le paiement F-Pay');
      }
      let fpayResponse: any;
      try {
        fpayResponse = await this.fpayService.makePayment(
          { amount, currency: currency || 'USD', description, access_token: dto.access_token } as any,
          user,
        );
      } catch (error: any) {
        this.logger.error(`Erreur F-Pay: ${error?.message}`);
        throw new BadRequestException(error?.message || 'Le paiement F-Pay a échoué');
      }

      if (fpayResponse?.data?.transaction?.status === 'SUCCESS') {
        await this.subscriptionService.activateSubscription(subscription, billingPeriod, alaCarteModules);
        return this.markPaid(
          payment, subscription, billingPeriod,
          fpayResponse.data.transaction.id, null, fpayResponse.data.transaction.reference,
        );
      }
      payment.status = SubscriptionPaymentStatus.FAILED;
      await this.payments.save(payment);
      throw new BadRequestException('Le paiement F-Pay a échoué');
    }

    throw new BadRequestException('Moyen de paiement non supporté pour l’abonnement (MOBILE_MONEY ou FPAY)');
  }

  private async markPaid(
    payment: SubscriptionPaymentEntity,
    subscription: CompanySubscriptionEntity,
    billingPeriod: BillingPeriod,
    transactionId: string | null,
    provider: string | null,
    reference: string | null = null,
  ) {
    payment.status = SubscriptionPaymentStatus.PAID;
    payment.transactionId = transactionId;
    payment.reference = reference;
    if (provider) payment.provider = provider;
    payment.periodStart = subscription.startAt;
    payment.periodEnd = subscription.endAt;
    await this.payments.save(payment);
    return {
      status: 'PAID',
      paymentId: payment.id,
      subscriptionId: subscription.id,
      startAt: subscription.startAt,
      endAt: subscription.endAt,
    };
  }

  listCompanyPayments(companyId: string) {
    return this.payments.find({ where: { companyId }, order: { createdAt: 'DESC' } });
  }
}
