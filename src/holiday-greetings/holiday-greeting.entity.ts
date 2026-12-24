import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * 🎄 Message de fête envoyé automatiquement à tous les utilisateurs (Noël, Nouvel An…).
 * Envoi une seule fois par an, le jour et à l'heure indiqués (heure de Goma : Africa/Lubumbashi).
 */
@Entity('holiday_greetings')
@Index('uq_holiday_greetings_code', ['code'], { unique: true })
export class HolidayGreetingEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** CHRISTMAS, NEW_YEAR… */
  @Column({ type: 'varchar', length: 40 })
  code: string;

  @Column({ type: 'varchar', length: 100 })
  label: string;

  /** Mois (1-12) et jour (1-31) de l'envoi */
  @Column({ type: 'tinyint' })
  month: number;

  @Column({ type: 'tinyint' })
  day: number;

  /** Heure d'envoi « HH:mm » (Africa/Lubumbashi) */
  @Column({ type: 'varchar', length: 5, default: '09:00' })
  sendTime: string;

  /** Titre et texte ({{year}} = année en cours) */
  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'varchar', length: 500 })
  body: string;

  /** Nom du fichier image déposé sur le serveur : <UPLOAD_PATH>/holiday-greetings/<imageFile> */
  @Column({ type: 'varchar', length: 100, nullable: true })
  imageFile?: string | null;

  /** Adresse publique d'une autre image (facultatif : remplace imageFile) */
  @Column({ type: 'varchar', length: 500, nullable: true })
  imageUrl?: string | null;

  @Column({ type: 'boolean', default: true })
  enabled: boolean;

  /** Année du dernier envoi : empêche un second envoi la même année */
  @Column({ type: 'smallint', nullable: true })
  lastSentYear?: number | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  lastSentAt?: Date | null;

  /** Appareils atteints par la notification push */
  @Column({ type: 'int', nullable: true })
  lastPushCount?: number | null;

  /** Utilisateurs qui ont reçu la notification dans l'application */
  @Column({ type: 'int', nullable: true })
  lastInAppCount?: number | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
