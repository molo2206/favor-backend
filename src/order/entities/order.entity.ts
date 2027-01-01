import { AddressUser } from 'src/address-user/entities/address-user.entity';
import { OrderItemEntity } from 'src/order-item/entities/order-item.entity';
import { SubOrderEntity } from 'src/sub-order/entities/sub-order.entity';
import { UserEntity } from 'src/users/entities/user.entity';
import { OrderStatus } from 'src/order/enum/order.status.enum';
import { PaymentStatus } from 'src/transaction/enum/payment.status.enum';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { Country } from 'src/company/entities/country.entity';
import { City } from 'src/company/entities/city.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CompanyActivity } from 'src/company/enum/activity.company.enum';
import { DeliveryEntity } from 'src/delivery/entities/delivery.entity';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { OrderDeliveryAssignment } from './order-delivery-assignment.entity';

@Index('idx_perf_orders_created', ['createdAt'])
@Index('idx_perf_orders_type_created', ['type', 'createdAt'])
@Entity('orders')
export class OrderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('decimal', { precision: 10, scale: 2 })
  totalAmount: number;

  @Column('decimal', { precision: 10, scale: 2, nullable: true, default: 0 })
  shippingCost?: number;

  /** 📦 Frais d'expédition : somme des colis des groupes d'expédition (payés sur les shipments) */
  @Column('decimal', { precision: 12, scale: 2, nullable: true, default: 0 })
  expeditionCost?: number;

  @Column({ type: 'enum', enum: CompanyType })
  type: CompanyType;

  @Column()
  currency: string;

  @ManyToOne(() => UserEntity, (user) => user.orders)
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  // ✅ Index composite (userId, createdAt) + index FK
  @Index('idx_orders_user_created')
  @Index('FK_151b79a83ba240b0cb31b2302d1')
  @Column()
  userId: string;

  @Index('FK_892400869a4ee28c3de392aa998')
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'validated_by' })
  validatedBy?: UserEntity;

  @Column({ type: 'timestamp', nullable: true })
  validatedAt?: Date;

  @Index('FK_3bf5b887026b8690e198a21819d')
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'processing_by' })
  processingBy?: UserEntity;

  @Column({ type: 'timestamp', nullable: true })
  processingAt?: Date;

  @Index('FK_b593223b1c66d5ec6a83270cc0a')
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'completed_by' })
  completedBy?: UserEntity;

  @Column({ type: 'timestamp', nullable: true })
  completedAt?: Date;

  @Index('FK_12aa4abe017627d1b865627dc93')
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'delivered_by' })
  deliveredBy?: UserEntity;

  @Column({ type: 'timestamp', nullable: true })
  deliveredAt?: Date;

  @Index('FK_214e0758fac4eac0ede86a88a74')
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'rejected_by' })
  rejectedBy?: UserEntity;

  @Column({ type: 'timestamp', nullable: true })
  rejectedAt?: Date;

  @ManyToOne(() => AddressUser, { nullable: false })
  @JoinColumn({ name: 'addressUserId' })
  addressUser: AddressUser;

  @Index('FK_0e3c902c497fbf1cc7575846914')
  @Column()
  addressUserId: string;

  @OneToMany(() => OrderItemEntity, (item) => item.order, { cascade: true })
  orderItems: OrderItemEntity[];

  @OneToMany(() => SubOrderEntity, (subOrder) => subOrder.order, {
    cascade: true,
  })
  subOrders: SubOrderEntity[];

  @Column({ nullable: true })
  invoiceNumber: string;

  @Column({
    type: 'enum',
    enum: PaymentStatus,
    default: PaymentStatus.PENDING,
  })
  paymentStatus: PaymentStatus;

  @Column({ type: 'float', nullable: false })
  grandTotal: number;

  @Column({
    type: 'enum',
    enum: OrderStatus,
    default: OrderStatus.PENDING,
  })
  status: OrderStatus;

  @Column({ type: 'boolean', default: false })
  paid: boolean;

  @Column({ nullable: true, length: 6 })
  pin: string;

  @OneToOne(() => DeliveryEntity, (delivery) => delivery.order)
  delivery: DeliveryEntity;

  @Column({ type: 'enum', enum: CompanyActivity })
  shopType: CompanyActivity;

  @Column({ nullable: true })
  whatsapp_number: string;

  // 📍 Pays et ville de l'adresse de livraison du client, copiés à la commande
  //    (gardés même si le client change son adresse ensuite ; servent aux filtres de la comptabilité)
  @Index('idx_orders_country')
  @Column({ type: 'varchar', length: 36, nullable: true })
  countryId?: string | null;

  /** 🔗 Pays de livraison (countries.id) */
  @ManyToOne(() => Country, { nullable: true, onDelete: 'SET NULL', createForeignKeyConstraints: true })
  @JoinColumn({ name: 'countryId', foreignKeyConstraintName: 'fk_orders_country' })
  country?: Country | null;

  @Index('idx_orders_city')
  @Column({ type: 'varchar', length: 36, nullable: true })
  cityId?: string | null;

  /** 🔗 Ville de livraison (cities.id) */
  @ManyToOne(() => City, { nullable: true, onDelete: 'SET NULL', createForeignKeyConstraints: true })
  @JoinColumn({ name: 'cityId', foreignKeyConstraintName: 'fk_orders_city' })
  city?: City | null;

  // 🏢 Branche qui a traité la commande (trace par branche, remplie automatiquement)
  @Column({ type: 'varchar', length: 36, nullable: true })
  processingBranchId?: string | null;

  // ✅ Index composite (userId, createdAt) + index sur createdAt
  @Index('idx_orders_user_created')
  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({
    type: 'enum',
    enum: PaymentMethod,
    nullable: true,
    default: PaymentMethod.CASH,
  })
  paymentMethod?: PaymentMethod;

  /** 📝 Note du client pour le restaurant / la boutique (ex. « sans piment », « allergie », « couverts ») */
  @Column({ type: 'varchar', length: 500, nullable: true })
  customerNote?: string | null;

  @Column({ type: 'float', nullable: true, default: 0 })
  appliedFeeRate?: number;

  @Column({ type: 'float', nullable: true, default: 0 })
  transactionFee?: number;

  @Column({ type: 'timestamp', nullable: true })
  cancelledAt?: Date;

  @Column({ type: 'text', nullable: true })
  cancellationReason?: string;

  @Column({ type: 'boolean', default: false })
  readyToPay: boolean;

  @OneToMany(
    () => OrderDeliveryAssignment,
    (assignment) => assignment.order,
    { cascade: true },
  )
  deliveryAssignments: OrderDeliveryAssignment[];

  /** 🚚 Livreur actuellement affecté (dénormalisation) */
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'currentDeliveryUserId' })
  currentDeliveryUser?: UserEntity;

  @Index('FK_orders_currentDeliveryUser')
  @Column({ nullable: true })
  currentDeliveryUserId?: string;

  /**
   * 🏢 Entreprise de livraison choisie par le CLIENT (type LOGISTIC_AGENCY).
   * Pour les commandes SHOP : l'agence logistique sélectionnée à la commande
   * afin qu'elle puisse retrouver et traiter la livraison. Seul le client la choisit.
   */
  @ManyToOne(() => CompanyEntity, { nullable: true })
  @JoinColumn({ name: 'deliveryCompanyId' })
  deliveryCompany?: CompanyEntity | null;

  @Index('FK_orders_deliveryCompany')
  @Column({ type: 'varchar', length: 36, nullable: true })
  deliveryCompanyId?: string | null;
}