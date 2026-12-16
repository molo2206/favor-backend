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
import { SubscriptionStatus } from '../enums/subscription.enums';
import { SubscriptionPlanEntity } from './subscription-plan.entity';

/**
 * 🏢 Abonnement d'une entreprise à un plan.
 * L'essai gratuit initial est calculé automatiquement à partir de la date de création
 * de l'entreprise (mode "lazy"), donc une entreprise sans aucune ligne ici est en essai
 * tant que la fenêtre d'essai n'est pas dépassée.
 */
@Entity('company_subscriptions')
@Index('idx_csub_company', ['companyId'])
export class CompanySubscriptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  /** Plan souscrit ; NULL si abonnement 100 % à la carte */
  @Column({ type: 'varchar', length: 36, nullable: true })
  planId: string | null;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'companyId' })
  company?: CompanyEntity;

  @ManyToOne(() => SubscriptionPlanEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'planId' })
  plan?: SubscriptionPlanEntity | null;

  @Column({ type: 'enum', enum: SubscriptionStatus, default: SubscriptionStatus.PENDING })
  status: SubscriptionStatus;

  /** Début de la période payée en cours */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  startAt: Date | null;

  /** Fin de la période payée en cours */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  endAt: Date | null;

  /** Fin de la période de grâce (lecture seule) après endAt */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  graceEndAt: Date | null;

  @Column({ type: 'tinyint', width: 1, default: 1 })
  autoRenew: boolean;

  @Column({ type: 'varchar', length: 10, default: 'USD' })
  currency: string;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
