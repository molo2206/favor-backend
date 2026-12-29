import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { DecimalTransformer } from 'src/users/utility/common/transformers/decimal.transformer';
import { LtaChargeAllocation } from '../lta-accounting.enums';

/**
 * 🧾 Charge APPLIQUÉE à une LTA ou à une sous-LTA (choisie dans le catalogue).
 * Le nom est copié : modifier le catalogue ne change pas les LTA déjà traitées.
 * Montant fixe en dollars, réparti entre les villes au prorata des kg ou sur une seule ville.
 */
@Entity('lta_charges')
@Index('idx_lta_charges_lta', ['ltaId'])
export class LtaChargeEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  ltaId: string;

  /** Entreprise propriétaire de la comptabilité (émettrice de la LTA au moment de l'ajout) */
  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  @Column({ type: 'varchar', length: 36, nullable: true })
  chargeTypeId?: string | null;

  /** Nom de la charge (copie du catalogue) */
  @Column({ type: 'varchar', length: 120 })
  label: string;


  /** Montant de la charge pour cette LTA, en dollars (USD) */
  @Column({ type: 'decimal', precision: 14, scale: 4, default: 0, transformer: new DecimalTransformer() })
  amount: number;


  @Column({ type: 'varchar', length: 12, default: LtaChargeAllocation.BY_WEIGHT })
  allocation: LtaChargeAllocation;

  /** Ville concernée quand allocation = CITY (nom tel qu'il apparaît dans le résultat) */
  @Column({ type: 'varchar', length: 120, nullable: true })
  cityName?: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
