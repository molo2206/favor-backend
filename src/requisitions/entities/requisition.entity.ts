import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { RequisitionChannel, RequisitionStatus } from '../requisitions.enums';

const money = { to: (v: any) => v, from: (v: any) => (v === null || v === undefined ? null : Number(v)) };

/** 🛒 Réquisition d'un client (plusieurs produits, sans lien avec la table des produits) */
@Entity('client_requisitions')
@Index('idx_creq_client', ['clientUserId', 'createdAt'])
@Index('idx_creq_status', ['status', 'createdAt'])
@Index('idx_creq_assigned', ['assignedToId', 'status'])
@Index('idx_creq_commercial', ['availableToCommercial', 'releasedToCommercialCompanyId'])
export class ClientRequisition {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  reference: string;

  /** Compte du client (vide si la demande vient d'un appel / WhatsApp d'une personne sans compte) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  clientUserId?: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  clientName?: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  clientPhone?: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  clientEmail?: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  title?: string | null;

  /** Ville / adresse de livraison (texte, Google Maps) */
  @Column({ type: 'varchar', length: 150, nullable: true })
  deliveryCity?: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  deliveryAddress?: string | null;

  /** Budget maximum (USD), facultatif */
  @Column({ type: 'decimal', precision: 14, scale: 2, nullable: true, transformer: money })
  budgetMax?: number | null;

  @Column({ type: 'date', nullable: true })
  neededBy?: string | null;

  @Column({ type: 'text', nullable: true })
  note?: string | null;

  @Column({ type: 'varchar', length: 15, default: RequisitionChannel.APP })
  channel: RequisitionChannel;

  @Column({ type: 'varchar', length: 15, default: RequisitionStatus.NEW })
  status: RequisitionStatus;

  /** 🎤 Demande envoyée en audio : le commercial doit la compléter (titre et articles) */
  @Column({ type: 'boolean', default: false })
  needsCompletion: boolean;

  /** Agent qui suit la demande */
  @Column({ type: 'varchar', length: 36, nullable: true })
  assignedToId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  acceptedOfferId?: string | null;

  /** Montant à payer en entier (USD) = total de l'offre acceptée */
  @Column({ type: 'decimal', precision: 14, scale: 2, nullable: true, transformer: money })
  amountDue?: number | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  paidAt?: Date | null;

  /** Livraison : commande ou shipment créé pour la demande (facultatif) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  linkedOrderId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  linkedShipmentId?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  deliveredAt?: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  closeReason?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  closedAt?: Date | null;

  // 📤 Disponibilisation au SERVICE COMMERCIAL d'une entreprise (comme les LTA au service client)
  @Column({ type: 'boolean', default: false })
  availableToCommercial: boolean;

  @Column({ type: 'varchar', length: 36, nullable: true })
  releasedToCommercialById?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  releasedToCommercialAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  releasedToCommercialCompanyId?: string | null;

  /** ✅ Fin du traitement validée par le service commercial : la réquisition passe en lecture seule */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  commercialClosedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  commercialClosedById?: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  commercialCloseNote?: string | null;

  /** Réquisition d'origine quand celle-ci a été renvoyée à partir d'une ancienne */
  @Column({ type: 'varchar', length: 36, nullable: true })
  sourceRequisitionId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
