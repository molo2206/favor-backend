import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { decimalTransformer } from './acc-settings.entity';

/** Schéma d'écriture automatique d'une opération du système (paramétrable par Help) */
@Entity('acc_posting_rules')
@Index(['ledgerId', 'sourceType', 'companyId'], { unique: true })
export class AccPostingRuleEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'varchar', length: 40 }) sourceType: string;
  /** Règle propre à une entreprise partenaire (sinon règle générale) */
  @Column({ type: 'varchar', length: 36, nullable: true }) companyId?: string | null;
  @Column({ type: 'varchar', length: 150 }) label: string;
  @Column({ default: true }) enabled: boolean;
  /** COMMISSION = seule la commission est un produit ; FULL = tout le montant revient à la plateforme */
  @Column({ type: 'varchar', length: 12, default: 'COMMISSION' }) mode: string;
  /** Taux de commission en % (null = à paramétrer) */
  @Column({ type: 'decimal', precision: 7, scale: 3, nullable: true, transformer: decimalTransformer }) commissionRate?: number | null;
  @Column({ type: 'varchar', length: 20 }) revenueAccount: string;
  /** Frais de transaction facturés au client */
  @Column({ type: 'varchar', length: 20, default: '7068' }) feeAccount: string;
  @Column({ default: true }) vatApplicable: boolean;
  /** true = la TVA est comprise dans la commission ; false = elle s'ajoute et réduit la part du partenaire */
  @Column({ default: true }) vatIncluded: boolean;
  @Column({ type: 'varchar', length: 40, nullable: true }) activity?: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Immobilisation et son amortissement linéaire */
@Entity('acc_fixed_assets')
@Index(['ledgerId', 'code'], { unique: true })
export class AccFixedAssetEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'varchar', length: 30 }) code: string;
  @Column({ type: 'varchar', length: 200 }) label: string;
  @Column({ type: 'varchar', length: 20 }) accountNumber: string;
  @Column({ type: 'varchar', length: 20 }) depreciationAccount: string;
  @Column({ type: 'varchar', length: 20, default: '681' }) expenseAccount: string;
  @Column({ type: 'date' }) acquisitionDate: string;
  /** Début de l'amortissement (mise en service) */
  @Column({ type: 'date' }) startDate: string;
  /** Coût dans la devise de tenue */
  @Column({ type: 'decimal', precision: 18, scale: 2, transformer: decimalTransformer }) cost: number;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) residualValue: number;
  @Column({ type: 'int' }) durationMonths: number;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) depreciatedAmount: number;
  /** Dernier mois amorti (AAAA-MM) */
  @Column({ type: 'varchar', length: 7, nullable: true }) lastDepreciationPeriod?: string | null;
  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' }) status: string;
  @Column({ type: 'varchar', length: 36, nullable: true }) branchId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) countryId?: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) activity?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) thirdPartyId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) acquisitionEntryId?: string | null;
  @Column({ type: 'date', nullable: true }) disposedAt?: string | null;
  @Column({ type: 'decimal', precision: 18, scale: 2, nullable: true, transformer: decimalTransformer }) disposalAmount?: number | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) disposalEntryId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) createdById?: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Rapprochement d'un compte de trésorerie avec son relevé */
@Entity('acc_bank_reconciliations')
@Index(['ledgerId', 'accountNumber', 'statementDate'])
export class AccBankReconciliationEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'varchar', length: 20 }) accountNumber: string;
  @Column({ type: 'date' }) statementDate: string;
  @Column({ type: 'decimal', precision: 18, scale: 2, transformer: decimalTransformer }) statementBalance: number;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) bookBalance: number;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) difference: number;
  @Column({ type: 'varchar', length: 10, default: 'DRAFT' }) status: string;
  @Column({ type: 'varchar', length: 255, nullable: true }) note?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) createdById?: string | null;
  @Column({ type: 'datetime', nullable: true }) closedAt?: Date | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
