import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  OneToMany,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { Product } from './product.entity';
import { Expose, Exclude } from 'class-transformer';
import { ProductVariation } from 'src/AttributGlobal/entities/product_variations.entity';
import {
  ProductMediaType,
  ProductVideoStatus,
  ProductVideoVisibility,
} from 'src/product-video/enum/product-video.enum';

@Exclude()
@Entity()
export class ImageProductEntity {
  @Expose()
  @PrimaryGeneratedColumn()
  id: number;

  @Expose()
  @Column()
  url: string;

  @ManyToOne(() => Product, (product) => product.images, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: Product;

  @OneToMany(() => ProductVariation, (variation) => variation.image)
  variations: ProductVariation[];

  // ============================================================
  // 🖼️🎬 TYPE DE MÉDIA — cette table sert aux IMAGES et aux VIDÉOS
  // ============================================================
  @Expose()
  @Index('idx_image_product_mediaType')
  @Column({ type: 'varchar', length: 10, default: ProductMediaType.IMAGE })
  mediaType: ProductMediaType;

  // ============================================================
  // 🎬 CHAMPS VIDÉO (Cloudflare Stream) — null pour une image
  // ============================================================
  @Expose()
  @Column({ type: 'varchar', length: 30, nullable: true })
  provider?: string | null;

  @Expose()
  @Index('idx_image_product_providerUid')
  @Column({ type: 'varchar', length: 191, nullable: true })
  providerUid?: string | null;

  @Expose()
  @Column({ type: 'varchar', length: 20, nullable: true })
  videoStatus?: ProductVideoStatus | null;

  @Expose()
  @Column({ type: 'varchar', length: 512, nullable: true })
  hlsUrl?: string | null;

  @Expose()
  @Column({ type: 'varchar', length: 512, nullable: true })
  dashUrl?: string | null;

  @Expose()
  @Column({ type: 'varchar', length: 512, nullable: true })
  thumbnailUrl?: string | null;

  @Expose()
  @Column({ type: 'varchar', length: 512, nullable: true })
  playerUrl?: string | null;

  @Expose()
  @Column({ type: 'float', nullable: true })
  duration?: number | null;

  @Expose()
  @Column({ type: 'int', nullable: true })
  width?: number | null;

  @Expose()
  @Column({ type: 'int', nullable: true })
  height?: number | null;

  @Expose()
  @Column({ type: 'text', nullable: true })
  caption?: string | null;

  @Expose()
  @Column({ type: 'varchar', length: 20, nullable: true, default: ProductVideoVisibility.PUBLIC })
  visibility?: ProductVideoVisibility | null;

  // Propriétaire de la vidéo (réactions "créateur") + entreprise.
  @Expose()
  @Column({ type: 'varchar', length: 36, nullable: true })
  ownerUserId?: string | null;

  @Expose()
  @Column({ type: 'varchar', length: 36, nullable: true })
  companyId?: string | null;

  @Expose()
  @Column({ type: 'text', nullable: true })
  failureReason?: string | null;

  @Expose()
  @CreateDateColumn()
  createdAt: Date;

  @Expose()
  @UpdateDateColumn()
  updatedAt: Date;

  // ============================================================
  // 🎨 SIGNATURE VISUELLE (images uniquement)
  // ============================================================
  @Column({ type: 'varchar', length: 64, nullable: true })
  imageHashPhash?: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  imageHashDhash?: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  imageHashAhash?: string;

  @Column({ type: 'text', nullable: true })
  imageColorHistogram?: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  imageHashBlocks?: string;
}
