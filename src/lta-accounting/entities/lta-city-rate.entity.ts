import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { DecimalTransformer } from 'src/users/utility/common/transformers/decimal.transformer';

/**
 * 💰 Gain par kg et par VILLE, propre à chaque entreprise (agence) qui crée des LTA.
 * La LTA utilise les tarifs de l'entreprise qui l'a émise (Issued_by) ; la sous-LTA ceux de l'entreprise qui a émis sa LTA MÈRE.
 */
@Entity('lta_city_rates')
@Index('uq_lta_rate_company_city_mode', ['companyId', 'cityKey', 'transportMode'], { unique: true })
export class LtaCityRateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  /** Ville telle que choisie sur Google Maps (texte libre, pas de lien avec la table cities) */
  @Column({ type: 'varchar', length: 120 })
  cityName: string;

  /** Clé de rapprochement : ville sans accents ni majuscules (ex. « goma ») — unicité et lien avec la ville des shipments */
  @Column({ type: 'varchar', length: 120 })
  cityKey: string;

  /** Pays (texte libre, facultatif, pour l'affichage) */
  @Column({ type: 'varchar', length: 120, nullable: true })
  countryName?: string | null;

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
