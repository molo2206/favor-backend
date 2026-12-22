import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { ContactLogAction } from '../enums/contact-log-action.enum';

/**
 * 📜 JOURNAL des contacts du service client : une ligne par action (contact, décochage, note),
 * jamais modifiée ni effacée. La table service_client_contacts garde, elle, l'ÉTAT de la période en cours.
 */
@Entity('service_client_contact_logs')
@Index('idx_sccl_client', ['clientUserId', 'createdAt'])
@Index('idx_sccl_objective', ['objectiveId', 'periodKey', 'createdAt'])
export class ServiceClientContactLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  clientUserId: string;

  @Column({ type: 'varchar', length: 30, default: 'GENERAL' })
  refType: string;

  @Column({ type: 'varchar', length: 36, default: '' })
  refId: string;

  @Column({ type: 'varchar', length: 36, default: '' })
  objectiveId: string;

  @Column({ type: 'varchar', length: 20, default: '' })
  periodKey: string;

  @Column({ type: 'varchar', length: 20 })
  action: ContactLogAction;

  @Column({ type: 'text', nullable: true })
  note?: string | null;

  /** Agent qui a fait l'action */
  @Column({ type: 'varchar', length: 36 })
  agentId: string;

  // 🏢 Branche (estampillée automatiquement)
  @Column({ type: 'varchar', length: 36, nullable: true })
  processingBranchId?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;
}
