import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { ModuleSource } from '../enums/subscription.enums';
import { BackofficeModuleEntity } from './backoffice-module.entity';

/**
 * 🧩 Module effectivement détenu par une entreprise (surtout pour l'« à la carte »).
 * Les modules inclus via un plan sont résolus dynamiquement (plan_modules) ; cette table
 * sert aux modules achetés séparément et à matérialiser leur fin de validité.
 */
@Entity('company_subscription_modules')
@Index('uq_csm_company_module', ['companyId', 'moduleId'], { unique: true })
export class CompanySubscriptionModuleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  @Column({ type: 'varchar', length: 36 })
  moduleId: string;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'companyId' })
  company?: CompanyEntity;

  @ManyToOne(() => BackofficeModuleEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'moduleId' })
  module?: BackofficeModuleEntity;

  @Column({ type: 'enum', enum: ModuleSource, default: ModuleSource.ALACARTE })
  source: ModuleSource;

  /** Fin de validité du module (NULL = tant que l'abonnement parent est actif) */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  endAt: Date | null;

  @Column({ type: 'tinyint', width: 1, default: 1 })
  isActive: boolean;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
