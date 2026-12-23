import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * 💳 Trace de CHAQUE paiement Mobile Money (PawaPay).
 *  - créée AVANT l'appel à PawaPay : rien n'est perdu, même si le serveur redémarre pendant l'attente ;
 *  - reliée à la vraie référence (facture, commande, colis, course, annonce) ;
 *  - pour une commande (type ORDER), garde la demande de commande : c'est le PAIEMENT CONFIRMÉ
 *    qui crée la commande (tout de suite, par le callback PawaPay ou par la vérification automatique).
 */
export enum PaymentAttemptType {
  ORDER = 'ORDER', // création de commande (la commande naît du paiement)
  ORDER_PAY = 'ORDER_PAY', // paiement d'une commande existante
  SHIPMENT = 'SHIPMENT', // paiement d'un colis
  SHIPMENT_PICKUP = 'SHIPMENT_PICKUP', // frais de ramassage d'un colis
  RIDE = 'RIDE', // course taxi
  CLASSIFIED = 'CLASSIFIED', // petite annonce
  ADS = 'ADS', // ✅ campagne publicitaire (Favor Ads)
  REQUISITION = 'REQUISITION', // ✅ réquisition d'un client (offre acceptée)
  DIRECT = 'DIRECT', // appel direct de la route /pawapay/deposit
}

@Entity('payment_attempts')
@Index('idx_pa_reference', ['referenceType', 'referenceId'])
@Index('idx_pa_fingerprint', ['fingerprint'])
@Index('idx_pa_status_created', ['status', 'createdAt'])
export class PaymentAttemptEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 20, default: 'PAWAPAY' })
  gateway: string;

  /** Identifiant du dépôt chez PawaPay (généré par nous) */
  @Index('uq_pa_deposit', { unique: true })
  @Column({ type: 'varchar', length: 64 })
  depositId: string;

  @Column({ type: 'varchar', length: 30 })
  referenceType: string;

  /** Id de l'objet payé (commande, colis, course, paiement d'annonce…) — null tant que la commande n'existe pas */
  @Column({ type: 'varchar', length: 64, nullable: true })
  referenceId?: string | null;

  /** Référence lisible envoyée à PawaPay (n° de facture, n° de suivi…) */
  @Column({ type: 'varchar', length: 100, nullable: true })
  referenceLabel?: string | null;

  /** Empreinte de la demande (utilisateur + montant + devise + téléphone + panier) : anti double débit */
  @Column({ type: 'varchar', length: 64, nullable: true })
  fingerprint?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  userId?: string | null;

  @Column({ type: 'decimal', precision: 18, scale: 2 })
  amount: number;

  @Column({ type: 'varchar', length: 10 })
  currency: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone?: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  provider?: string | null;

  /** INITIATED, ACCEPTED, SUBMITTED, PENDING, PROCESSING, TIMEOUT, UNKNOWN, COMPLETED, FAILED, REJECTED, CANCELED, EXPIRED, ERROR */
  @Column({ type: 'varchar', length: 20, default: 'INITIATED' })
  status: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  failureCode?: string | null;

  @Column({ type: 'text', nullable: true })
  failureMessage?: string | null;

  /** Demande de commande gardée pour créer la commande à la confirmation (type ORDER) */
  @Column({ type: 'json', nullable: true })
  payload?: any;

  @Column({ type: 'varchar', length: 5, nullable: true })
  lang?: string | null;

  /** Commande (ou objet) créée grâce à ce paiement */
  @Column({ type: 'varchar', length: 36, nullable: true })
  orderId?: string | null;

  /** Réservé par le processus qui crée la commande (évite deux commandes pour un même paiement) */
  @Column({ type: 'datetime', nullable: true })
  claimedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastCheckedAt?: Date | null;

  @Column({ type: 'int', default: 0 })
  checkCount: number;

  /** Second paiement réussi pour une même référence */
  @Column({ type: 'tinyint', width: 1, default: 0 })
  isDuplicate: boolean;

  /** À examiner par l'admin (doublon, paiement reçu sans commande, commande impossible à créer…) */
  @Column({ type: 'tinyint', width: 1, default: 0 })
  needsReview: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  reviewReason?: string | null;

  @Column({ type: 'datetime', nullable: true })
  resolvedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  resolvedBy?: string | null;

  @Column({ type: 'text', nullable: true })
  resolutionNote?: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
