import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { ProductVideoCommentEntity } from './product-video-comment.entity';
import { UserEntity } from '../../users/entities/user.entity';

/** "J'aime" d'un utilisateur sur un commentaire (comme TikTok on peut liker les commentaires). */
@Index('uq_pvc_like', ['commentId', 'userId'], { unique: true })
@Entity('product_video_comment_likes')
export class ProductVideoCommentLikeEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  commentId: string;

  @ManyToOne(() => ProductVideoCommentEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'commentId' })
  comment: ProductVideoCommentEntity;

  @Column({ type: 'varchar', length: 36 })
  userId: string;

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  @CreateDateColumn()
  createdAt: Date;
}
