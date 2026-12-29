import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 📦 Module back-office facturable (conteneur de ressources).
 * Les ressources (`resources.moduleId`) rattachées à ce module sont débloquées
 * dès que l'entreprise a un abonnement actif incluant ce module.
 *
 *  - isCore : module toujours accessible (non facturé) — ex. profil/paramètres
 *  - price  : prix unitaire si vendu "à la carte" (0 si uniquement via plans)
 */
@Entity('backoffice_modules')
export class BackofficeModuleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 60 })
  code: string; // ex. RH, SERVICE_CLIENT, FINANCE…

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null;

  /** Toujours accessible, jamais bloqué par l'abonnement */
  @Column({ type: 'tinyint', width: 1, default: 0 })
  isCore: boolean;

  /** Prix "à la carte" (par période) ; 0 = vendu uniquement via plan */
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  price: number;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  @Column({ type: 'tinyint', width: 1, default: 1 })
  isActive: boolean;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
