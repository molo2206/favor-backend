import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AccAccountType, AccJournalType, AccPeriodStatus, AccThirdPartyType } from '../accounting.enums';

@Entity('acc_fiscal_years')
@Index(['ledgerId', 'code'], { unique: true })
export class AccFiscalYearEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'varchar', length: 20 }) code: string;
  @Column({ type: 'date' }) startDate: string;
  @Column({ type: 'date' }) endDate: string;
  @Column({ type: 'varchar', length: 10, default: AccPeriodStatus.OPEN }) status: AccPeriodStatus;
  @Column({ type: 'datetime', nullable: true }) closedAt?: Date | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) closedById?: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('acc_periods')
@Index(['ledgerId', 'year', 'month'], { unique: true })
export class AccPeriodEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Index() @Column({ type: 'varchar', length: 36 }) fiscalYearId: string;
  @Column({ type: 'int' }) year: number;
  @Column({ type: 'int' }) month: number;
  @Column({ type: 'date' }) startDate: string;
  @Column({ type: 'date' }) endDate: string;
  @Column({ type: 'varchar', length: 10, default: AccPeriodStatus.OPEN }) status: AccPeriodStatus;
  @Column({ type: 'datetime', nullable: true }) closedAt?: Date | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) closedById?: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Plan comptable SYSCOHADA (comptes et sous-comptes) */
@Entity('acc_accounts')
@Index(['ledgerId', 'number'], { unique: true })
@Index(['ledgerId', 'parentNumber', 'refType', 'refId'])
export class AccAccountEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'varchar', length: 20 }) number: string;
  @Column({ type: 'varchar', length: 200 }) label: string;
  @Column({ type: 'int' }) accountClass: number;
  @Column({ type: 'varchar', length: 20 }) type: AccAccountType;
  @Column({ type: 'varchar', length: 20, nullable: true }) parentNumber?: string | null;
  /** Le compte exige un tiers sur chaque ligne (clients, partenaires, chauffeurs…) */
  @Column({ default: false }) requiresThirdParty: boolean;
  /** Sous-compte automatique : à quoi il est rattaché */
  @Column({ type: 'varchar', length: 20, nullable: true }) refType?: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) refId?: string | null;
  /** 💱 Devise du compte (caisse, banque, Mobile Money : un compte par devise). Vide = toutes les devises */
  @Column({ type: 'varchar', length: 10, nullable: true }) currency?: string | null;
  /** Compte du plan livré (ne peut pas être supprimé ni renuméroté) */
  @Column({ default: false }) isSystem: boolean;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('acc_journals')
@Index(['ledgerId', 'code'], { unique: true })
export class AccJournalEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'varchar', length: 10 }) code: string;
  @Column({ type: 'varchar', length: 100 }) label: string;
  @Column({ type: 'varchar', length: 20 }) type: AccJournalType;
  @Column({ default: false }) isSystem: boolean;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Tiers : clients, partenaires, vendeurs, chauffeurs, fournisseurs, investisseurs… */
@Entity('acc_third_parties')
@Index(['ledgerId', 'code'], { unique: true })
@Index(['ledgerId', 'type', 'refType', 'refId'])
export class AccThirdPartyEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'varchar', length: 30 }) code: string;
  @Column({ type: 'varchar', length: 20 }) type: AccThirdPartyType;
  @Column({ type: 'varchar', length: 200 }) name: string;
  /** Compte collectif (401, 411, 4671…) */
  @Column({ type: 'varchar', length: 20 }) accountNumber: string;
  /** Lien vers le système (USER, COMPANY…) — rempli automatiquement */
  @Column({ type: 'varchar', length: 20, nullable: true }) refType?: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) refId?: string | null;
  @Column({ type: 'varchar', length: 50, nullable: true }) phone?: string | null;
  @Column({ type: 'varchar', length: 150, nullable: true }) email?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) countryId?: string | null;
  @Column({ type: 'varchar', length: 60, nullable: true }) taxNumber?: string | null;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
