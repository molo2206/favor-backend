// src/users/entities/user-settings.entity.ts
import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { UserEntity } from './user.entity';

@Entity('user_settings')
@Unique('UQ_user_settings_user_id', ['userId'])
@Index('idx_user_settings_user', ['userId'])
export class UserSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'varchar', length: 36 })
  userId: string;

  @Column({ type: 'varchar', length: 10, default: 'fr' })
  language: string;

  @Column({
    type: 'enum',
    enum: ['light', 'dark', 'system'],
    default: 'system',
  })
  theme: string; // ou UserSettingsTheme si vous utilisez l'enum

  @Column({ name: 'email_notifications', type: 'boolean', default: true })
  emailNotifications: boolean;

  @Column({ name: 'sms_notifications', type: 'boolean', default: true })
  smsNotifications: boolean;

  @Column({ name: 'push_notifications', type: 'boolean', default: true })
  pushNotifications: boolean;

  @Column({ name: 'two_factor_enabled', type: 'boolean', default: false })
  twoFactorEnabled: boolean;

  @Column({ name: 'last_device', type: 'varchar', length: 255, nullable: true })
  lastDevice: string;

  @Column({ default: true })
  whatsappNotifications: boolean;

  /**
   * ✅ Notifications promotionnelles (nouveautés, promotions, recommandations…).
   * false = l'utilisateur ne reçoit que les notifications qui le concernent (commandes, courses, colis…).
   */
  @Column({ name: 'marketing_notifications', type: 'boolean', default: true })
  marketingNotifications: boolean;

  /** ✅ Dernière notification promotionnelle reçue (plafond : PUSH_MARKETING_MIN_HOURS) */
  @Column({ name: 'last_marketing_push_at', type: 'datetime', nullable: true })
  lastMarketingPushAt?: Date | null;

  // ============================================================
  // ✅ Préférences PAR CATÉGORIE (notifications commerciales)
  //    Chaque interrupteur affine `marketing_notifications` par service.
  //    Les notifications TRANSACTIONNELLES (suivi de commande/colis, etc.) ne sont PAS
  //    concernées par ces interrupteurs.
  // ============================================================
  @Column({ name: 'notif_ecommerce', type: 'boolean', default: true })
  notifEcommerce: boolean; // produits, nouveautés, favoris, recommandations

  @Column({ name: 'notif_food', type: 'boolean', default: true })
  notifFood: boolean; // restauration

  @Column({ name: 'notif_parcel', type: 'boolean', default: true })
  notifParcel: boolean; // colis / logistique (offres)

  @Column({ name: 'notif_transport', type: 'boolean', default: true })
  notifTransport: boolean; // voyages, taxi, courses, voitures

  @Column({ name: 'notif_lodging', type: 'boolean', default: true })
  notifLodging: boolean; // hébergement / hôtels

  @Column({ name: 'notif_services', type: 'boolean', default: true })
  notifServices: boolean; // services & prestataires

  @Column({ name: 'notif_promotions', type: 'boolean', default: true })
  notifPromotions: boolean; // promotions & réductions

  @Column({ name: 'notif_new_products', type: 'boolean', default: true })
  notifNewProducts: boolean; // nouveaux produits

  @Column({ name: 'notif_recommendations', type: 'boolean', default: true })
  notifRecommendations: boolean; // recommandations personnalisées

  // ============================================================
  // 🔔 Suivi d'entreprise (façon TikTok) : notifications des entreprises SUIVIES.
  //    Soumises aussi à `push_notifications` (interrupteur maître).
  // ============================================================
  @Column({ name: 'follow_new_product', type: 'boolean', default: true })
  followNewProduct: boolean; // nouveau produit validé d'une entreprise suivie

  @Column({ name: 'follow_new_reel', type: 'boolean', default: true })
  followNewReel: boolean; // nouvelle vidéo / reel d'une entreprise suivie

  @Column({ name: 'follow_promotion', type: 'boolean', default: true })
  followPromotion: boolean; // promotion d'une entreprise suivie

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamp',
    precision: 0,
    default: () => 'CURRENT_TIMESTAMP',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamp',
    precision: 0,
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt: Date;

  // Relation Many-to-One avec User (en réalité One-to-One, mais TypeORM utilise ManyToOne avec unique)
  @ManyToOne(() => UserEntity, (user) => user.settings, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({
    type: 'varchar',
    length: 10,
    default: 'USD',
    nullable: true
  })
  currency: string;
}
