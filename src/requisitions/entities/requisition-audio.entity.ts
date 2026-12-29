import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** 🎤 Message vocal d'une réquisition : le client dit ce qu'il cherche au lieu de l'écrire (5 minutes au maximum) */
@Entity('client_requisition_audios')
@Index('idx_creq_audios_req', ['requisitionId', 'createdAt'])
export class ClientRequisitionAudio {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  requisitionId: string;

  @Column({ type: 'varchar', length: 500 })
  url: string;

  /** Durée en secondes (lue par ffprobe, sinon celle envoyée par l'application) */
  @Column({ type: 'int', nullable: true })
  durationSeconds?: number | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  mimeType?: string | null;

  @Column({ type: 'int', nullable: true })
  size?: number | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  uploadedById?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;
}
