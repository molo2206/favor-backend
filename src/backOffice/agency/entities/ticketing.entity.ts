import {
  Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn,
} from 'typeorm';

@Entity('ticket_suppliers')
export class TicketSupplier {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() name: string;
  @Column({ type: 'enum', enum: ['AIRLINE', 'CONSOLIDATOR', 'AGENCY', 'GDS', 'AUTRE'], default: 'AGENCY' }) type: string;
  @Column({ nullable: true }) phone?: string;
  @Column({ nullable: true }) email?: string;
  @Column({ default: 'USD' }) currency: string;
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) gainPercent: number; // 📈 gain en %
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) balanceDue: number;
  @Column({ type: 'enum', enum: ['ACTIF', 'INACTIF'], default: 'ACTIF' }) status: string;
  @Column({ type: 'text', nullable: true }) notes?: string;
  @Column({ nullable: true }) companyId?: string;
  @Index() @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @Column({ default: false }) deleted: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('ticket_bookings')
export class TicketBooking {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() reference: string;
  @Column({ nullable: true }) clientId?: string;
  @Column({ nullable: true }) clientName?: string;
  @Column({ nullable: true }) clientPhone?: string;
  @Column({ nullable: true }) clientEmail?: string;
  @Column({ type: 'enum', enum: ['ONE_WAY', 'ROUND_TRIP', 'MULTI'], default: 'ONE_WAY' }) tripType: string;
  @Column({ nullable: true }) supplierId?: string;
  @Column({ nullable: true }) supplierRef?: string;
  @Column({ nullable: true }) pnr?: string;
  @Column({ default: 'USD' }) currency: string;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) totalPurchase: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) totalSale: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) fees: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) grossMargin: number;
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) platformPercent: number; // % frais plateforme appliqué
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) platformShare: number;   // frais plateforme (soutiré de la marge)
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) agencyShare: number;     // reste pour l'agence = marge - platformShare
  @Column({ type: 'enum', enum: ['DEVIS', 'CONFIRME', 'EMIS', 'PARTIEL', 'PAYE', 'ANNULE', 'REMBOURSE'], default: 'DEVIS' }) status: string;
  @Column({ type: 'enum', enum: ['IMPAYE', 'PARTIEL', 'PAYE'], default: 'IMPAYE' }) clientPaymentStatus: string;
  @Column({ type: 'enum', enum: ['A_PAYER', 'PARTIEL', 'PAYE'], default: 'A_PAYER' }) supplierPaymentStatus: string;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) amountPaidByClient: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) amountPaidToSupplier: number;
  @Column({ type: 'date', nullable: true }) issueDate?: string;
  @Column({ type: 'text', nullable: true }) notes?: string;
  @Column({ nullable: true }) companyId?: string;
  @Column({ nullable: true }) agentId?: string;
  @Index() @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @Column({ default: false }) deleted: boolean;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('ticket_segments')
export class TicketSegment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() bookingId: string;
  @Column({ nullable: true }) airline?: string;
  @Column({ nullable: true }) flightNumber?: string;
  @Column({ nullable: true }) origin?: string;
  @Column({ nullable: true }) destination?: string;
  @Column({ type: 'datetime', nullable: true }) checkinAt?: Date; // 🕑 enregistrement (check-in) avant le vol
  @Column({ type: 'datetime', nullable: true }) departureAt?: Date;
  @Column({ type: 'datetime', nullable: true }) arrivalAt?: Date;
  @Column({ nullable: true }) cabinClass?: string;
  @Column({ nullable: true }) baggage?: string;
  @Column({ nullable: true }) branchId?: string;
  @CreateDateColumn() createdAt: Date;
}

@Entity('ticket_passengers')
export class TicketPassenger {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() bookingId: string;
  @Column() fullName: string;
  @Column({ type: 'enum', enum: ['ADT', 'CHD', 'INF'], default: 'ADT' }) paxType: string;
  @Column({ nullable: true }) passportNo?: string;
  @Column({ nullable: true }) ticketNumber?: string;
  @Column({ nullable: true }) seat?: string;
  @Column({ nullable: true }) branchId?: string;
  @CreateDateColumn() createdAt: Date;
}

@Entity('ticket_payments')
export class TicketPayment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() bookingId: string;
  @Column({ type: 'enum', enum: ['IN', 'OUT'] }) direction: string;
  @Column({ type: 'enum', enum: ['CASH', 'MOBILE_MONEY', 'FPAY', 'BANK', 'MANUAL'], default: 'CASH' }) method: string;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) amount: number;
  @Column({ default: 'USD' }) currency: string;
  @Column({ nullable: true }) reference?: string;
  @Column({ type: 'datetime', nullable: true }) paidAt?: Date;
  @Column({ nullable: true }) agentId?: string;
  @Column({ nullable: true }) branchId?: string;
  @Column({ nullable: true }) createdById?: string;
  @CreateDateColumn() createdAt: Date;
}

@Entity('ticketing_settings')
export class TicketingSettings {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ nullable: true }) companyId?: string;   // paramètre par entreprise
  @Column({ type: 'decimal', precision: 6, scale: 2, default: 0 }) platformPercent: number; // frais plateforme (%) soutiré de la marge ; le reste = agence
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('ticket_refunds')
export class TicketRefund {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() bookingId: string;
  @Column({ nullable: true }) reason?: string;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) penaltyAmount: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) refundToClient: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) refundFromSupplier: number;
  @Column({ type: 'decimal', precision: 16, scale: 2, default: 0 }) netResult: number;
  @Column({ type: 'enum', enum: ['DEMANDE', 'TRAITE', 'REJETE'], default: 'DEMANDE' }) status: string;
  @Column({ nullable: true }) processedById?: string;
  @Column({ nullable: true }) branchId?: string;
  @CreateDateColumn() createdAt: Date;
}
