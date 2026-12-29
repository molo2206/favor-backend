import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum ShipmentPaymentMethod {
  MANUAL = 'MANUAL',
  MOBILE_MONEY = 'MOBILE_MONEY',
}

export enum ShipmentPaymentStatus {
  SUCCESS = 'SUCCESS',
  CANCELLED = 'CANCELLED',
}

/** 💵 Versement (partiel ou final) sur l'expédition d'un shipment */
@Entity('shipment_payments')
@Index('idx_shp_pay_shipment', ['shipmentId', 'status'])
@Index('idx_shp_pay_status', ['status', 'createdAt'])
@Index('idx_shp_pay_branch', ['branchId'])
export class ShipmentPaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  reference: string;

  @Column({ type: 'varchar', length: 36 })
  shipmentId: string;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: number;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  /** MANUAL | MOBILE_MONEY */
  @Column({ type: 'varchar', length: 15 })
  method: string;

  /** Manuel : CASH, BANK, … ; Mobile Money : l'opérateur (M-Pesa, Orange Money, Airtel Money…) */
  @Column({ type: 'varchar', length: 60, nullable: true })
  provider?: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone?: string | null;

  /** Référence externe (reçu, bordereau, transaction) */
  @Column({ type: 'varchar', length: 100, nullable: true })
  transactionReference?: string | null;

  /** Preuve du paiement (capture d'écran du Mobile Money, photo du reçu) */
  @Column({ type: 'varchar', length: 500, nullable: true })
  proofUrl?: string | null;

  @Column({ type: 'varchar', length: 10, default: ShipmentPaymentStatus.SUCCESS })
  status: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  paidAt?: Date | null;

  /** 🏢 Branche où le montant a été payé (choisie par celui qui encaisse) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  branchId?: string | null;

  /** Nom de la branche (et sa ville) au moment du paiement : « Beni », « Cotonou »… */
  @Column({ type: 'varchar', length: 200, nullable: true })
  branchName?: string | null;

  /** Qui a encaissé */
  @Column({ type: 'varchar', length: 36, nullable: true })
  collectedById?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  cancelledAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  cancelledById?: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cancelReason?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
