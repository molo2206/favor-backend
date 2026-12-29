import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Catégories de sorties : le système choisit le compte, la personne qui saisit n'a pas à le connaître */
export enum AccOutflowCategory {
  VENDOR_PAYMENT = 'VENDOR_PAYMENT',
  TRANSPORT_PAYMENT = 'TRANSPORT_PAYMENT',
  SALARIES = 'SALARIES',
  RENT = 'RENT',
  FUEL_TRANSPORT = 'FUEL_TRANSPORT',
  TELECOM = 'TELECOM',
  SUPPLIES = 'SUPPLIES',
  OTHER = 'OTHER',
}

/** 💰 D'où vient l'argent de la sortie : une des entrées de Favor */
export enum AccOutflowFunding {
  ORDER = 'ORDER',
  SHIPMENT = 'SHIPMENT',
  RIDE = 'RIDE',
  TECH_CONTROL = 'TECH_CONTROL',
  AD = 'AD',
  CLASSIFIED = 'CLASSIFIED',
  SUBSCRIPTION = 'SUBSCRIPTION',
}

/** Libellé de chaque entrée, et son activité (la même que sur les écritures de gains) */
export const OUTFLOW_FUNDING: Record<AccOutflowFunding, { label: string; accounts: string; activity: string }> = {
  ORDER: { label: 'Commandes (frais de livraison)', accounts: '7066', activity: 'BOUTIQUE' },
  SHIPMENT: { label: "Shipments (frais d'expédition, de ramassage et de livraison)", accounts: '7067, 7069, 7066', activity: 'LOGISTIQUE' },
  RIDE: { label: 'Courses taxi (commission)', accounts: '7061', activity: 'TAXI' },
  TECH_CONTROL: { label: 'Contrôles techniques', accounts: '7065', activity: 'CONTROLE_TECHNIQUE' },
  AD: { label: 'Publicités', accounts: '7062', activity: 'PUBLICITE' },
  CLASSIFIED: { label: 'Annonces', accounts: '7060', activity: 'ANNONCE' },
  SUBSCRIPTION: { label: 'Abonnements', accounts: '7063', activity: 'ABONNEMENT' },
};

export enum AccOutflowStatus {
  DRAFT = 'DRAFT',
  VALIDATED = 'VALIDATED',
  CANCELLED = 'CANCELLED',
}

/** D'où sort l'argent */
export enum AccOutflowTreasury {
  CASH = 'CASH',
  BANK = 'BANK',
  MOBILE_MONEY = 'MOBILE_MONEY',
}

/**
 * 💸 SORTIE MANUELLE (comptabilité du back-office Favor Group).
 * Brouillon → validée (écriture comptable) → éventuellement annulée (écriture inverse, motif obligatoire).
 */
@Entity('acc_outflows')
@Index('idx_acc_outflows_ledger_date', ['ledgerId', 'outflowDate'])
@Index('idx_acc_outflows_status', ['ledgerId', 'status'])
export class AccOutflowEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  /** Numéro lisible : SOR-000001 */
  @Index({ unique: true }) @Column({ type: 'varchar', length: 30 }) number: string;
  @Column({ type: 'date' }) outflowDate: string;
  @Column({ type: 'varchar', length: 30 }) category: AccOutflowCategory;
  /** Entrée qui finance la sortie (commandes, shipments, courses taxi, contrôles techniques, publicités, abonnements) */
  @Column({ type: 'varchar', length: 30, nullable: true }) fundingSource?: AccOutflowFunding | null;
  @Column({ type: 'varchar', length: 255 }) label: string;
  @Column({ type: 'decimal', precision: 18, scale: 2 }) amount: number;
  @Column({ type: 'varchar', length: 10 }) currency: string;

  @Column({ type: 'varchar', length: 20 }) treasuryType: AccOutflowTreasury;
  /** Opérateur Mobile Money ou banque (ex. AIRTEL, EQUITY) */
  @Column({ type: 'varchar', length: 60, nullable: true }) provider?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) branchId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) countryId?: string | null;

  /** Bénéficiaire : une entreprise (vendeur, transport), un utilisateur, ou un nom libre */
  @Column({ type: 'varchar', length: 36, nullable: true }) beneficiaryCompanyId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) beneficiaryUserId?: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) beneficiaryName?: string | null;

  @Column({ type: 'json', nullable: true }) attachments?: Array<{ url: string; name?: string | null; mimeType?: string | null }> | null;
  @Column({ type: 'varchar', length: 12, default: AccOutflowStatus.DRAFT }) status: AccOutflowStatus;

  @Column({ type: 'varchar', length: 36, nullable: true }) entryId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) cancelEntryId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true }) createdById?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) validatedById?: string | null;
  @Column({ type: 'datetime', nullable: true }) validatedAt?: Date | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) cancelledById?: string | null;
  @Column({ type: 'datetime', nullable: true }) cancelledAt?: Date | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) cancelReason?: string | null;

  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
