import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { RequisitionOfferStatus } from '../requisitions.enums';

const money = { to: (v: any) => v, from: (v: any) => (v === null || v === undefined ? null : Number(v)) };

export type RequisitionOfferLine = {
  itemId: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  /** (Ancien) fournisseur du carnet */
  supplierId?: string | null;
  supplierName?: string | null;
  /** 🏢 Entreprise fournisseur et 📦 produit de son catalogue (prix du catalogue) */
  supplierCompanyId?: string | null;
  productId?: string | null;
  variationId?: string | null;
  note?: string | null;
};

/** Offre (prix) envoyée au client pour sa réquisition — tout en USD */
@Entity('client_requisition_offers')
@Index('idx_creq_offers_req', ['requisitionId', 'status'])
export class ClientRequisitionOffer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  requisitionId: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  reference: string;

  @Column({ type: 'json' })
  lines: RequisitionOfferLine[];

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: money })
  itemsTotal: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: money })
  deliveryFee: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: money })
  serviceFee: number;

  /** Total à payer en entier (USD) */
  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: money })
  total: number;

  @Column({ type: 'int', nullable: true })
  deliveryDays?: number | null;

  @Column({ type: 'date', nullable: true })
  validUntil?: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note?: string | null;

  /** Devise de l'offre : celle des produits du catalogue (une seule devise par offre) */
  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  @Column({ type: 'varchar', length: 12, default: RequisitionOfferStatus.PROPOSED })
  status: RequisitionOfferStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  declineReason?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  decidedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
