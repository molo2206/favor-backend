// exchange-rate.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('exchange_rates')
@Index('uq_exchange_rates_pair', ['baseCurrency', 'currency'], { unique: true }) // ✅ une seule ligne par paire
export class ExchangeRateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** ✅ Devise de référence de la paire : « 1 baseCurrency = value currency » (défaut USD) */
  @Column({ type: 'varchar', length: 10, default: 'USD' })
  baseCurrency: string;

  @Column({ type: 'varchar', length: 10 })
  currency: string; // Devise (ex: USD, EUR, CDF)

  @Column({ type: 'decimal', precision: 24, scale: 12 }) // ✅ 12 décimales : petits taux précis (1 CDF = 0.000416666667 USD)
  value: number; // Taux : 1 baseCurrency = value currency

  @Column({ type: 'boolean', default: false })
  deleted: boolean;

  @Column({ type: 'boolean', default: true })
  status: boolean;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt: Date;
}