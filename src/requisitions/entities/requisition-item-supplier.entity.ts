import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const num = { to: (v: any) => v, from: (v: any) => (v === null || v === undefined ? null : Number(v)) };

/**
 * 🏭 Fournisseur TROUVÉ pour un produit d'une réquisition (prix d'achat, disponibilité, délai).
 * Ajouté par l'équipe Help ou par le service commercial de l'entreprise à qui la réquisition est disponibilisée
 * (permission REQUISITION_SUPPLIERS). Jamais visible par le client ; une entreprise ne voit que les siens.
 */
@Entity('client_requisition_item_suppliers')
@Index('uq_creq_item_supplier', ['itemId', 'supplierId'], { unique: true })
@Index('idx_creq_item_sup_company', ['supplierCompanyId'])
@Index('idx_creq_item_sup_req', ['requisitionId'])
export class ClientRequisitionItemSupplier {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  requisitionId: string;

  @Column({ type: 'varchar', length: 36 })
  itemId: string;

  /** (Ancien) fournisseur du carnet — n'est plus utilisé pour les nouvelles lignes */
  @Column({ type: 'varchar', length: 36, nullable: true })
  supplierId?: string | null;

  /** 🏢 Entreprise fournisseur (table company) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  supplierCompanyId?: string | null;

  /** 📦 Produit du catalogue de l'entreprise fournisseur */
  @Column({ type: 'varchar', length: 36, nullable: true })
  productId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  variationId?: string | null;

  /** Prix d'achat unitaire chez ce fournisseur (USD) */
  @Column({ type: 'decimal', precision: 14, scale: 2, nullable: true, transformer: num })
  unitCost?: number | null;

  @Column({ type: 'int', nullable: true })
  availableQuantity?: number | null;

  @Column({ type: 'int', nullable: true })
  deliveryDays?: number | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note?: string | null;

  /** Qui l'a trouvé : vide = Favor Help (Help) ; sinon l'entreprise à qui la réquisition est disponibilisée */
  @Column({ type: 'varchar', length: 36, nullable: true })
  companyId?: string | null;

  /** Fournisseur retenu pour ce produit (un seul par produit et par équipe / entreprise) */
  @Column({ type: 'boolean', default: false })
  isSelected: boolean;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
