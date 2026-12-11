import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Unique,
} from 'typeorm';

/**
 * 🌍 Historique géographique d'intérêt par utilisateur (Phase 3).
 *  On construit progressivement, par (userId, country), le fait que l'utilisateur
 *  interagit avec ce pays : recherches, achats, expéditions (origine/destination), réservations…
 *  `hits` mesure la récurrence ; `lastAt` la fraîcheur. Le moteur de ciblage distingue
 *  ainsi un intérêt RÉCURRENT d'une recherche ponctuelle.
 *
 *  Alimenté via NotificationIntelligenceService.recordCountry(...) depuis les flux métier
 *  (recherche, commande, expédition…). Lu via countriesOfInterest(userId).
 */
@Entity('user_geo_interest')
@Unique('UQ_user_geo_user_country_source', ['userId', 'country', 'source'])
@Index('idx_user_geo_user', ['userId'])
@Index('idx_user_geo_country', ['country'])
export class UserGeoInterest {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'varchar', length: 36 }) userId: string;

  /** Code ou nom de pays, normalisé en minuscules (ex. "cd", "rdc", "chine"). */
  @Column({ type: 'varchar', length: 64 }) country: string;

  /** Source de l'intérêt : search | order | shipment_from | shipment_to | reservation | profile. */
  @Column({ type: 'varchar', length: 32 }) source: string;

  @Column({ type: 'int', default: 1 }) hits: number;

  @Column({ type: 'datetime', precision: 6, nullable: true }) lastAt: Date | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 }) createdAt: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 6 }) updatedAt: Date;
}
