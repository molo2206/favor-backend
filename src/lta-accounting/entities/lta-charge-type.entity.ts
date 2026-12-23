import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { LtaChargeScope } from '../lta-accounting.enums';

/**
 * 📋 CATALOGUE des charges (commun à toute la plateforme, géré par le SUPER_ADMIN) :
 * Paiement compagnie aérienne, Frais de transit, Dédouanement, Manutention…
 * Pas de montant ici : il varie, il est saisi quand on applique la charge à une LTA / sous-LTA.
 */
@Entity('lta_charge_types')
@Index('idx_lta_charge_types_active', ['isActive', 'position'])
export class LtaChargeTypeEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description?: string | null;




  @Column({ type: 'varchar', length: 10, default: LtaChargeScope.BOTH })
  appliesTo: LtaChargeScope;

  @Column({ type: 'tinyint', width: 1, default: 1 })
  isActive: boolean;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
