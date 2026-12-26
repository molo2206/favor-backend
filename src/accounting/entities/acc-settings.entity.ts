import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export const decimalTransformer = {
  to: (v?: number | null) => v,
  from: (v?: string | null) => (v === null || v === undefined ? v : Number(v)),
};

/** Dossier comptable. Un seul par défaut (« Comptabilité ») ; un autre s'ouvre si un pays devient une société séparée. */
@Entity('acc_ledgers')
export class AccLedgerEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ type: 'varchar', length: 30 }) code: string;
  @Column({ type: 'varchar', length: 150 }) name: string;
  /** Devise de tenue des comptes (bilan, balance) */
  @Column({ type: 'varchar', length: 10, default: 'USD' }) baseCurrency: string;
  @Column({ default: false }) isDefault: boolean;
  @Column({ default: true }) active: boolean;
  /** Date de départ : les paiements antérieurs ne sont pas comptabilisés automatiquement */
  @Column({ type: 'date', nullable: true }) startDate?: string | null;
  /** Écritures automatiques activées (à partir de startDate) */
  @Column({ default: false }) autoPosting: boolean;
  /** Pays utilisé quand l'opération n'en indique aucun (TVA) */
  @Column({ type: 'varchar', length: 36, nullable: true }) defaultCountryId?: string | null;
  /** Entreprises de la plateforme : un encaissement cash dans la branche d'une autre entreprise reste chez ce partenaire */
  @Column({ type: 'json', nullable: true }) platformCompanyIds?: string[] | null;
  @Column({ type: 'datetime', nullable: true }) lastSyncAt?: Date | null;
  @Column({ type: 'json', nullable: true }) lastSyncResult?: any;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Réglages comptables d'un pays (créés automatiquement pour chaque pays du système) */
@Entity('acc_country_settings')
export class AccCountrySettingEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ type: 'varchar', length: 36 }) countryId: string;
  @Column({ type: 'varchar', length: 150, nullable: true }) countryName?: string | null;
  @Index() @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  /** Devise locale habituelle (CDF, XOF…) — informative */
  @Column({ type: 'varchar', length: 10, nullable: true }) localCurrency?: string | null;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Taux de TVA (ou autre taxe) par pays, avec date de début */
@Entity('acc_tax_rates')
@Index(['countryId', 'code', 'validFrom'], { unique: true })
export class AccTaxRateEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) countryId: string;
  @Column({ type: 'varchar', length: 20, default: 'TVA' }) code: string;
  @Column({ type: 'varchar', length: 100, nullable: true }) label?: string | null;
  /** Taux en % (16 = 16 %) */
  @Column({ type: 'decimal', precision: 7, scale: 3, transformer: decimalTransformer }) rate: number;
  @Column({ type: 'date' }) validFrom: string;
  @Column({ type: 'date', nullable: true }) validTo?: string | null;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Taux de change daté : 1 currency = rate baseCurrency */
@Entity('acc_exchange_rates')
@Index(['currency', 'baseCurrency', 'rateDate'], { unique: true })
export class AccExchangeRateEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 10 }) currency: string;
  @Column({ type: 'varchar', length: 10 }) baseCurrency: string;
  @Column({ type: 'decimal', precision: 24, scale: 12, transformer: decimalTransformer }) rate: number;
  @Column({ type: 'date' }) rateDate: string;
  @Column({ type: 'varchar', length: 30, default: 'MANUAL' }) source: string;
  @Column({ type: 'varchar', length: 36, nullable: true }) createdById?: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

/** Journal d'audit de la comptabilité */
@Entity('acc_audit_logs')
export class AccAuditLogEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ type: 'varchar', length: 36, nullable: true }) ledgerId?: string | null;
  @Column({ type: 'varchar', length: 40 }) action: string;
  @Column({ type: 'varchar', length: 40 }) objectType: string;
  @Index() @Column({ type: 'varchar', length: 36, nullable: true }) objectId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) userId?: string | null;
  @Column({ type: 'varchar', length: 150, nullable: true }) userName?: string | null;
  @Column({ type: 'json', nullable: true }) details?: any;
  @Index() @CreateDateColumn() createdAt: Date;
}
