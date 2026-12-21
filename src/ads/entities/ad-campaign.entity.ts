import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AdBannerTarget, AdCampaignStatus, AdFormat, AdPlacement } from '../ads.enums';

/** Campagne publicitaire d'une entreprise */
@Entity('ad_campaigns')
@Index('idx_ad_campaigns_company', ['companyId', 'status'])
@Index('idx_ad_campaigns_serving', ['status', 'format', 'endsAt'])
export class AdCampaign {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  reference: string;

  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @Column({ type: 'varchar', length: 20 })
  format: AdFormat;

  @Column({ type: 'varchar', length: 20 })
  placement: AdPlacement;

  @Column({ type: 'varchar', length: 36, nullable: true })
  planId?: string | null;

  /** Copie du forfait au moment du paiement */
  @Column({ type: 'json', nullable: true })
  planSnapshot?: any;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  /** Ciblage : ville (vide = toutes), catégorie, mots-clés séparés par des virgules */
  @Column({ type: 'varchar', length: 36, nullable: true })
  cityId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  countryId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  categoryId?: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  keywords?: string | null;

  /** Bannière */
  @Column({ type: 'varchar', length: 500, nullable: true })
  bannerImage?: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  bannerTargetType?: AdBannerTarget | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  bannerTargetId?: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  bannerUrl?: string | null;

  @Column({ type: 'varchar', length: 20, default: AdCampaignStatus.DRAFT })
  status: AdCampaignStatus;

  @Column({ type: 'int', default: 1 })
  priority: number;

  /** Durée payée en attente de validation (jours) */
  @Column({ type: 'int', nullable: true })
  pendingDays?: number | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  startsAt?: Date | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  endsAt?: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  rejectionReason?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  reviewedById?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  reviewedAt?: Date | null;

  @Column({ type: 'int', default: 0 })
  impressions: number;

  @Column({ type: 'int', default: 0 })
  clicks: number;

  @Column({ type: 'boolean', default: false })
  reminderSent: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
