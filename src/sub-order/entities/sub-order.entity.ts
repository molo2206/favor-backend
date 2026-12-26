import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { OrderEntity } from 'src/order/entities/order.entity';
import { SubOrderItemEntity } from 'src/sub-order-item/entities/sub-order-item.entity';
import { OrderStatus } from 'src/order/enum/order.status.enum';

@Entity('sub_orders')
export class SubOrderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => OrderEntity, (order) => order.subOrders, { onDelete: 'CASCADE' })
  order: OrderEntity;

  @ManyToOne(() => CompanyEntity, { eager: true })
  company: CompanyEntity;

  @OneToMany(() => SubOrderItemEntity, (item) => item.subOrder, { cascade: true })
  items: SubOrderItemEntity[];

  @Column({ type: 'float', default: 0 })
  totalAmount: number;

  @Column({ nullable: true })
  invoiceNumber: string;

  @Column({
    type: 'enum',
    enum: OrderStatus,
    default: OrderStatus.PENDING,
  })
  status: OrderStatus;

  /** 📦 Groupe d'expédition (vendeur éloigné de l'adresse de livraison) — vide = livraison locale */
  @Column({ type: 'varchar', length: 36, nullable: true })
  expeditionGroupId?: string | null;

  /** Remise à l'entreprise d'expédition : DROP_OFF (le vendeur apporte) ou PICKUP (ramassage) */
  @Column({ type: 'varchar', length: 10, nullable: true })
  handoverMode?: string | null;

  /** WAITING (attendu) ou RECEIVED (reçu à la branche de l'entreprise d'expédition) */
  @Column({ type: 'varchar', length: 10, nullable: true })
  handoverStatus?: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  handoverReceivedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  handoverReceivedById?: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
