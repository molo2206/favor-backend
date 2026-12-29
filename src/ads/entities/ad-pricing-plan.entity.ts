import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AdFormat, AdPlacement } from '../ads.enums';
import { decimalNumber } from './decimal.transformer';

/**
 * Forfait publicitaire (Favor Ads) : « 7 jours en tête de Mode Femme à Goma ».
 * Ciblage du tarif : ville / pays / catégorie / type d'entreprise (vide = tous).
 */
@Entity('ad_pricing_plans')
@Index('idx_ad_plans_lookup', ['format', 'placement', 'isActive'])
export class AdPricingPlan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description?: string | null;

  @Column({ type: 'varchar', length: 20 })
  format: AdFormat;

  @Column({ type: 'varchar', length: 20 })
  placement: AdPlacement;

  @Column({ type: 'varchar', length: 36, nullable: true })
  cityId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  countryId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  categoryId?: string | null;

  /** Type d'entreprise (SHOP, RESTAURANT, GROCERY…) ; vide = tous */
  @Column({ type: 'varchar', length: 30, nullable: true })
  companyType?: string | null;

  @Column({ type: 'int', default: 7 })
  durationDays: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalNumber })
  price: number;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  /** Nombre max de produits sponsorisés dans une campagne PRODUCT */
  @Column({ type: 'int', default: 5 })
  maxItems: number;

  /** Priorité d'affichage (plus grand = passe avant à pertinence égale) */
  @Column({ type: 'int', default: 1 })
  priority: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'int', default: 0 })
  position: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
