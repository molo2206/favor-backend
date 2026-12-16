import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';

@Entity('investors')
export class Investor {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ nullable: true }) clientId?: string;
  @Column() name: string;                                   // nom complet de l'investisseur (saisi)
  @Column({ nullable: true }) phone?: string;
  @Column({ nullable: true }) email?: string;
  @Column({ default: 'USD' }) currency: string;             // devise des montants
  @Column({ type: 'enum', enum: ['EXTERNE', 'PLATEFORME'], default: 'EXTERNE' }) type: string;

  // --- Config ---
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) capital: number; // montant investi (info)

  // --- Cumuls (suivi) ---
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) totalInvested: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) totalPaidOut: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) balance: number;

  @Column({ type: 'enum', enum: ['ACTIF', 'INACTIF'], default: 'ACTIF' }) status: string;
  @Column({ type: 'text', nullable: true }) notes?: string;
  @Column({ nullable: true }) companyId?: string;           // 🏢 entreprise de l'investisseur
  @Index() @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @Column({ default: false }) deleted: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('investor_transfer_lines')
export class InvestorTransferLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() investorId: string;
  @Column() countryFrom: string;   // Pays A
  @Column() countryTo: string;     // Pays B
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) amount: number;         // capacité/part de la ligne
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) gainPercent: number;      // 📊 % de gain (par ligne)
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) platformPercent: number;  // 📊 % plateforme (par ligne)
  @Column({ nullable: true }) label?: string;
  @Column({ default: 'USD' }) currency: string;
  @Column({ nullable: true }) branchId?: string;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('transfer_operations')
export class TransferOperation {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() reference: string;
  @Column({ nullable: true }) title?: string;
  @Column({ nullable: true }) clientId?: string;
  @Column({ nullable: true }) countryFrom?: string;        // Pays A de l'opération
  @Column({ nullable: true }) countryTo?: string;          // Pays B de l'opération
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) clientAmount: number;  // 💵 montant envoyé par le client (base des calculs)
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) operatingFee: number;  // frais de fonctionnement de l'opération
  @Column({ nullable: true }) destinationCountry?: string;
  @Column({ nullable: true }) beneficiaryName?: string;
  @Column({ default: 'USD' }) baseCurrency: string;
  @Column({ nullable: true }) destinationCurrency?: string;
  @Column({ type: 'decimal', precision: 16, scale: 6, nullable: true }) exchangeRate?: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) capitalTotal: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) expectedGain: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) grossGain: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) platformFixedFee: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) distributableGain: number;
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) platformGainPercent: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) platformShare: number;
  @Column({ type: 'enum', enum: ['BROUILLON', 'FINANCE', 'EN_COURS', 'CLOTURE', 'DISTRIBUE', 'REGLE', 'ANNULE'], default: 'BROUILLON' }) status: string;
  @Column({ type: 'date', nullable: true }) operationDate?: string;
  @Column({ type: 'date', nullable: true }) closeDate?: string;
  @Column({ type: 'date', nullable: true }) settlementDate?: string;
  @Column({ type: 'text', nullable: true }) notes?: string;
  @Column({ nullable: true }) companyId?: string;
  @Column({ nullable: true }) agentId?: string;
  @Index() @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @Column({ default: false }) deleted: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('operation_investors')
export class OperationInvestor {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() operationId: string;
  @Index() @Column() investorId: string;
  @Column({ nullable: true }) lineId?: string;             // ligne utilisée (Pays A -> Pays B)
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) clientPart: number;     // part du montant client attribuée
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) gainPercent: number;      // % gain de la ligne
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) platformPercent: number;  // % plateforme de la ligne
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) grossGain: number;       // clientPart × gain%/100
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) platformShare: number;   // part plateforme
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) investorShare: number;   // part investisseur
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) payout: number;          // = investorShare
  @Column({ default: false }) paidOut: boolean;
  @Column({ type: 'datetime', nullable: true }) paidAt?: Date;
  @Column({ nullable: true }) branchId?: string;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('transfer_ledger')
export class TransferLedger {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() operationId: string;
  @Column({ type: 'enum', enum: ['APPORT', 'GAIN', 'PAYOUT_INVESTISSEUR', 'FRAIS_PLATEFORME', 'AUTRE'] }) type: string;
  @Column({ nullable: true }) investorId?: string;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) amount: number;
  @Column({ default: 'USD' }) currency: string;
  @Column({ type: 'enum', enum: ['CASH', 'MOBILE_MONEY', 'FPAY', 'BANK', 'MANUAL'], nullable: true }) method?: string;
  @Column({ nullable: true }) reference?: string;
  @Column({ type: 'datetime', nullable: true }) occurredAt?: Date;
  @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @CreateDateColumn() createdAt: Date;
}
