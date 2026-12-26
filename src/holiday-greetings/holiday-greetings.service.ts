import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { FcmService } from 'src/notification/fcm.service';
import { NotificationsService } from 'src/notification/notifications.service';
import { NotificationType } from 'src/notification/type/notification.type';
import { buildPublicFileUrl } from 'src/files/media-url.util';
import { FilesService } from 'src/files/files.service';
import { UserEntity } from 'src/users/entities/user.entity';
import { HolidayGreetingEntity } from './holiday-greeting.entity';

const TZ = process.env.HOLIDAY_GREETINGS_TZ || 'Africa/Lubumbashi';
/** Toutes les applications : clients, chauffeurs, vendeurs, admin, Favor Group */
const ALL_APPS = ['mobile', 'web', 'admin', 'group', 'driver', 'seller'];
/** Stockage des fichiers sur le serveur (comme les autres fichiers) */
const STORAGE = process.env.UPLOAD_PATH || '/var/www/favor-storage';
const BASE_URL = process.env.BASE_URL || 'https://api-prod.favorhelp.com';
const IMAGE_FOLDER = 'holiday-greetings';

/** Date et heure locales (Goma) */
function localNow(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(d)
    .reduce((a: any, p) => ((a[p.type] = p.value), a), {});
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hm: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}` };
}

/**
 * 🎄 MESSAGES DE FÊTES AUTOMATIQUES
 *  - Chaque minute : si aujourd'hui est le jour d'une fête activée et que l'heure d'envoi est passée,
 *    le message part UNE SEULE FOIS cette année (verrou sur lastSentYear).
 *  - Envoi : notification push (avec image) sur tous les appareils + notification dans l'application pour tous les utilisateurs actifs.
 *  - Pas de SMS ni de WhatsApp (coût).
 */
@Injectable()
export class HolidayGreetingsService implements OnModuleInit {
  private readonly logger = new Logger('HolidayGreetings');
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly fcm: FcmService,
    private readonly notifications: NotificationsService,
    private readonly files: FilesService,
  ) {}

  private get repo() {
    return this.dataSource.getRepository(HolidayGreetingEntity);
  }

  async onModuleInit() {
    // Vérifie la table au démarrage (sans bloquer l'application)
    try {
      const n = await this.repo.count();
      this.logger.log(`Messages de fêtes : ${n} configuré(s), fuseau ${TZ}, images dans ${path.join(STORAGE, IMAGE_FOLDER)}.`);
    } catch (e: any) {
      this.logger.warn(`Table holiday_greetings absente : exécutez messages-fetes.sql (${e?.message}).`);
    }
  }

  private render(text: string, year: number) {
    return String(text || '').replace(/\{\{\s*year\s*\}\}/g, String(year));
  }

  /**
   * Adresse publique de l'image :
   *  - imageUrl si Help l'a renseignée ;
   *  - sinon le fichier imageFile déposé sur le serveur, dans le stockage des fichiers
   *    (UPLOAD_PATH, par défaut /var/www/favor-storage) → dossier « holiday-greetings ».
   */
  private async imageUrlOf(g: HolidayGreetingEntity): Promise<string | null> {
    if (g.imageUrl) return g.imageUrl;
    if (!g.imageFile) return null;
    const file = path.join(STORAGE, IMAGE_FOLDER, g.imageFile);
    if (!fs.existsSync(file)) {
      this.logger.warn(`Image introuvable sur le serveur : ${file} — message envoyé sans image.`);
      return null;
    }
    return buildPublicFileUrl(BASE_URL, IMAGE_FOLDER, g.imageFile);
  }

  // ============================================================
  // ENVOI AUTOMATIQUE
  // ============================================================
  @Cron('30 * * * * *')
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const now = localNow();
      let due: HolidayGreetingEntity[] = [];
      try {
        due = await this.repo.find({ where: { enabled: true, month: now.month, day: now.day } });
      } catch {
        return; // table pas encore créée
      }
      for (const g of due) {
        if (now.hm < (g.sendTime || '00:00')) continue;
        if (g.lastSentYear === now.year) continue;
        // Verrou : un seul envoi par an, même si plusieurs instances tournent
        const claim = await this.repo
          .createQueryBuilder()
          .update(HolidayGreetingEntity)
          .set({ lastSentYear: now.year, lastSentAt: new Date() })
          .where('id = :id AND enabled = 1 AND (lastSentYear IS NULL OR lastSentYear <> :y)', { id: g.id, y: now.year })
          .execute();
        if (!claim.affected) continue;
        await this.broadcast(g, now.year);
      }
    } catch (e: any) {
      this.logger.error(`Messages de fêtes : ${e?.message}`);
    } finally {
      this.running = false;
    }
  }

  /** Envoi à tout le monde : push (tous les appareils) + notification dans l'application (utilisateurs actifs) */
  private async broadcast(g: HolidayGreetingEntity, year: number) {
    const title = this.render(g.title, year);
    const body = this.render(g.body, year);
    const imageUrl = await this.imageUrlOf(g);
    const data = { type: NotificationType.HOLIDAY_GREETING, category: 'holiday_greeting', code: g.code, year: String(year), ...(imageUrl ? { imageUrl } : {}) };
    this.logger.log(`🎉 Envoi « ${g.label} » ${year}…`);

    let push = 0;
    try {
      push = await this.fcm.sendPushToAllDevices(title, body, data, { imageUrl, channels: ALL_APPS, tag: `holiday-${g.code}-${year}` });
    } catch (e: any) {
      this.logger.error(`Push « ${g.label} » : ${e?.message}`);
    }

    let inApp = 0;
    try {
      let lastId = '';
      for (;;) {
        const rows: { id: string }[] = await this.dataSource.query(
          'SELECT id FROM users WHERE isActive = 1 AND (deleted = 0 OR deleted IS NULL) AND id > ? ORDER BY id ASC LIMIT 500',
          [lastId],
        );
        if (!rows.length) break;
        const ids = rows.map((r) => String(r.id));
        lastId = ids[ids.length - 1];
        await this.notifications.sendAndSaveNotificationToUsers(ids, title, body, NotificationType.HOLIDAY_GREETING, data, { channels: ALL_APPS });
        inApp += ids.length;
      }
    } catch (e: any) {
      this.logger.error(`Notifications « ${g.label} » : ${e?.message}`);
    }

    await this.repo.update({ id: g.id }, { lastPushCount: push, lastInAppCount: inApp });
    this.logger.log(`🎉 « ${g.label} » ${year} envoyé : ${push} appareil(s), ${inApp} utilisateur(s).`);
    return { push, inApp };
  }

  // ============================================================
  // HELP (admin)
  // ============================================================
  async list() {
    const rows = await this.repo.find({ order: { month: 'ASC', day: 'ASC' } });
    const now = localNow();
    return {
      message: 'Messages de fêtes.',
      data: rows.map((g) => ({ ...g, preview: { title: this.render(g.title, now.year), body: this.render(g.body, now.year) }, sentThisYear: g.lastSentYear === now.year })),
      timezone: TZ,
    };
  }

  private async one(id: string) {
    const g = await this.repo.findOne({ where: { id } });
    if (!g) throw new NotFoundException('Message de fête introuvable.');
    return g;
  }

  /** Image envoyée en form-data → enregistrée sur le serveur (<UPLOAD_PATH>/holiday-greetings/), comme les autres fichiers */
  private async uploadImage(image: Express.Multer.File): Promise<string> {
    if (!/^image\//.test(String(image.mimetype || ''))) throw new BadRequestException("L'image doit être un fichier image (JPG, PNG…).");
    const up: any = await this.files.uploadFile(image, IMAGE_FOLDER, 'banner');
    const url = up?.data ?? up?.url;
    if (!url) throw new BadRequestException("Envoi de l'image impossible.");
    return String(url);
  }

  async create(
    dto: { code: string; label: string; month: number; day: number; sendTime?: string; title: string; body: string; enabled?: boolean; imageUrl?: string },
    image?: Express.Multer.File,
  ) {
    const code = dto.code.trim().toUpperCase();
    if (await this.repo.findOne({ where: { code } })) throw new BadRequestException(`Un message de fête « ${code} » existe déjà : modifiez-le.`);
    const max = new Date(2024, dto.month, 0).getDate(); // 2024 : année bissextile → 29 février accepté
    if (dto.day > max) throw new BadRequestException(`Le mois ${dto.month} n'a pas de jour ${dto.day}.`);
    const imageUrl = image ? await this.uploadImage(image) : dto.imageUrl?.trim() || null;
    const saved = await this.repo.save(
      this.repo.create({
        code,
        label: dto.label.trim(),
        month: dto.month,
        day: dto.day,
        sendTime: dto.sendTime || '09:00',
        title: dto.title.trim(),
        body: dto.body.trim(),
        imageUrl,
        imageFile: null,
        enabled: dto.enabled ?? true,
      }),
    );
    return { message: 'Message de fête créé : il partira automatiquement à la date indiquée.', data: saved };
  }

  async update(id: string, dto: Partial<Pick<HolidayGreetingEntity, 'title' | 'body' | 'month' | 'day' | 'sendTime' | 'enabled' | 'imageUrl' | 'label'>>, image?: Express.Multer.File) {
    const g = await this.one(id);
    if (image) (dto as any).imageUrl = await this.uploadImage(image);
    if (dto.sendTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(dto.sendTime)) throw new BadRequestException('Heure au format HH:mm.');
    if (dto.month !== undefined && !(dto.month >= 1 && dto.month <= 12)) throw new BadRequestException('Mois entre 1 et 12.');
    if (dto.day !== undefined && !(dto.day >= 1 && dto.day <= 31)) throw new BadRequestException('Jour entre 1 et 31.');
    const set: any = {};
    for (const k of ['title', 'body', 'month', 'day', 'sendTime', 'enabled', 'imageUrl', 'label'] as const) if ((dto as any)[k] !== undefined) set[k] = (dto as any)[k];
    if (Object.keys(set).length) await this.repo.update({ id: g.id }, set);
    return { message: 'Message de fête mis à jour.', data: await this.one(g.id) };
  }

  /** Test : seulement à l'admin connecté — répond tout de suite, l'envoi se fait en arrière-plan */
  async test(id: string, user: UserEntity) {
    const g = await this.one(id);
    const year = localNow().year;
    const title = this.render(g.title, year);
    const body = this.render(g.body, year);
    const imageUrl = await this.imageUrlOf(g);
    const data = { type: NotificationType.HOLIDAY_GREETING, category: 'holiday_greeting', code: g.code, test: 'true', ...(imageUrl ? { imageUrl } : {}) };
    void (async () => {
      try {
        await this.notifications.sendAndSaveNotificationToUsers([user.id], `[Test] ${title}`, body, NotificationType.HOLIDAY_GREETING, data, { channels: ALL_APPS });
      } catch (e: any) {
        this.logger.warn(`Test « ${g.label} » (application) : ${e?.message}`);
      }
      try {
        const reached: any = await this.fcm.sendPushToUsers([user.id], `[Test] ${title}`, body, data, { imageUrl, channels: ALL_APPS });
        this.logger.log(`Test « ${g.label} » : ${Array.isArray(reached) ? reached.length : reached ?? 0} appareil(s) atteint(s) pour ${user.id}.`);
      } catch (e: any) {
        this.logger.warn(`Test « ${g.label} » (push) : ${e?.message}`);
      }
    })();
    return { message: 'Message de test en cours d\'envoi à vous seul (notification push + dans l\'application).', data: { title, body, imageUrl } };
  }

  /** Envoyer maintenant à tout le monde (une fois par an) */
  async sendNow(id: string) {
    const g = await this.one(id);
    const year = localNow().year;
    const claim = await this.repo
      .createQueryBuilder()
      .update(HolidayGreetingEntity)
      .set({ lastSentYear: year, lastSentAt: new Date() })
      .where('id = :id AND (lastSentYear IS NULL OR lastSentYear <> :y)', { id: g.id, y: year })
      .execute();
    if (!claim.affected) throw new BadRequestException(`« ${g.label} » a déjà été envoyé en ${year}.`);
    // Envoi à tout le monde en arrière-plan (peut prendre plusieurs minutes) : la réponse ne l'attend pas
    void this.broadcast(g, year).catch((e: any) => this.logger.error(`Envoi « ${g.label} » : ${e?.message}`));
    return { message: `« ${g.label} » : envoi en cours à tous les utilisateurs. Le résultat (appareils, utilisateurs) s'affiche dans la liste quand c'est fini.`, data: { id: g.id, year } };
  }
}
