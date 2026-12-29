import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AccEntryOrigin, AccEntryStatus } from '../accounting.enums';
import { decimalTransformer } from './acc-settings.entity';

@Entity('acc_entries')
@Index(['ledgerId', 'entryDate'])
@Index(['ledgerId', 'status'])
@Index(['ledgerId', 'number'], { unique: true })
export class AccEntryEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Index() @Column({ type: 'varchar', length: 36 }) journalId: string;
  @Column({ type: 'varchar', length: 10 }) journalCode: string;
  @Index() @Column({ type: 'varchar', length: 36 }) periodId: string;
  /** Numéro attribué à la validation : VT-202701-00001 */
  @Column({ type: 'varchar', length: 40, nullable: true }) number?: string | null;
  @Column({ type: 'date' }) entryDate: string;
  @Column({ type: 'varchar', length: 255 }) label: string;
  /** Référence de la pièce (facture, reçu, transaction…) */
  @Column({ type: 'varchar', length: 120, nullable: true }) reference?: string | null;
  @Column({ type: 'varchar', length: 12, default: AccEntryStatus.DRAFT }) status: AccEntryStatus;
  @Column({ type: 'varchar', length: 12, default: AccEntryOrigin.MANUAL }) origin: AccEntryOrigin;
  /** Opération du système à l'origine (SHIPMENT_PAYMENT, ORDER…) */
  @Column({ type: 'varchar', length: 40, nullable: true }) sourceType?: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) sourceId?: string | null;
  /** Anti-doublon : une même opération n'est comptabilisée qu'une fois */
  @Index({ unique: true }) @Column({ type: 'varchar', length: 160, nullable: true }) sourceKey?: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) pendingReason?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) reversalOfId?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) reversedById?: string | null;
  /** Totaux dans la devise de tenue */
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) totalDebit: number;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) totalCredit: number;
  @Column({ type: 'varchar', length: 10 }) baseCurrency: string;
  @Column({ type: 'varchar', length: 36, nullable: true }) createdById?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) validatedById?: string | null;
  @Column({ type: 'datetime', nullable: true }) validatedAt?: Date | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('acc_entry_lines')
@Index(['ledgerId', 'accountNumber'])
@Index(['ledgerId', 'thirdPartyId'])
export class AccEntryLineEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ type: 'varchar', length: 36 }) entryId: string;
  @Column({ type: 'varchar', length: 36 }) ledgerId: string;
  @Column({ type: 'int' }) lineNo: number;
  @Column({ type: 'varchar', length: 36 }) accountId: string;
  @Column({ type: 'varchar', length: 20 }) accountNumber: string;
  @Column({ type: 'varchar', length: 36, nullable: true }) thirdPartyId?: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) label?: string | null;
  /** Montants dans la devise de tenue */
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) debit: number;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) credit: number;
  /** Devise et montant d'origine, taux appliqué (1 devise = taux × devise de tenue) */
  @Column({ type: 'varchar', length: 10 }) currency: string;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) currencyDebit: number;
  @Column({ type: 'decimal', precision: 18, scale: 2, default: 0, transformer: decimalTransformer }) currencyCredit: number;
  @Column({ type: 'decimal', precision: 24, scale: 12, default: 1, transformer: decimalTransformer }) exchangeRate: number;
  /** Axes analytiques */
  @Index() @Column({ type: 'varchar', length: 36, nullable: true }) countryId?: string | null;
  @Index() @Column({ type: 'varchar', length: 36, nullable: true }) branchId?: string | null;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @Index() @Column({ type: 'varchar', length: 36, nullable: true }) cityId?: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) activity?: string | null;
  /** Lettrage (rapprochement dû / payé) */
  @Column({ type: 'varchar', length: 20, nullable: true }) letteringCode?: string | null;
  @Column({ type: 'datetime', nullable: true }) letteredAt?: Date | null;
  /** Rapprochement bancaire / caisse / Mobile Money */
  @Index() @Column({ type: 'varchar', length: 36, nullable: true }) reconciliationId?: string | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity('acc_attachments')
export class AccAttachmentEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ type: 'varchar', length: 36 }) entryId: string;
  @Column({ type: 'varchar', length: 500 }) url: string;
  @Column({ type: 'varchar', length: 255, nullable: true }) name?: string | null;
  @Column({ type: 'varchar', length: 100, nullable: true }) mimeType?: string | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) uploadedById?: string | null;
  @CreateDateColumn() createdAt: Date;
}
