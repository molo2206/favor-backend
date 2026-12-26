// src/backOffice/chat/entities/chat-access-rule.entity.ts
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
import { ChatAccessPartyType } from '../enums/chat.enums';

/**
 * 🔐 Autorisation de discuter (dans les deux sens) entre deux côtés :
 * un employé, un service ou une entreprise. Sans règle valide, pas de discussion.
 * Le côté « subject » appartient toujours à l'entreprise qui a créé la règle (ownerCompanyId).
 */
@Entity('bo_chat_access_rules')
@Index('idx_bo_chat_access_subject', ['subjectType', 'subjectId'])
@Index('idx_bo_chat_access_target', ['targetType', 'targetId'])
@Index('idx_bo_chat_access_owner', ['ownerCompanyId'])
export class ChatAccessRuleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Entreprise qui a donné l'accès */
  @Column({ type: 'varchar', length: 36 })
  ownerCompanyId: string;

  @Column({ type: 'varchar', length: 20 })
  subjectType: ChatAccessPartyType;

  @Column({ type: 'varchar', length: 36 })
  subjectId: string;

  @Column({ type: 'varchar', length: 20 })
  targetType: ChatAccessPartyType;

  @Column({ type: 'varchar', length: 36 })
  targetId: string;

  /** Optionnelle : après cette date, l'accès n'est plus valide */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  expiresAt?: Date | null;

  @Column({ type: 'text', nullable: true })
  note?: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  createdById?: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'createdById' })
  createdBy?: UserEntity | null;

  /** Retrait de l'accès (la règle est gardée pour l'historique) */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  revokedAt?: Date | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  revokedById?: string | null;

  @Column({ type: 'text', nullable: true })
  revokeNote?: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'revokedById' })
  revokedBy?: UserEntity | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updatedAt: Date;
}
