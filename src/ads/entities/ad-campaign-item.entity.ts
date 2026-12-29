import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Produit sponsorisé d'une campagne PRODUCT */
@Entity('ad_campaign_items')
@Index('uq_ad_campaign_item', ['campaignId', 'productId'], { unique: true })
@Index('idx_ad_items_product', ['productId'])
export class AdCampaignItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  campaignId: string;

  @Column({ type: 'varchar', length: 36 })
  productId: string;

  @CreateDateColumn()
  createdAt: Date;
}
