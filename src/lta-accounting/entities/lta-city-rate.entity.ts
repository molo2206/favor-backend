import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { DecimalTransformer } from 'src/users/utility/common/transformers/decimal.transformer';

/**
 * 💰 Gain par kg et par VILLE, propre à chaque entreprise (agence) qui crée des LTA.
 * La LTA utilise les tarifs de l'entreprise qui l'a émise (Issued_by) ; la sous-LTA ceux de l'entreprise qui a émis sa LTA MÈRE.
 */
@Entity('lta_city_rates')
@Index('uq_lta_rate_company_city_mode', ['companyId', 'cityId', 'transportMode'], { unique: true })
export class LtaCityRateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  @Column({ type: 'varchar', length: 36 })
  cityId: string;

  /** Nom de la ville (copie, pour l'affichage et le rapprochement avec la ville des shipments) */
  @Column({ type: 'varchar', length: 120 })
  cityName: string;

  /** AIR, SEA ou ALL (tous les modes) */
  @Column({ type: 'varchar', length: 10, default: 'ALL' })
  transportMode: string;

  @Column({ type: 'decimal', precision: 14, scale: 4, default: 0, transformer: new DecimalTransformer() })
  ratePerKg: number; // en dollars (USD)


  @Column({ type: 'tinyint', width: 1, default: 1 })
  isActive: boolean;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
