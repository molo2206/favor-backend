import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { SubscriptionPaymentStatus } from '../enums/subscription.enums';
import { CompanySubscriptionEntity } from './company-subscription.entity';

/**
 * 🧾 Paiement d'un abonnement (mobile money via Pawapay, ou F-Pay) — calqué sur le
 * paiement de commande : on garde la trace du moyen, du fournisseur, de la transaction.
 */
@Entity('subscription_payments')
@Index('idx_spay_company', ['companyId'])
@Index('idx_spay_subscription', ['subscriptionId'])
export class SubscriptionPaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  @Column({ type: 'varchar', length: 36 })
  subscriptionId: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'companyId' })
  company?: CompanyEntity;

  @ManyToOne(() => CompanySubscriptionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'subscriptionId' })
  subscription?: CompanySubscriptionEntity;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  amount: number;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  @Column({ type: 'enum', enum: PaymentMethod })
  method: PaymentMethod; // MOBILE_MONEY | FPAY

  @Column({ type: 'varchar', length: 40, nullable: true })
  provider: string | null; // ORANGE, MTN… (mobile money)

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'enum', enum: SubscriptionPaymentStatus, default: SubscriptionPaymentStatus.PENDING })
  status: SubscriptionPaymentStatus;

  @Column({ type: 'varchar', length: 100, nullable: true })
  transactionId: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  /** Période couverte par ce paiement */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  periodStart: Date | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  periodEnd: Date | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
