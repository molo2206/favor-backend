import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { UserEntity } from 'src/users/entities/user.entity';

/**
 * 🔔 Suivi d'une entreprise par un utilisateur (façon TikTok).
 *   - Une ligne = « l'utilisateur suit l'entreprise ».
 *   - Désabonnement = suppression de la ligne.
 *   - muted = true : toujours abonné, mais NE reçoit PAS les notifications (silencieux).
 */
@Entity('company_follow')
@Unique('uq_company_follow_user_company', ['userId', 'companyId'])
export class CompanyFollowEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_company_follow_user')
  @Column()
  userId: string;

  @Index('idx_company_follow_company')
  @Column()
  companyId: string;

  /** true = abonné mais en silencieux (pas de notification). */
  @Column({ type: 'tinyint', width: 1, default: 0 })
  muted: boolean;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: UserEntity;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'companyId' })
  company?: CompanyEntity;

  @CreateDateColumn()
  createdAt: Date;
}
