import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * ✏️ Historique des modifications d'une commande en attente (31/12/2026).
 *   Une ligne par modification : qui, quand, pourquoi, et l'état avant / après.
 */
@Entity('order_edit_history')
@Index('idx_order_edit_history_order', ['orderId', 'createdAt'])
export class OrderEditHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  orderId: string;

  @Column({ type: 'varchar', length: 36, nullable: true })
  actorId: string | null;

  /** CLIENT = le client lui-même ; MANAGER = gestionnaire de commande pour le client */
  @Column({ type: 'varchar', length: 20 })
  actorType: 'CLIENT' | 'MANAGER';

  @Column({ type: 'varchar', length: 500, nullable: true })
  reason: string | null;

  /** Résumé lisible des changements (ex. « Chaussure x2 → x3 ; Sac retiré ») */
  @Column({ type: 'text', nullable: true })
  summary: string | null;

  /** État avant : articles, totaux, adresse */
  @Column({ type: 'json', nullable: true })
  before: any;

  /** État après : articles, totaux, adresse */
  @Column({ type: 'json', nullable: true })
  after: any;

  @CreateDateColumn()
  createdAt: Date;
}
