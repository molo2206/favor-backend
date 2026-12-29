// src/order-expedition/order-expedition-group.entity.ts
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { OrderEntity } from 'src/order/entities/order.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { ExpeditionChosenBy, ExpeditionConversionMode, ExpeditionGroupStatus } from './order-expedition.enums';

/**
 * 📦 Groupe d'expédition : les vendeurs d'une commande situés dans une MÊME ville de départ,
 * éloignée de l'adresse de livraison, partent dans UN seul colis (un shipment) avec UN seul frais d'expédition.
 */
@Entity('order_expedition_groups')
@Index('idx_oeg_order', ['orderId'])
@Index('idx_oeg_shipment', ['shipmentId'])
@Index('idx_oeg_company', ['shippingCompanyId'])
export class OrderExpeditionGroupEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  orderId: string;

  @ManyToOne(() => OrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'orderId' })
  order?: OrderEntity;

  @Column({ type: 'varchar', length: 36, nullable: true })
  originCountryId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  originCityId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  destinationCountryId?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  destinationCityId?: string | null;

  /** Entreprise d'expédition choisie (client, ou la personne qui gère la commande) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  shippingCompanyId?: string | null;

  @ManyToOne(() => CompanyEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'shippingCompanyId' })
  shippingCompany?: CompanyEntity | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  chosenBy?: ExpeditionChosenBy | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  chosenById?: string | null;

  /** DIRECT (sans supply) ou SUPPLY (un supply par vendeur) — choisi à la transformation en shipment */
  @Column({ type: 'varchar', length: 10, nullable: true })
  conversionMode?: ExpeditionConversionMode | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  convertedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  convertedById?: string | null;

  /** Le colis du groupe (un seul shipment pour tous les vendeurs) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  shipmentId?: string | null;

  /** Repris du shipment quand l'entreprise d'expédition le complète */
  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  weight?: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  expeditionCost: number;

  @Column({ type: 'varchar', length: 10, nullable: true })
  currency?: string | null;

  @Column({ type: 'varchar', length: 12, default: ExpeditionGroupStatus.PLANNED })
  status: ExpeditionGroupStatus;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
