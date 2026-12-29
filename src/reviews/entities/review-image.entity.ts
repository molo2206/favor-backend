import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReviewEntity } from './review.entity';

/** 📷 Photo attachée à un avis (0..n par avis). */
@Entity('product_review_images')
export class ReviewImageEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_review_image_review')
  @Column()
  reviewId: string;

  @Column({ type: 'varchar', length: 1000 })
  url: string;

  @ManyToOne(() => ReviewEntity, (review) => review.images, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reviewId' })
  review?: ReviewEntity;
}
