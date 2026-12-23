import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** ⭐ Évaluation d'un fournisseur par l'équipe (prix, délai, qualité…), éventuellement liée à une réquisition */
@Entity('requisition_supplier_reviews')
@Index('idx_rsup_reviews_supplier', ['supplierId', 'createdAt'])
export class RequisitionSupplierReview {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  supplierId: string;

  @Column({ type: 'varchar', length: 36, nullable: true })
  requisitionId?: string | null;

  /** 1 à 5 */
  @Column({ type: 'tinyint' })
  rating: number;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  comment?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  userId?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;
}
