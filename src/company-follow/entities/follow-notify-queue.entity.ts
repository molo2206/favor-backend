import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

export type FollowNotifyKind = 'product' | 'reel' | 'promotion';

/**
 * 📥 File d'attente des notifications « entreprise suivie » (anti-spam).
 *   - Un produit/reel/promo publié y est inséré UNE fois (Unique(productId, kind) → dédoublonnage).
 *   - Un cron la vide périodiquement en REGROUPANT par entreprise (digest) avant d'envoyer.
 *   - processed = 1 une fois traité.
 */
@Entity('follow_notify_queue')
@Unique('uq_follow_notify_product_kind', ['productId', 'kind'])
export class FollowNotifyQueueEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Id de l'élément publié (produit / reel = produit porteur de la vidéo). */
  @Column()
  productId: string;

  @Index('idx_follow_notify_company')
  @Column()
  companyId: string;

  @Column({ type: 'varchar', length: 20, default: 'product' })
  kind: FollowNotifyKind;

  @Index('idx_follow_notify_processed')
  @Column({ type: 'tinyint', width: 1, default: 0 })
  processed: boolean;

  @CreateDateColumn()
  createdAt: Date;
}
