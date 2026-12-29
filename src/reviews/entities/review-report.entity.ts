import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

/** 🚩 Signalement d'un avis abusif (un seul par utilisateur et par avis). */
@Entity('product_review_reports')
@Unique('uq_review_report_user', ['reviewId', 'userId'])
export class ReviewReportEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_review_report_review')
  @Column()
  reviewId: string;

  @Column()
  userId: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  reason?: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
