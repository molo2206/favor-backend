import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Unique,
} from 'typeorm';

/**
 * 📜 Journal + IDEMPOTENCE des notifications Push automatiques (Cron).
 *  - `dedupKey` (unique par user) empêche d'envoyer deux fois la même notification
 *    pour le même événement (ex. `SHIPMENT:<id>:2026-12-04`), même après un redémarrage.
 *  - `status` et les dates (`sentAt`, `deliveredAt`, `openedAt`, `clickedAt`) suivent le cycle
 *    de vie quand l'information est disponible.
 *  - `attempts` compte les tentatives (retries best-effort).
 */
@Entity('push_notification_log')
@Unique('UQ_push_log_user_dedup', ['userId', 'dedupKey'])
@Index('idx_push_log_user', ['userId'])
@Index('idx_push_log_type', ['type'])
@Index('idx_push_log_category', ['category'])
@Index('idx_push_log_created', ['createdAt'])
export class PushNotificationLog {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'varchar', length: 36 }) userId: string;

  /** Clé d'idempotence (ex. `SHIPMENT:<id>:2026-12-04`). NULL = non dédupliqué. */
  @Column({ type: 'varchar', length: 191, nullable: true }) dedupKey: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true }) type: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) category: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true }) referenceType: string | null;
  @Column({ type: 'varchar', length: 191, nullable: true }) referenceId: string | null;

  @Column({ type: 'varchar', length: 8, nullable: true }) country: string | null;

  /** Applications ciblées (ex. "mobile,web"). */
  @Column({ type: 'varchar', length: 60, nullable: true }) channels: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true }) title: string | null;

  @Column({
    type: 'enum',
    enum: ['SENT', 'FAILED', 'SKIPPED'],
    default: 'SENT',
  })
  status: 'SENT' | 'FAILED' | 'SKIPPED';

  @Column({ type: 'text', nullable: true }) error: string | null;

  @Column({ type: 'int', default: 1 }) attempts: number;

  @Column({ type: 'datetime', precision: 6, nullable: true }) sentAt: Date | null;
  @Column({ type: 'datetime', precision: 6, nullable: true }) deliveredAt: Date | null;
  @Column({ type: 'datetime', precision: 6, nullable: true }) openedAt: Date | null;
  @Column({ type: 'datetime', precision: 6, nullable: true }) clickedAt: Date | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 }) createdAt: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 6 }) updatedAt: Date;
}
