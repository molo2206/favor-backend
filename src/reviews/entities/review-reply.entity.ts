import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReviewEntity } from './review.entity';

/** 💬 Réponse publique de l'entreprise (vendeur) à un avis. */
@Entity('product_review_replies')
export class ReviewReplyEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_review_reply_review')
  @Column()
  reviewId: string;

  /** Entreprise qui répond. */
  @Column()
  companyId: string;

  /** Utilisateur (propriétaire/employé) ayant rédigé la réponse. */
  @Column({ type: 'varchar', length: 36, nullable: true })
  authorUserId?: string | null;

  @Column({ type: 'text' })
  message: string;

  @ManyToOne(() => ReviewEntity, (review) => review.replies, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reviewId' })
  review?: ReviewEntity;

  @CreateDateColumn()
  createdAt: Date;
}
