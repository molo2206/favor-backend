import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const num = { to: (v: any) => v, from: (v: any) => (v === null || v === undefined ? null : Number(v)) };

/**
 * 🏭 Fournisseur TROUVÉ pour les réquisitions (carnet d'adresses du sourcing).
 * Peut être externe (boutique, grossiste, contact à Dubaï…) ou une entreprise de la plateforme (companyId).
 */
@Entity('requisition_suppliers')
@Index('idx_rsup_active_name', ['isActive', 'name'])
@Index('idx_rsup_city', ['city'])
@Index('idx_rsup_owner', ['ownerCompanyId', 'isActive'])
export class RequisitionSupplier {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  contactName?: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone?: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  whatsapp?: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  email?: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  website?: string | null;

  /** Ville / pays (texte, Google Maps) */
  @Column({ type: 'varchar', length: 150, nullable: true })
  city?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  country?: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  address?: string | null;

  /** Ce qu'il vend (mots séparés par des virgules : électronique, pagnes, pièces auto…) */
  @Column({ type: 'varchar', length: 500, nullable: true })
  categories?: string | null;

  /** Délai habituel (jours) */
  @Column({ type: 'int', nullable: true })
  usualDeliveryDays?: number | null;

  /** Conditions : paiement, minimum de commande, remise… */
  @Column({ type: 'varchar', length: 1000, nullable: true })
  terms?: string | null;

  @Column({ type: 'text', nullable: true })
  notes?: string | null;

  /** Propriétaire du carnet : vide = Favor Help (Help) ; sinon l'entreprise (service commercial) qui l'a enregistré */
  @Column({ type: 'varchar', length: 36, nullable: true })
  ownerCompanyId?: string | null;

  /** Entreprise de la plateforme, si ce fournisseur en est une */
  @Column({ type: 'varchar', length: 36, nullable: true })
  companyId?: string | null;

  /** Note moyenne (1 à 5) et nombre d'évaluations — mis à jour à chaque évaluation */
  @Column({ type: 'decimal', precision: 3, scale: 2, nullable: true, transformer: num })
  rating?: number | null;

  @Column({ type: 'int', default: 0 })
  ratingCount: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
