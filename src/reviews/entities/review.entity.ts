import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { Product } from 'src/products/entities/product.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { ReviewImageEntity } from './review-image.entity';
import { ReviewReplyEntity } from './review-reply.entity';

export enum ReviewStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

/**
 * ⭐ Avis & note d'un produit laissé par un acheteur.
 *   - Un seul avis par (utilisateur, produit) → Unique.
 *   - orderId prouve l'achat livré → badge « Achat vérifié ».
 *   - companyId dénormalisé → permet de calculer la note du vendeur facilement.
 */
@Entity('product_reviews')
@Unique('uq_review_user_product', ['userId', 'productId'])
@Index('idx_review_product_status', ['productId', 'status'])
@Index('idx_review_company', ['companyId'])
export class ReviewEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @Column()
  productId: string;

  /** Entreprise propriétaire du produit (dénormalisé). */
  @Column({ nullable: true })
  companyId?: string | null;

  /** Commande qui prouve l'achat (achat vérifié). */
  @Column({ type: 'varchar', length: 36, nullable: true })
  orderId?: string | null;

  /** Note de 1 à 5. */
  @Column({ type: 'tinyint' })
  rating: number;

  @Column({ type: 'text', nullable: true })
  comment?: string | null;

  @Column({ type: 'enum', enum: ReviewStatus, default: ReviewStatus.APPROVED })
  status: ReviewStatus;

  /** Nombre de votes « utile ». */
  @Column({ type: 'int', default: 0 })
  helpfulCount: number;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: UserEntity;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product?: Product;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'companyId' })
  company?: CompanyEntity;

  @OneToMany(() => ReviewImageEntity, (img) => img.review, { cascade: true })
  images?: ReviewImageEntity[];

  @OneToMany(() => ReviewReplyEntity, (reply) => reply.review, { cascade: true })
  replies?: ReviewReplyEntity[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
