// src/products/entities/product-deletion-history.entity.ts
//
// ✅ Historique des suppressions de produits : conserve qui a supprimé quoi, quand,
//    avec un snapshot JSON complet du produit (nom, prix, images/vidéos, etc.).
//    Pas de FK vers products (l'historique survit à la suppression), mais des relations
//    vers l'utilisateur (auteur de la suppression / restauration) et l'entreprise.

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';

@Entity('product_deletion_history')
export class ProductDeletionHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Id du produit supprimé (pas de FK : l'historique reste même après suppression). */
  @Index('idx_pdh_productId')
  @Column({ type: 'varchar', length: 36 })
  productId: string;

  @Index('idx_pdh_companyId')
  @Column({ type: 'varchar', length: 36, nullable: true })
  companyId?: string | null;

  /** Relation vers l'entreprise du produit (facultative). */
  @ManyToOne(() => CompanyEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'companyId' })
  company?: CompanyEntity | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  productName?: string | null;

  /** Utilisateur qui a supprimé. */
  @Column({ type: 'varchar', length: 36, nullable: true })
  deletedById?: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'deletedById' })
  deletedBy?: UserEntity | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  deletedByName?: string | null;

  /** 'admin' (permission) ou 'owner' (propriétaire de l'entreprise). */
  @Column({ type: 'varchar', length: 20, nullable: true })
  deletedByRole?: string | null;

  /** Motif éventuel (fourni par l'appelant). */
  @Column({ type: 'text', nullable: true })
  reason?: string | null;

  /** Snapshot JSON complet du produit au moment de la suppression. */
  @Column({ type: 'longtext', nullable: true })
  snapshot?: string | null;

  // ───────── Restauration ─────────
  /** Date de restauration (null = pas encore restauré). */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  restoredAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  restoredById?: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'restoredById' })
  restoredBy?: UserEntity | null;

  @CreateDateColumn()
  createdAt: Date;
}
