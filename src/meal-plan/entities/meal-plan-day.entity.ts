import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { MealPlanEntity } from './meal-plan.entity';

export enum MealPlanDayStatus {
  SCHEDULED = 'SCHEDULED',   // programmé, pas encore notifié
  NOTIFIED = 'NOTIFIED',     // notification envoyée, réponse attendue
  CONFIRMING = 'CONFIRMING', // commande en cours de création (paiement)
  CONFIRMED = 'CONFIRMED',   // commande créée
  SKIPPED = 'SKIPPED',       // refusé par le client
  EXPIRED = 'EXPIRED',       // pas de réponse avant l'heure limite → annulé
  CANCELLED = 'CANCELLED',   // retiré du programme / programme arrêté
}

export interface MealPlanItem {
  productId: string;
  quantity: number;
  variationId?: string | null;
  attributes?: { attributeId: string; attributeValueId?: string | null; value?: string | null }[] | null;
  customerNote?: string | null;
  /** Copie lisible au moment de l'enregistrement */
  name?: string | null;
  unitPrice?: number | null;
}

/** 🍽️ Un repas programmé : un jour, une heure, un restaurant, des plats */
@Entity('meal_plan_days')
@Index('uq_meal_plan_day', ['mealPlanId', 'date', 'mealTime'], { unique: true })
@Index('idx_meal_plan_days_due', ['status', 'notifyAt'])
@Index('idx_meal_plan_days_deadline', ['status', 'deadlineAt'])
@Index('idx_meal_plan_days_series', ['seriesId', 'date'])
export class MealPlanDayEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  mealPlanId: string;

  @ManyToOne(() => MealPlanEntity, (p) => p.days, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'mealPlanId' })
  mealPlan?: MealPlanEntity;

  @Column({ type: 'varchar', length: 36 })
  userId: string;

  /** Même repas d'une semaine à l'autre (programme répété) */
  @Column({ type: 'varchar', length: 36 })
  seriesId: string;

  /** Date locale (Goma / Kinshasa) AAAA-MM-JJ */
  @Column({ type: 'varchar', length: 10 })
  date: string;

  /** Heure souhaitée du repas HH:mm */
  @Column({ type: 'varchar', length: 5 })
  mealTime: string;

  @Column({ type: 'varchar', length: 36 })
  companyId: string;

  @Column({ type: 'json' })
  items: MealPlanItem[];

  @Column({ type: 'varchar', length: 500, nullable: true })
  customerNote?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  addressUserId?: string | null;

  /** Modèle repris les semaines suivantes (une modification d'un seul jour ne le change pas) */
  @Column({ type: 'json' })
  baseItems: MealPlanItem[];

  @Column({ type: 'varchar', length: 500, nullable: true })
  baseNote?: string | null;

  @Column({ type: 'varchar', length: 5 })
  baseMealTime: string;

  @Column({ type: 'varchar', length: 36 })
  baseCompanyId: string;

  @Column({ type: 'boolean', default: true })
  repeatEnabled: boolean;

  @Column({ type: 'varchar', length: 20, default: MealPlanDayStatus.SCHEDULED })
  status: MealPlanDayStatus;

  @Column({ type: 'datetime', precision: 6 })
  notifyAt: Date;

  @Column({ type: 'datetime', precision: 6 })
  deadlineAt: Date;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  notifiedAt?: Date | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  remindedAt?: Date | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  respondedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  orderId?: string | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  estimatedTotal: number;

  @Column({ type: 'varchar', length: 3, default: 'USD' })
  currency: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  failureReason?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
