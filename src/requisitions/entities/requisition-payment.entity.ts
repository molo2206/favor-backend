import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { RequisitionPaymentMethod, RequisitionPaymentStatus } from '../requisitions.enums';

const money = { to: (v: any) => v, from: (v: any) => (v === null || v === undefined ? null : Number(v)) };

/** Paiement (en entier) d'une réquisition : FPay, Mobile Money ou manuel */
@Entity('client_requisition_payments')
@Index('idx_creq_pay_req', ['requisitionId', 'status'])
@Index('idx_creq_pay_status', ['status', 'createdAt'])
export class ClientRequisitionPayment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  reference: string;

  @Column({ type: 'varchar', length: 36 })
  requisitionId: string;

  @Column({ type: 'varchar', length: 36, nullable: true })
  offerId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  userId?: string | null;

  /** Montant de l'offre (USD) */
  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: money })
  amount: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: money })
  transactionFee: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: money })
  totalAmount: number;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  @Column({ type: 'varchar', length: 15 })
  method: RequisitionPaymentMethod;

  @Column({ type: 'varchar', length: 10, default: RequisitionPaymentStatus.PENDING })
  status: RequisitionPaymentStatus;

  /** Opérateur Mobile Money, ou mode du paiement manuel (CASH, BANK_TRANSFER…) */
  @Column({ type: 'varchar', length: 60, nullable: true })
  provider?: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone?: string | null;

  /** Dépôt Pawapay */
  @Column({ type: 'varchar', length: 100, nullable: true })
  externalId?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  transactionId?: string | null;

  /** Référence FPay ou n° de reçu / virement (manuel) */
  @Column({ type: 'varchar', length: 100, nullable: true })
  transactionReference?: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  failureReason?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  paidAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  validatedById?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
