import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { MealPlanDayEntity } from './meal-plan-day.entity';

export enum MealPlanStatus {
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  ENDED = 'ENDED',
}

/** 🍽️ Programme de repas d'un client (menu de la semaine, commandes Restaurant) */
@Entity('meal_plans')
@Index('idx_meal_plans_user', ['userId', 'status'])
export class MealPlanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  userId: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  title?: string | null;

  @Column({ type: 'varchar', length: 20, default: MealPlanStatus.ACTIVE })
  status: MealPlanStatus;

  /** Le programme se reconduit chaque semaine */
  @Column({ type: 'boolean', default: false })
  repeatWeekly: boolean;

  /** Adresse de livraison par défaut (un jour peut en avoir une autre) */
  @Column({ type: 'varchar', length: 36 })
  addressUserId: string;

  @Column({ type: 'varchar', length: 5, default: 'fr' })
  lang: string;

  @OneToMany(() => MealPlanDayEntity, (d) => d.mealPlan)
  days?: MealPlanDayEntity[];

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
