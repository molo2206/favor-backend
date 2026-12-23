import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 📜 Historique d'une réquisition (création, prise en charge, offres, paiement, commentaires…) */
@Entity('client_requisition_events')
@Index('idx_creq_events_req', ['requisitionId', 'createdAt'])
export class ClientRequisitionEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  requisitionId: string;

  /** CREATED, UPDATED, ASSIGNED, STATUS, OFFER_SENT, OFFER_ACCEPTED, OFFER_DECLINED, PAID, DELIVERED, COMMENT… */
  @Column({ type: 'varchar', length: 30 })
  type: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  message?: string | null;

  /** Visible par le client dans son suivi */
  @Column({ type: 'boolean', default: true })
  visibleToClient: boolean;

  @Column({ type: 'varchar', length: 36, nullable: true })
  userId?: string | null;

  @Column({ type: 'json', nullable: true })
  data?: Record<string, any> | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;
}
