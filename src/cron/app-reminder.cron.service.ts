import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PushNotificationHelper } from 'src/users/utility/helpers/push-notification.helper';
import { NotificationIntelligenceService } from 'src/notification/notification-intelligence.service';
import { UserNotification } from '../firebase/entities/user-notification.entity';
import { NotificationType } from 'src/notification/type/notification.type';

/**
 * 🔔 RAPPEL D'UTILISATION — « Vous nous manquez », chacun dans SON application et selon SON contexte.
 *
 *  App      | Qui                                            | Appareils         | Heure (Goma)
 *  CLIENT   | rôle CUSTOMER, inactif sur mobile / web        | ios, android, web | 18 h
 *  SELLER   | membre d'une entreprise, inactif sur l'app seller | seller          | 9 h
 *  DRIVER   | inactif sur Favor Driver                       | driver            | 7 h
 *
 *  • Inactif = dernière activité (user_sessions.lastActiveAt) sur CETTE application il y a au moins N jours.
 *  • Relances : une à chaque palier (défaut client 7, 14, 30 j · seller et driver 3, 7, 14, 30 j), puis on arrête.
 *    Si la personne revient, le compteur repart de zéro (le palier est lié à sa dernière activité).
 *  • Personnes inactives depuis plus longtemps que le dernier palier + 7 jours : ignorées (pas d'envoi massif au lancement).
 *  • Réglages respectés : notifications push (tous) ; notifications promotionnelles (clients).
 *  • Message construit à partir de ses données ; sinon un message simple. 5 langues (fr, en, sw, es, ar).
 *  • Journal : push_notification_log (type app_reminder) + centre de notifications de son application.
 *
 *  .env (facultatif) :
 *    APP_REMINDER_ENABLED=true
 *    APP_REMINDER_DAYS_CLIENT=7,14,30   APP_REMINDER_DAYS_SELLER=3,7,14,30   APP_REMINDER_DAYS_DRIVER=3,7,14,30
 *    APP_REMINDER_CRON_CLIENT=0 18 * * *   APP_REMINDER_CRON_SELLER=0 9 * * *   APP_REMINDER_CRON_DRIVER=0 7 * * *
 *    APP_REMINDER_TZ=Africa/Lubumbashi
 */
export type ReminderApp = 'CLIENT' | 'SELLER' | 'DRIVER';
export const REMINDER_APPS: ReminderApp[] = ['CLIENT', 'SELLER', 'DRIVER'];

const TZ = process.env.APP_REMINDER_TZ || 'Africa/Lubumbashi';
const APP: Record<ReminderApp, { platforms: string[]; channels: string[]; days: string; label: string }> = {
  CLIENT: { platforms: ['ios', 'android', 'mobile', 'web'], channels: ['mobile', 'web'], days: process.env.APP_REMINDER_DAYS_CLIENT || '7,14,30', label: 'Clients' },
  SELLER: { platforms: ['seller'], channels: ['seller'], days: process.env.APP_REMINDER_DAYS_SELLER || '3,7,14,30', label: 'Vendeurs' },
  DRIVER: { platforms: ['driver'], channels: ['driver'], days: process.env.APP_REMINDER_DAYS_DRIVER || '3,7,14,30', label: 'Chauffeurs' },
};

type Lang = 'fr' | 'en' | 'sw' | 'es' | 'ar';
type Msg = { title: Record<Lang, string>; body: Record<Lang, (p: any) => string> };
const L = (fr: string, en: string, sw: string, es: string, ar: string) => ({ fr, en, sw, es, ar });
const B = (fr: (p: any) => string, en: (p: any) => string, sw: (p: any) => string, es: (p: any) => string, ar: (p: any) => string) => ({ fr, en, sw, es, ar });

/** Messages par contexte (clé = contexte) */
const MESSAGES: Record<string, Msg> = {
  // ── Clients
  CLIENT_WISHLIST: {
    title: L('Vos favoris vous attendent', 'Your favorites are waiting', 'Vipendwa vyako vinakusubiri', 'Tus favoritos te esperan', 'مفضلاتك بانتظارك'),
    body: B(
      (p) => `${p.n} produit(s) de vos favoris sont toujours disponibles. Ne les laissez pas filer !`,
      (p) => `${p.n} product(s) in your favorites are still available. Don't miss them!`,
      (p) => `Bidhaa ${p.n} kwenye vipendwa vyako bado zinapatikana.`,
      (p) => `${p.n} producto(s) de tus favoritos siguen disponibles.`,
      (p) => `${p.n} من منتجاتك المفضلة لا تزال متوفرة.`,
    ),
  },
  CLIENT_PROMOTIONS: {
    title: L('Promotions près de chez vous', 'Deals near you', 'Ofa karibu nawe', 'Ofertas cerca de ti', 'عروض بالقرب منك'),
    body: B(
      (p) => `${p.n} promotion(s) en cours à ${p.city}. Venez en profiter !`,
      (p) => `${p.n} deal(s) running in ${p.city}. Come and enjoy them!`,
      (p) => `Ofa ${p.n} zinaendelea ${p.city}.`,
      (p) => `${p.n} oferta(s) en curso en ${p.city}.`,
      (p) => `${p.n} عرض(عروض) جارية في ${p.city}.`,
    ),
  },
  CLIENT_NEW: {
    title: L('Du nouveau près de chez vous', 'New near you', 'Mpya karibu nawe', 'Novedades cerca de ti', 'جديد بالقرب منك'),
    body: B(
      (p) => `${p.n} nouveau(x) produit(s) à ${p.city} cette semaine.`,
      (p) => `${p.n} new product(s) in ${p.city} this week.`,
      (p) => `Bidhaa mpya ${p.n} ${p.city} wiki hii.`,
      (p) => `${p.n} producto(s) nuevo(s) en ${p.city} esta semana.`,
      (p) => `${p.n} منتج(ات) جديد(ة) في ${p.city} هذا الأسبوع.`,
    ),
  },
  CLIENT_GENERIC: {
    title: L('Vous nous manquez', 'We miss you', 'Tunakukumbuka', 'Te echamos de menos', 'اشتقنا إليك'),
    body: B(
      () => 'Découvrez les nouveautés et les offres près de chez vous sur Favor Help.',
      () => 'Discover what is new and the offers near you on Favor Help.',
      () => 'Gundua mapya na ofa karibu nawe kwenye Favor Help.',
      () => 'Descubre las novedades y ofertas cerca de ti en Favor Help.',
      () => 'اكتشف الجديد والعروض القريبة منك على Favor Help.',
    ),
  },
  // ── Vendeurs
  SELLER_ORDERS: {
    title: L('Commandes à traiter', 'Orders to process', 'Oda za kushughulikia', 'Pedidos por atender', 'طلبات بانتظار المعالجة'),
    body: B(
      (p) => `${p.n} commande(s) attendent votre confirmation. Vos clients comptent sur vous !`,
      (p) => `${p.n} order(s) are waiting for your confirmation.`,
      (p) => `Oda ${p.n} zinasubiri uthibitisho wako.`,
      (p) => `${p.n} pedido(s) esperan tu confirmación.`,
      (p) => `${p.n} طلب(ات) بانتظار تأكيدك.`,
    ),
  },
  SELLER_REJECTED: {
    title: L('Produits à corriger', 'Products to fix', 'Bidhaa za kurekebisha', 'Productos por corregir', 'منتجات تحتاج تعديلاً'),
    body: B(
      (p) => `${p.n} produit(s) refusé(s) attendent vos corrections pour être publiés.`,
      (p) => `${p.n} rejected product(s) need your changes to be published.`,
      (p) => `Bidhaa ${p.n} zilizokataliwa zinahitaji marekebisho yako.`,
      (p) => `${p.n} producto(s) rechazado(s) esperan tus correcciones.`,
      (p) => `${p.n} منتج(ات) مرفوض(ة) بانتظار تعديلاتك.`,
    ),
  },
  SELLER_STALE: {
    title: L('Votre boutique vous attend', 'Your shop is waiting', 'Duka lako linakusubiri', 'Tu tienda te espera', 'متجرك بانتظارك'),
    body: B(
      () => 'Aucun nouveau produit depuis 30 jours : ajoutez-en pour être plus visible.',
      () => 'No new product in 30 days: add some to be more visible.',
      () => 'Hakuna bidhaa mpya kwa siku 30: ongeza ili uonekane zaidi.',
      () => 'Ningún producto nuevo en 30 días: añade para ser más visible.',
      () => 'لا منتجات جديدة منذ 30 يوماً: أضف منتجات لتكون أكثر ظهوراً.',
    ),
  },
  SELLER_GENERIC: {
    title: L('Vos clients vous cherchent', 'Your customers are looking for you', 'Wateja wako wanakutafuta', 'Tus clientes te buscan', 'عملاؤك يبحثون عنك'),
    body: B(
      () => 'Ouvrez votre boutique pour suivre vos ventes et vos commandes.',
      () => 'Open your shop to follow your sales and orders.',
      () => 'Fungua duka lako kufuatilia mauzo na oda zako.',
      () => 'Abre tu tienda para seguir tus ventas y pedidos.',
      () => 'افتح متجرك لمتابعة مبيعاتك وطلباتك.',
    ),
  },
  // ── Chauffeurs
  DRIVER_RIDES: {
    title: L('Des courses vous attendent', 'Rides are waiting', 'Safari zinakusubiri', 'Viajes esperándote', 'رحلات بانتظارك'),
    body: B(
      (p) => `${p.n} course(s) demandée(s) à ${p.city} ces 7 derniers jours. Passez en ligne !`,
      (p) => `${p.n} ride(s) requested in ${p.city} in the last 7 days. Go online!`,
      (p) => `Safari ${p.n} zimeombwa ${p.city} siku 7 zilizopita. Ingia mtandaoni!`,
      (p) => `${p.n} viaje(s) solicitado(s) en ${p.city} en los últimos 7 días. ¡Conéctate!`,
      (p) => `${p.n} رحلة طُلبت في ${p.city} خلال 7 أيام. اتصل الآن!`,
    ),
  },
  DRIVER_WALLET: {
    title: L('Solde disponible', 'Balance available', 'Salio linapatikana', 'Saldo disponible', 'رصيد متاح'),
    body: B(
      (p) => `Vous avez ${p.amount} ${p.currency} disponibles dans votre portefeuille.`,
      (p) => `You have ${p.amount} ${p.currency} available in your wallet.`,
      (p) => `Una ${p.amount} ${p.currency} kwenye pochi yako.`,
      (p) => `Tienes ${p.amount} ${p.currency} disponibles en tu billetera.`,
      (p) => `لديك ${p.amount} ${p.currency} متاحة في محفظتك.`,
    ),
  },
  DRIVER_GENERIC: {
    title: L('Passez en ligne', 'Go online', 'Ingia mtandaoni', 'Conéctate', 'اتصل الآن'),
    body: B(
      () => 'Connectez-vous pour recevoir des courses près de vous.',
      () => 'Log in to receive rides near you.',
      () => 'Ingia upate safari karibu nawe.',
      () => 'Inicia sesión para recibir viajes cerca de ti.',
      () => 'سجّل الدخول لتلقي رحلات بالقرب منك.',
    ),
  },
};

/** Écran ouvert au clic (lien profond de l'application) */
const SCREEN: Record<string, string> = {
  CLIENT_WISHLIST: 'wishlist',
  CLIENT_PROMOTIONS: 'promotions',
  CLIENT_NEW: 'products',
  CLIENT_GENERIC: 'home',
  SELLER_ORDERS: 'orders',
  SELLER_REJECTED: 'products',
  SELLER_STALE: 'products/new',
  SELLER_GENERIC: 'home',
  DRIVER_RIDES: 'home',
  DRIVER_WALLET: 'wallet',
  DRIVER_GENERIC: 'home',
};

export type ReminderPreview = {
  app: ReminderApp;
  userId: string;
  context: string;
  screen: string;
  lang: Lang;
  title: string;
  body: string;
  params: Record<string, any>;
  inactiveDays: number | null;
  step: number | null;
};

@Injectable()
export class AppReminderCronService {
  private readonly logger = new Logger(AppReminderCronService.name);
  private running: Partial<Record<ReminderApp, boolean>> = {};

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly push: PushNotificationHelper,
    private readonly intel: NotificationIntelligenceService,
    @InjectRepository(UserNotification) private readonly inApp: Repository<UserNotification>,
  ) {}

  private get enabled() {
    return String(process.env.APP_REMINDER_ENABLED ?? 'true').toLowerCase() !== 'false';
  }

  /** Paliers d'inactivité (jours), triés */
  steps(app: ReminderApp): number[] {
    const s = APP[app].days
      .split(',')
      .map((x) => Math.floor(Number(x.trim())))
      .filter((x) => x > 0);
    return [...new Set(s.length ? s : [7])].sort((a, b) => a - b);
  }

  config() {
    return REMINDER_APPS.map((app) => ({
      app,
      label: APP[app].label,
      channels: APP[app].channels,
      steps: this.steps(app),
      cron:
        app === 'CLIENT'
          ? process.env.APP_REMINDER_CRON_CLIENT || '0 18 * * *'
          : app === 'SELLER'
            ? process.env.APP_REMINDER_CRON_SELLER || '0 9 * * *'
            : process.env.APP_REMINDER_CRON_DRIVER || '0 7 * * *',
      timeZone: TZ,
      enabled: this.enabled,
    }));
  }

  // ───────────────────────── Tâches planifiées ─────────────────────────
  @Cron(process.env.APP_REMINDER_CRON_CLIENT || '0 18 * * *', { name: 'appReminderClient', timeZone: TZ })
  cronClient() {
    return this.run('CLIENT');
  }

  @Cron(process.env.APP_REMINDER_CRON_SELLER || '0 9 * * *', { name: 'appReminderSeller', timeZone: TZ })
  cronSeller() {
    return this.run('SELLER');
  }

  @Cron(process.env.APP_REMINDER_CRON_DRIVER || '0 7 * * *', { name: 'appReminderDriver', timeZone: TZ })
  cronDriver() {
    return this.run('DRIVER');
  }

  /** Une passe pour une application : personnes inactives au palier atteint, non encore relancées pour ce palier */
  async run(app: ReminderApp): Promise<{ app: ReminderApp; candidates: number; sent: number; skipped: number; failed: number }> {
    const res = { app, candidates: 0, sent: 0, skipped: 0, failed: 0 };
    if (!this.enabled || this.running[app]) return res;
    this.running[app] = true;
    try {
      const steps = this.steps(app);
      const audience = await this.audience(app, steps[0], steps[steps.length - 1] + 7);
      res.candidates = audience.length;
      for (const a of audience) {
        const step = [...steps].reverse().find((s) => a.inactiveDays >= s);
        if (!step) continue;
        // Une seule relance par palier et par période d'inactivité (clé liée à la dernière activité)
        const dedupKey = `APP_REMINDER:${app}:${step}:${a.lastActive}`;
        if (await this.intel.alreadySent(a.userId, dedupKey)) {
          res.skipped++;
          continue;
        }
        try {
          const p = await this.build(app, a.userId, a.lang, a.marketing);
          await this.deliver(app, a.userId, p, dedupKey, step);
          res.sent++;
        } catch (e: any) {
          res.failed++;
          this.logger.warn(`[${app}] ${a.userId}: ${e?.message}`);
        }
      }
      this.logger.log(`🔔 Rappel d'utilisation ${app} : ${res.sent} envoyé(s), ${res.skipped} déjà relancé(s), ${res.failed} échec(s) sur ${res.candidates}`);
    } catch (e: any) {
      this.logger.error(`[${app}] ${e?.message}`);
    } finally {
      this.running[app] = false;
    }
    return res;
  }

  /**
   * Personnes inactives sur cette application : dernière activité entre maxDays et minDays jours,
   * notifications push acceptées, au moins un appareil de cette application.
   */
  private async audience(app: ReminderApp, minDays: number, maxDays: number) {
    const cfg = APP[app];
    const ph = cfg.platforms.map(() => '?').join(',');
    const who =
      app === 'CLIENT'
        ? `AND u.role = 'CUSTOMER'`
        : app === 'SELLER'
          ? `AND EXISTS (SELECT 1 FROM user_has_company uhc WHERE uhc.userId = u.id)`
          : `AND u.role = 'DRIVER'`;
    const rows: any[] = await this.ds.query(
      `SELECT x.userId, DATE_FORMAT(x.lastActive, '%Y-%m-%d') lastActive, TIMESTAMPDIFF(DAY, x.lastActive, NOW()) inactiveDays,
              COALESCE(st.language, 'fr') lang, COALESCE(st.marketing_notifications, 1) marketing
         FROM (SELECT s.userId, MAX(s.lastActiveAt) lastActive
                 FROM user_sessions s WHERE s.platform IN (${ph}) GROUP BY s.userId) x
         JOIN users u ON u.id = x.userId
         LEFT JOIN user_settings st ON st.user_id = u.id
        WHERE x.lastActive <= NOW() - INTERVAL ? DAY AND x.lastActive >= NOW() - INTERVAL ? DAY
          AND COALESCE(u.deleted, 0) = 0 AND COALESCE(u.isActive, 1) = 1
          AND COALESCE(st.push_notifications, 1) = 1
          AND EXISTS (SELECT 1 FROM device_tokens dt WHERE dt.userId = u.id AND LOWER(dt.platform) IN (${ph}))
          ${who}`,
      [...cfg.platforms, minDays, maxDays, ...cfg.platforms],
    );
    return rows.map((r) => ({
      userId: String(r.userId),
      lastActive: String(r.lastActive),
      inactiveDays: Number(r.inactiveDays),
      lang: this.lang(r.lang),
      marketing: Number(r.marketing) === 1,
    }));
  }

  private lang(v: any): Lang {
    const l = String(v || 'fr').split('-')[0].toLowerCase();
    return (['fr', 'en', 'sw', 'es', 'ar'].includes(l) ? l : 'fr') as Lang;
  }

  private async one(sql: string, params: any[]): Promise<any> {
    try {
      const [r] = await this.ds.query(sql, params);
      return r ?? null;
    } catch (e: any) {
      this.logger.warn(`[contexte] ${e?.message}`);
      return null;
    }
  }

  /** Message selon le contexte de la personne (le premier qui s'applique), sinon le message simple */
  async build(app: ReminderApp, userId: string, lang: Lang, marketing = true): Promise<Omit<ReminderPreview, 'inactiveDays' | 'step'>> {
    let context = `${app}_GENERIC`;
    let params: Record<string, any> = {};
    if (app === 'CLIENT') {
      const w = await this.one(
        `SELECT COUNT(*) n FROM wishlists w JOIN products p ON p.id = w.productId
          WHERE w.userId = ? AND COALESCE(w.deleted, 0) = 0 AND p.status = 'PUBLISHED'`,
        [userId],
      );
      // Ville du client : celle de sa dernière commande
      const c = await this.one(
        `SELECT o.cityId, ci.name FROM orders o JOIN cities ci ON ci.id = o.cityId WHERE o.userId = ? AND o.cityId IS NOT NULL ORDER BY o.createdAt DESC LIMIT 1`,
        [userId],
      );
      if (Number(w?.n) > 0) ((context = 'CLIENT_WISHLIST'), (params = { n: Number(w.n) }));
      else if (c?.cityId && marketing) {
        const pr = await this.one(
          `SELECT COUNT(*) n FROM products p JOIN company co ON co.id = p.companyId
            WHERE co.cityId = ? AND p.status = 'PUBLISHED' AND p.detail_price_original > 0 AND p.detail < p.detail_price_original`,
          [c.cityId],
        );
        const nw = await this.one(
          `SELECT COUNT(*) n FROM products p JOIN company co ON co.id = p.companyId
            WHERE co.cityId = ? AND p.status = 'PUBLISHED' AND p.createdAt >= NOW() - INTERVAL 7 DAY`,
          [c.cityId],
        );
        if (Number(pr?.n) > 0) ((context = 'CLIENT_PROMOTIONS'), (params = { n: Number(pr.n), city: c.name }));
        else if (Number(nw?.n) > 0) ((context = 'CLIENT_NEW'), (params = { n: Number(nw.n), city: c.name }));
      }
    } else if (app === 'SELLER') {
      const comp = `SELECT uhc.companyId FROM user_has_company uhc WHERE uhc.userId = ?`;
      const o = await this.one(`SELECT COUNT(*) n FROM sub_orders so WHERE so.companyId IN (${comp}) AND so.status = 'PENDING'`, [userId]);
      const r = await this.one(
        `SELECT COUNT(*) n FROM products p WHERE p.companyId IN (${comp}) AND p.status = 'REJECTED' AND p.updatedAt >= NOW() - INTERVAL 60 DAY`,
        [userId],
      );
      const s = await this.one(
        `SELECT COUNT(*) total, SUM(p.createdAt >= NOW() - INTERVAL 30 DAY) recent FROM products p WHERE p.companyId IN (${comp})`,
        [userId],
      );
      if (Number(o?.n) > 0) ((context = 'SELLER_ORDERS'), (params = { n: Number(o.n) }));
      else if (Number(r?.n) > 0) ((context = 'SELLER_REJECTED'), (params = { n: Number(r.n) }));
      else if (Number(s?.total) > 0 && !Number(s?.recent)) context = 'SELLER_STALE';
    } else {
      // Ville du chauffeur : celle de sa dernière course
      const c = await this.one(
        `SELECT r.cityId, ci.name FROM rides r JOIN cities ci ON ci.id = r.cityId WHERE r.driverId = ? AND r.cityId IS NOT NULL ORDER BY r.createdAt DESC LIMIT 1`,
        [userId],
      );
      const rides = c?.cityId ? await this.one(`SELECT COUNT(*) n FROM rides r WHERE r.cityId = ? AND r.createdAt >= NOW() - INTERVAL 7 DAY`, [c.cityId]) : null;
      const w = await this.one(`SELECT currency, available FROM driver_wallets WHERE driverId = ? AND available > 0 ORDER BY available DESC LIMIT 1`, [userId]);
      if (Number(rides?.n) > 0) ((context = 'DRIVER_RIDES'), (params = { n: Number(rides.n), city: c.name }));
      else if (Number(w?.available) > 0) ((context = 'DRIVER_WALLET'), (params = { amount: Number(w.available).toFixed(2), currency: w.currency }));
    }
    const m = MESSAGES[context];
    return { app, userId, context, screen: SCREEN[context], lang, title: m.title[lang] || m.title.fr, body: (m.body[lang] || m.body.fr)(params), params };
  }

  /** Envoi sur les appareils de SON application + centre de notifications + journal */
  private async deliver(app: ReminderApp, userId: string, p: Omit<ReminderPreview, 'inactiveDays' | 'step'>, dedupKey: string | null, step: number | null) {
    const channels = APP[app].channels;
    const { deepLink, link } = this.intel.deepLink(p.screen);
    const data: Record<string, string> = {
      type: NotificationType.APP_REMINDER,
      category: 'general',
      referenceType: 'app',
      referenceId: app,
      app,
      context: p.context,
      screen: p.screen,
      step: step != null ? String(step) : '',
      createdAt: new Date().toISOString(),
    };
    if (deepLink) data.deepLink = deepLink;
    if (link) data.link = link;
    Object.keys(data).forEach((k) => (data[k] === '' || data[k] == null) && delete data[k]);
    const meta = { type: NotificationType.APP_REMINDER, category: 'general', referenceType: 'app', segment: p.screen } as any;
    try {
      await this.push.sendAll({ userId, pushTitle: p.title, pushBody: p.body, pushData: data, pushChannels: channels });
      try {
        await this.inApp.save(
          this.inApp.create({ userId, title: p.title, body: p.body, type: NotificationType.APP_REMINDER, data: JSON.stringify(data), hasSeen: false, channels: channels.join(',') }),
        );
      } catch (e: any) {
        this.logger.warn(`[in-app] ${userId}: ${e?.message}`);
      }
      await this.intel.record({ userId, dedupKey, meta, referenceId: app, channels, title: p.title, status: 'SENT' });
    } catch (e: any) {
      await this.intel.record({ userId, dedupKey, meta, referenceId: app, channels, title: p.title, status: 'FAILED', error: e?.message });
      throw e;
    }
  }

  // ───────────────────────── Back-office ─────────────────────────
  /** Aperçu du message qu'une personne recevrait (rien n'est envoyé) */
  async preview(userId: string, app: ReminderApp): Promise<ReminderPreview> {
    const cfg = APP[app];
    const [r] = await this.ds.query(
      `SELECT DATE_FORMAT(MAX(s.lastActiveAt), '%Y-%m-%d') lastActive, TIMESTAMPDIFF(DAY, MAX(s.lastActiveAt), NOW()) d,
              (SELECT COALESCE(language, 'fr') FROM user_settings WHERE user_id = ? LIMIT 1) lang,
              (SELECT COALESCE(marketing_notifications, 1) FROM user_settings WHERE user_id = ? LIMIT 1) marketing
         FROM user_sessions s WHERE s.userId = ? AND s.platform IN (${cfg.platforms.map(() => '?').join(',')})`,
      [userId, userId, userId, ...cfg.platforms],
    );
    const d = r?.d == null ? null : Number(r.d);
    const step = d == null ? null : ([...this.steps(app)].reverse().find((s) => d >= s) ?? null);
    const p = await this.build(app, userId, this.lang(r?.lang), r?.marketing == null ? true : Number(r.marketing) === 1);
    return { ...p, inactiveDays: d, step };
  }

  /** Envoi de test immédiat (sans contrôle d'inactivité, sans anti-doublon) */
  async test(userId: string, app: ReminderApp) {
    const p = await this.preview(userId, app);
    await this.deliver(app, userId, p, null, null);
    return { message: `Rappel ${app} envoyé à cet utilisateur (appareils : ${APP[app].channels.join(', ')}).`, data: p };
  }

  /** Statistiques : envoyés, échecs, ouverts, par application et par jour */
  async stats(days = 30) {
    const d = Math.min(Math.max(Math.floor(days) || 30, 1), 365);
    const rows: any[] = await this.ds.query(
      `SELECT referenceId app, DATE_FORMAT(createdAt, '%Y-%m-%d') day, status, COUNT(*) n, SUM(openedAt IS NOT NULL) opened, SUM(clickedAt IS NOT NULL) clicked
         FROM push_notification_log WHERE type = ? AND createdAt >= NOW() - INTERVAL ? DAY
        GROUP BY referenceId, DATE_FORMAT(createdAt, '%Y-%m-%d'), status ORDER BY day DESC`,
      [NotificationType.APP_REMINDER, d],
    );
    const totals = REMINDER_APPS.map((app) => {
      const r = rows.filter((x) => x.app === app);
      const sum = (st: string) => r.filter((x) => x.status === st).reduce((s, x) => s + Number(x.n), 0);
      return { app, label: APP[app].label, sent: sum('SENT'), failed: sum('FAILED'), opened: r.reduce((s, x) => s + Number(x.opened || 0), 0), clicked: r.reduce((s, x) => s + Number(x.clicked || 0), 0) };
    });
    return {
      days: d,
      config: this.config(),
      totals,
      daily: rows.map((x) => ({ app: x.app, day: x.day, status: x.status, count: Number(x.n), opened: Number(x.opened || 0), clicked: Number(x.clicked || 0) })),
    };
  }

  /** Personnes qui seraient relancées à la prochaine passe (aperçu, sans envoi) */
  async pending(app: ReminderApp, limit = 50) {
    const steps = this.steps(app);
    const audience = await this.audience(app, steps[0], steps[steps.length - 1] + 7);
    const out: Array<{ userId: string; inactiveDays: number; step: number; alreadySent: boolean }> = [];
    for (const a of audience) {
      const step = [...steps].reverse().find((s) => a.inactiveDays >= s)!;
      out.push({ userId: a.userId, inactiveDays: a.inactiveDays, step, alreadySent: await this.intel.alreadySent(a.userId, `APP_REMINDER:${app}:${step}:${a.lastActive}`) });
    }
    const todo = out.filter((x) => !x.alreadySent);
    return { app, steps, total: audience.length, toSend: todo.length, data: todo.slice(0, Math.min(Math.max(limit, 1), 500)) };
  }
}
