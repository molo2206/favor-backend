import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PushNotificationLog } from './entities/push-notification-log.entity';
import { UserGeoInterest } from './entities/user-geo-interest.entity';
import { UserSettingsEntity } from '../users/entities/user-settings.entity';
import { NotificationType } from './type/notification.type';

/** Catégories commerciales reliées aux interrupteurs user_settings. */
export type NotifCategory =
  | 'ecommerce'
  | 'newproducts'
  | 'recommendations'
  | 'food'
  | 'parcel'
  | 'transport'
  | 'lodging'
  | 'services'
  | 'promotions'
  | 'general';

export interface NotifMeta {
  type: NotificationType; // type normalisé (pour le front + le centre de notifs)
  category: NotifCategory; // catégorie commerciale (pour les préférences)
  referenceType: string; // type de ressource (product, order, shipment…)
  segment: string; // segment de deep-link (products, orders…) ; '' = pas de deep-link
}

/**
 * 🧠 Moteur intelligent de notifications :
 *  - Phase 5 : structure/payload normalisé + deep-link cohérents pour TOUTES les notifs.
 *  - Phase 4 : préférences PAR CATÉGORIE (user_settings).
 *  - Phase 6 : idempotence (anti-doublon persistant) + journal (push_notification_log).
 *  - Phase 3 : historique géographique multi-pays (user_geo_interest).
 */
@Injectable()
export class NotificationIntelligenceService {
  private readonly logger = new Logger(NotificationIntelligenceService.name);

  constructor(
    @InjectRepository(PushNotificationLog)
    private readonly logRepo: Repository<PushNotificationLog>,
    @InjectRepository(UserGeoInterest)
    private readonly geoRepo: Repository<UserGeoInterest>,
    @InjectRepository(UserSettingsEntity)
    private readonly settingsRepo: Repository<UserSettingsEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /** Lien profond (app + web) construit dans le .env : PUSH_DEEPLINK_SCHEME (def. favorhelp), PUSH_WEB_BASE_URL. */
  private get scheme(): string {
    return (process.env.PUSH_DEEPLINK_SCHEME || 'favorhelp').trim();
  }
  private get webBase(): string {
    return (process.env.PUSH_WEB_BASE_URL || '').replace(/\/+$/, '');
  }

  /** ✅ MAP `entity` (déjà envoyé par chaque Cron) → métadonnées normalisées. */
  metaForEntity(entity?: string): NotifMeta {
    const e = String(entity || '').toUpperCase();
    const M: Record<string, NotifMeta> = {
      WISHLIST: { type: NotificationType.WISHLIST_REMINDER, category: 'ecommerce', referenceType: 'product', segment: 'wishlist' },
      PRODUCT: { type: NotificationType.PRODUCT, category: 'ecommerce', referenceType: 'product', segment: 'products' },
      PROMOTION: { type: NotificationType.PROMOTION, category: 'promotions', referenceType: 'promotion', segment: 'promotions' },
      ORDER: { type: NotificationType.ORDER_UPDATED, category: 'general', referenceType: 'order', segment: 'orders' },
      RESERVATION: { type: NotificationType.RESERVATION_CREATED, category: 'lodging', referenceType: 'reservation', segment: 'reservations' },
      // ✅ Réservation d'hôtel : entité DISTINCTE de la réservation de bus (segment propre).
      HOTEL_RESERVATION: { type: NotificationType.RESERVATION_CREATED, category: 'lodging', referenceType: 'hotel_reservation', segment: 'hotel-reservations' },
      TRIP: { type: NotificationType.TRIP_REMINDER, category: 'transport', referenceType: 'trip', segment: 'trips' },
      SHIPMENT: { type: NotificationType.SHIPMENT_REMINDER, category: 'parcel', referenceType: 'shipment', segment: 'shipments' },
      LTA: { type: NotificationType.LOGISTIC, category: 'parcel', referenceType: 'lta', segment: 'lta' },
      SERVICE: { type: NotificationType.SERVICE, category: 'services', referenceType: 'service', segment: 'services' },
      PRESTATAIRE: { type: NotificationType.SERVICE, category: 'services', referenceType: 'prestataire', segment: 'prestataires' },
      USER: { type: NotificationType.NEWSLETTER, category: 'general', referenceType: 'user', segment: '' },
    };
    return M[e] || { type: NotificationType.NEWSLETTER, category: 'general', referenceType: e.toLowerCase() || 'generic', segment: '' };
  }

  /** Construit le lien profond + l'URL web pour une ressource. */
  deepLink(segment: string, referenceId?: string): { deepLink?: string; link?: string } {
    if (!segment) return {};
    const idPart = referenceId && !['multiple', 'recommendation'].includes(referenceId) ? `/${referenceId}` : '';
    const deepLink = `${this.scheme}://${segment}${idPart}`;
    const link = this.webBase ? `${this.webBase}/${segment}${idPart}` : undefined;
    return { deepLink, link };
  }

  /**
   * ✅ Payload NORMALISÉ (valeurs string pour FCM). Fusionne ce que le Cron passait déjà
   *  (entity, entityId, action, count…) avec les champs normalisés attendus par le front :
   *  type, category, referenceType, referenceId, deepLink, link, country, image, createdAt.
   */
  buildPushData(entity: string | undefined, raw: Record<string, string> = {}, country?: string | null): {
    data: Record<string, string>;
    meta: NotifMeta;
  } {
    const meta = this.metaForEntity(entity);
    const referenceId = raw.entityId || raw.referenceId || '';
    const { deepLink, link } = this.deepLink(meta.segment, referenceId);
    const data: Record<string, string> = {
      ...raw,
      type: meta.type,
      category: meta.category,
      referenceType: meta.referenceType,
      referenceId: referenceId || '',
      createdAt: new Date().toISOString(),
    };
    if (deepLink) data.deepLink = deepLink;
    if (link) data.link = link;
    if (country) data.country = String(country);
    // Nettoyage : FCM n'accepte que des chaînes
    for (const k of Object.keys(data)) {
      if (data[k] == null) delete data[k];
      else data[k] = String(data[k]);
    }
    return { data, meta };
  }

  /** Champ user_settings correspondant à une catégorie commerciale ('general' = toujours autorisé). */
  private settingFieldFor(category: NotifCategory): keyof UserSettingsEntity | null {
    const map: Record<NotifCategory, keyof UserSettingsEntity | null> = {
      ecommerce: 'notifEcommerce',
      newproducts: 'notifNewProducts',
      recommendations: 'notifRecommendations',
      food: 'notifFood',
      parcel: 'notifParcel',
      transport: 'notifTransport',
      lodging: 'notifLodging',
      services: 'notifServices',
      promotions: 'notifPromotions',
      general: null,
    };
    return map[category] ?? null;
  }

  /**
   * ✅ L'utilisateur accepte-t-il cette CATÉGORIE commerciale ?
   *  - 'general' (transactionnel) : toujours true.
   *  - sinon : interrupteur de catégorie dans user_settings (true par défaut si absent).
   */
  async categoryAllowed(userId: string, category: NotifCategory): Promise<boolean> {
    const field = this.settingFieldFor(category);
    if (!field) return true;
    try {
      const s = await this.settingsRepo.findOne({ where: { userId } });
      if (!s) return true; // pas de réglages = tout autorisé par défaut
      const v = (s as any)[field];
      return v === undefined || v === null ? true : Boolean(v);
    } catch {
      return true; // best-effort : ne bloque jamais sur erreur de lecture
    }
  }

  /**
   * ✅ Variante SYNCHRONE : utilise des réglages DÉJÀ chargés (ex. via marketingAudience)
   *    pour éviter toute requête supplémentaire. 'general' ou réglages absents = autorisé.
   */
  categoryAllowedFromSettings(
    settings: Partial<UserSettingsEntity> | null | undefined,
    category: NotifCategory,
  ): boolean {
    const field = this.settingFieldFor(category);
    if (!field) return true;
    if (!settings) return true;
    const v = (settings as any)[field];
    return v === undefined || v === null ? true : Boolean(v);
  }

  /** Clé d'idempotence du jour pour un événement, ou null si non déduplicable. */
  dedupKeyFor(entity?: string, referenceId?: string): string | null {
    const e = String(entity || '').toUpperCase();
    const id = String(referenceId || '').trim();
    if (!e || !id || ['multiple', 'recommendation'].includes(id)) return null;
    const day = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    return `${e}:${id}:${day}`;
  }

  /** Cette notification a-t-elle déjà été envoyée (anti-doublon persistant) ? */
  async alreadySent(userId: string, dedupKey: string | null): Promise<boolean> {
    if (!dedupKey) return false;
    try {
      const n = await this.logRepo.count({ where: { userId, dedupKey, status: 'SENT' } });
      return n > 0;
    } catch {
      return false;
    }
  }

  /** Journalise une notification (SENT / FAILED / SKIPPED). Best-effort. */
  async record(entry: {
    userId: string;
    dedupKey?: string | null;
    meta: NotifMeta;
    referenceId?: string | null;
    country?: string | null;
    channels?: string[] | null;
    title?: string | null;
    status: 'SENT' | 'FAILED' | 'SKIPPED';
    error?: string | null;
  }): Promise<void> {
    try {
      await this.logRepo.save(
        this.logRepo.create({
          userId: entry.userId,
          dedupKey: entry.dedupKey ?? null,
          type: entry.meta.type,
          category: entry.meta.category,
          referenceType: entry.meta.referenceType,
          referenceId: entry.referenceId ?? null,
          country: entry.country ?? null,
          channels: entry.channels?.length ? entry.channels.join(',') : null,
          title: entry.title ? String(entry.title).slice(0, 255) : null,
          status: entry.status,
          error: entry.error ? String(entry.error).slice(0, 2000) : null,
          attempts: 1,
          sentAt: entry.status === 'SENT' ? new Date() : null,
        }),
      );
    } catch (e: any) {
      // Une contrainte d'unicité (course entre deux exécutions) = déjà envoyé : on ignore.
      this.logger.debug?.(`Journal push non écrit (${entry.userId}) : ${e?.message}`);
    }
  }

  // ============================================================
  // 🌍 PHASE 3 — HISTORIQUE GÉOGRAPHIQUE
  // ============================================================

  private normCountry(v?: string | null): string {
    return String(v ?? '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
  }

  /** Résout un identifiant de pays (UUID) en NOM via la table `countries` ; sinon renvoie la valeur telle quelle. */
  private async resolveCountryName(idOrName?: string | null): Promise<string> {
    const v = String(idOrName ?? '').trim();
    if (!v) return '';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
    if (!isUuid) return v;
    try {
      const r: Array<{ name: string }> = await this.dataSource.query(
        'SELECT name FROM countries WHERE id = ? LIMIT 1',
        [v],
      );
      return r?.[0]?.name || v;
    } catch {
      return v;
    }
  }

  /**
   * Enregistre/renforce un pays d'intérêt pour un utilisateur (appelable depuis les flux métier).
   * `country` accepte un NOM ou un identifiant (UUID) — l'id est résolu en nom automatiquement.
   */
  async recordCountry(userId: string, country?: string | null, source = 'search'): Promise<void> {
    if (!userId) return;
    const resolved = await this.resolveCountryName(country);
    const c = this.normCountry(resolved);
    if (!c) return;
    try {
      await this.geoRepo.manager.query(
        'INSERT INTO `user_geo_interest` (`id`,`userId`,`country`,`source`,`hits`,`lastAt`,`createdAt`,`updatedAt`) ' +
          'VALUES (UUID(), ?, ?, ?, 1, NOW(6), NOW(6), NOW(6)) ' +
          'ON DUPLICATE KEY UPDATE `hits` = `hits` + 1, `lastAt` = NOW(6), `updatedAt` = NOW(6)',
        [userId, c, source],
      );
    } catch (e: any) {
      this.logger.debug?.(`recordCountry échec (${userId}) : ${e?.message}`);
    }
  }

  /**
   * ✅ Pays d'intérêt d'un utilisateur, du plus pertinent au moins pertinent.
   *  Union : historique construit (user_geo_interest, priorisé par récurrence + fraîcheur)
   *  + repli sur le pays de résidence (users.country). Jamais d'erreur bloquante.
   */
  async countriesOfInterest(userId: string): Promise<string[]> {
    const out: string[] = [];
    try {
      const rows: Array<{ country: string }> = await this.geoRepo
        .createQueryBuilder('g')
        .select('g.country', 'country')
        .where('g.userId = :userId', { userId })
        .groupBy('g.country')
        .orderBy('SUM(g.hits)', 'DESC')
        .addOrderBy('MAX(g.lastAt)', 'DESC')
        .limit(20)
        .getRawMany();
      for (const r of rows) if (r.country && !out.includes(r.country)) out.push(r.country);
    } catch {
      /* table absente ou vide : on continue */
    }
    try {
      const r: Array<{ country: string }> = await this.dataSource.query(
        'SELECT country FROM users WHERE id = ? LIMIT 1',
        [userId],
      );
      const c = this.normCountry(r?.[0]?.country);
      if (c && !out.includes(c)) out.push(c);
    } catch {
      /* ignore */
    }
    return out;
  }
}
