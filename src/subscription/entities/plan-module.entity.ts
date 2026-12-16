import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { SubscriptionPlanEntity } from './subscription-plan.entity';
import { BackofficeModuleEntity } from './backoffice-module.entity';

/**
 * 🔗 Modules inclus dans un plan.
 */
@Entity('plan_modules')
@Index('uq_plan_module', ['planId', 'moduleId'], { unique: true })
export class PlanModuleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  planId: string;

  @Column({ type: 'varchar', length: 36 })
  moduleId: string;

  @ManyToOne(() => SubscriptionPlanEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'planId' })
  plan?: SubscriptionPlanEntity;

  @ManyToOne(() => BackofficeModuleEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'moduleId' })
  module?: BackofficeModuleEntity;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;
}
