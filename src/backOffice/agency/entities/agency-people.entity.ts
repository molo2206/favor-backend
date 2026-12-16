import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';

export type AgencyInterest = 'BILLETTERIE' | 'TRANSFERT' | 'LES_DEUX';

@Entity('agency_clients')
export class AgencyClient {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ nullable: true }) reference?: string;
  @Column() fullName: string;
  @Column({ type: 'enum', enum: ['PARTICULIER', 'ENTREPRISE'], default: 'PARTICULIER' }) type: string;
  @Column({ nullable: true }) phone?: string;
  @Column({ nullable: true }) email?: string;
  @Column({ nullable: true }) companyName?: string;
  @Column({ nullable: true }) taxId?: string;
  @Column({ nullable: true }) country?: string;
  @Column({ nullable: true }) city?: string;
  @Column({ nullable: true }) address?: string;
  @Column({ nullable: true }) passportNo?: string;
  @Column({ type: 'enum', enum: ['BILLETTERIE', 'TRANSFERT', 'LES_DEUX'], default: 'LES_DEUX' }) interest: AgencyInterest;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) totalSpent: number;
  @Column({ type: 'enum', enum: ['ACTIF', 'INACTIF'], default: 'ACTIF' }) status: string;
  @Column({ type: 'text', nullable: true }) notes?: string;
  @Column({ nullable: true }) companyId?: string;
  @Index() @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @Column({ default: false }) deleted: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('agency_prospects')
export class AgencyProspect {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ nullable: true }) reference?: string;
  @Column() fullName: string;
  @Column({ nullable: true }) phone?: string;
  @Column({ nullable: true }) email?: string;
  @Column({ nullable: true }) source?: string;
  @Column({ type: 'enum', enum: ['BILLETTERIE', 'TRANSFERT', 'LES_DEUX'], default: 'LES_DEUX' }) interest: AgencyInterest;
  @Column({ type: 'enum', enum: ['NOUVEAU', 'CONTACTE', 'INTERESSE', 'CONVERTI', 'PERDU'], default: 'NOUVEAU' }) status: string;
  @Column({ nullable: true }) assignedToId?: string;
  @Column({ type: 'datetime', nullable: true }) nextActionAt?: Date;
  @Column({ nullable: true }) lostReason?: string;
  @Column({ nullable: true }) convertedClientId?: string;
  @Column({ type: 'text', nullable: true }) notes?: string;
  @Column({ nullable: true }) companyId?: string;
  @Index() @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @Column({ default: false }) deleted: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
