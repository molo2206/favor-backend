import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AdPaymentMethod, AdPaymentStatus } from '../ads.enums';
import { decimalNumber } from './decimal.transformer';

/** Paiement d'une campagne (FPay, Mobile Money via Pawapay, ou manuel par un admin) */
@Entity('ad_payments')
@Index('idx_ad_payments_campaign', ['campaignId', 'status'])
export class AdPayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  reference: string;

  @Column({ type: 'varchar', length: 36 })
  campaignId: string;

  /** Entreprise de la plateforme (vide pour un annonceur externe) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  companyId: string | null;

  /** Annonceur externe (paiements des campagnes EXTERNAL) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  advertiserId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  userId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  planId?: string | null;

  @Column({ type: 'json', nullable: true })
  planSnapshot?: any;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalNumber })
  amount: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalNumber })
  transactionFee: number;

  @Column({ type: 'decimal', precision: 8, scale: 4, default: 0, transformer: decimalNumber })
  transactionFeeRate: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalNumber })
  totalAmount: number;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  @Column({ type: 'varchar', length: 20 })
  method: AdPaymentMethod;

  @Column({ type: 'varchar', length: 20, default: AdPaymentStatus.PENDING })
  status: AdPaymentStatus;

  @Column({ type: 'varchar', length: 60, nullable: true })
  provider?: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  externalId?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  transactionId?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  transactionReference?: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  failureReason?: string | null;

  /** Forfait déjà appliqué à la campagne (protège contre une double confirmation) */
  @Column({ type: 'boolean', default: false })
  applied: boolean;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  paidAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  validatedById?: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
