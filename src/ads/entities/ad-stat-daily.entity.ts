import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Statistiques par jour et par campagne (affichages, clics) */
@Entity('ad_stats_daily')
@Index('uq_ad_stats_day', ['campaignId', 'day'], { unique: true })
export class AdStatDaily {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  campaignId: string;

  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'int', default: 0 })
  impressions: number;

  @Column({ type: 'int', default: 0 })
  clicks: number;
}
