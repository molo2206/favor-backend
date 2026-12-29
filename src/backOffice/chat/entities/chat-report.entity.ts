// src/backOffice/chat/entities/chat-report.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { ChatReportDecision, ChatReportReason, ChatReportStatus } from '../enums/chat.enums';

/** 🚩 Signalement d'un message du chat back-office (un par personne et par message) */
@Entity('bo_chat_reports')
@Index('uq_bo_chat_report_msg_reporter', ['messageId', 'reporterId'], { unique: true })
@Index('idx_bo_chat_report_status_created', ['status', 'createdAt'])
@Index('idx_bo_chat_report_company', ['companyId'])
@Index('idx_bo_chat_report_reported', ['reportedUserId'])
@Index('idx_bo_chat_report_conv', ['conversationId'])
export class ChatReportEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  messageId: string;

  @Column({ type: 'varchar', length: 36 })
  conversationId: string;

  /** Entreprise concernée (celle de la conversation, sinon l'entreprise active du signaleur) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  companyId?: string | null;

  @Column({ type: 'varchar', length: 36 })
  reporterId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reporterId' })
  reporter?: UserEntity;

  /** Auteur du message signalé */
  @Column({ type: 'varchar', length: 36 })
  reportedUserId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reportedUserId' })
  reportedUser?: UserEntity;

  @Column({ type: 'varchar', length: 20 })
  reason: ChatReportReason;

  @Column({ type: 'text', nullable: true })
  details?: string | null;

  /** Copie du message au moment du signalement (preuve, même s'il est modifié ou supprimé ensuite) */
  @Column({ type: 'json', nullable: true })
  messageSnapshot?: Record<string, any> | null;

  @Column({ type: 'varchar', length: 20, default: ChatReportStatus.PENDING })
  status: ChatReportStatus;

  @Column({ type: 'varchar', length: 20, nullable: true })
  decision?: ChatReportDecision | null;

  @Column({ type: 'text', nullable: true })
  decisionNote?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  reviewedById?: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewedById' })
  reviewedBy?: UserEntity | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  reviewedAt?: Date | null;

  /** Suspension créée par la décision (le cas échéant) */
  @Column({ type: 'varchar', length: 36, nullable: true })
  suspensionId?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}

/** ⛔ Suspension du chat : l'employé peut lire, mais ne peut plus écrire jusqu'à endsAt */
@Entity('bo_chat_suspensions')
@Index('idx_bo_chat_susp_user_end', ['userId', 'endsAt'])
@Index('idx_bo_chat_susp_company', ['companyId'])
export class ChatSuspensionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: UserEntity;

  @Column({ type: 'varchar', length: 36, nullable: true })
  companyId?: string | null;

  /** Message signalé à l'origine de la suspension */
  @Column({ type: 'varchar', length: 36, nullable: true })
  messageId?: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  reason?: string | null;

  @Column({ type: 'text', nullable: true })
  note?: string | null;

  @Column({ type: 'datetime', precision: 6 })
  startsAt: Date;

  @Column({ type: 'datetime', precision: 6 })
  endsAt: Date;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'createdById' })
  createdBy?: UserEntity | null;

  /** Levée avant la fin */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  liftedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  liftedById?: string | null;

  @Column({ type: 'text', nullable: true })
  liftNote?: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
