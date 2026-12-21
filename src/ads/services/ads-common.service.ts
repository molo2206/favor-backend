import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { I18nService } from 'src/libs/common/src';
import { UserEntity } from 'src/users/entities/user.entity';
import { UserRole } from 'src/users/enum/user-role-enum';
import { NotificationsService } from 'src/notification/notifications.service';
import { FcmService } from 'src/notification/fcm.service';
import { NotificationType } from 'src/notification/type/notification.type';
import { CategoryEntity } from 'src/category/entities/category.entity';

export const ADS_SUPPORTED_LANGS = ['fr', 'en', 'es', 'sw', 'ar'];

export function adsLang(req: { headers: Record<string, any> }): string {
  const raw = String(req.headers['accept-language'] || 'fr').split(',')[0].split(';')[0].trim().slice(0, 2);
  return ADS_SUPPORTED_LANGS.includes(raw) ? raw : 'fr';
}

export function adsPage(page?: number | string, limit?: number | string, max = 100) {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(max, Math.max(1, Number(limit) || 20));
  return { page: p, limit: l, skip: (p - 1) * l };
}

export function adsReference(prefix: string): string {
  const d = new Date();
  const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${prefix}-${day}-${Math.floor(100000 + Math.random() * 900000)}`;
}

export function adsAddDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86400000);
}

/** Nombre max de produits sponsorisés ajoutés à une page de recherche (défaut 2) */
export const ADS_MAX_SPONSORED_PRODUCTS = Math.max(0, Number(process.env.ADS_MAX_SPONSORED_PRODUCTS || 2));
/** Nombre max de boutiques sponsorisées ajoutées à une recherche (défaut 1) */
export const ADS_MAX_SPONSORED_COMPANIES = Math.max(0, Number(process.env.ADS_MAX_SPONSORED_COMPANIES || 1));
/** Rappel avant la fin d'une campagne (jours, défaut 1) */
export const ADS_REMINDER_DAYS = Math.max(0, Number(process.env.ADS_REMINDER_DAYS || 1));

export type AdCompanyRow = {
  id: string;
  companyName: string;
  typeCompany: string | null;
  status: string | null;
  logo: string | null;
  cityId: string | null;
  countryId: string | null;
};

/** Outils partagés du module Publicité (Favor Ads) */
@Injectable()
export class AdsCommonService {
  private readonly logger = new Logger(AdsCommonService.name);

  constructor(
    @InjectDataSource() readonly dataSource: DataSource,
    private readonly i18n: I18nService,
    private readonly notifications: NotificationsService,
    private readonly fcm: FcmService,
  ) { }

  get m() {
    return this.dataSource.manager;
  }

  t(key: string, lang: string, params?: Record<string, any>): string {
    return this.i18n.translate(key, lang, params);
  }

  isAdmin(user?: UserEntity | null): boolean {
    return user?.role === UserRole.ADMIN || user?.role === UserRole.SUPER_ADMIN;
  }

  assertAdmin(user: UserEntity | null | undefined, lang: string) {
    if (!this.isAdmin(user)) throw new ForbiddenException(this.t('ads.admin_only', lang));
  }

  /** Entreprise active de l'utilisateur (un super admin peut en demander une autre avec companyId) */
  async resolveCompany(user: UserEntity, lang: string, companyId?: string): Promise<AdCompanyRow> {
    const isSuper = user?.role === UserRole.SUPER_ADMIN;
    const id = isSuper && companyId ? companyId : (user as any)?.activeCompanyId;
    if (!id) throw new ForbiddenException(this.t('ads.no_active_company', lang));
    if (!isSuper) {
      const link = await this.dataSource.query('SELECT 1 FROM user_has_company WHERE userId = ? AND companyId = ? LIMIT 1', [user.id, id]);
      if (!link.length) throw new ForbiddenException(this.t('ads.company_forbidden', lang));
    }
    const rows = await this.dataSource.query(
      `SELECT c.id, c.companyName, c.typeCompany, c.status, c.logo, c.cityId, ci.countryId
         FROM company c LEFT JOIN cities ci ON ci.id = c.cityId
        WHERE c.id = ? LIMIT 1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException(this.t('ads.company_not_found', lang));
    return rows[0];
  }

  /** L'utilisateur peut-il gérer cette entreprise ? */
  async canManageCompany(user: UserEntity, companyId: string): Promise<boolean> {
    if (user?.role === UserRole.SUPER_ADMIN || this.isAdmin(user)) return true;
    const link = await this.dataSource.query('SELECT 1 FROM user_has_company WHERE userId = ? AND companyId = ? LIMIT 1', [user.id, companyId]);
    return link.length > 0;
  }

  /** Catégorie + ses parents (tarifs par catégorie) */
  async categoryChain(categoryId?: string | null): Promise<string[]> {
    const chain: string[] = [];
    let current = categoryId || null;
    for (let i = 0; current && i < 5; i++) {
      chain.push(current);
      const rows = await this.dataSource.query('SELECT `parent_id` AS parentId FROM `category` WHERE `id` = ? LIMIT 1', [current]);
      current = rows?.[0]?.parentId || null;
      if (current && chain.includes(current)) break;
    }
    return chain;
  }

  /** Catégorie + ses sous-catégories (pages de catégorie) */
  async categoryWithChildren(categoryId: string): Promise<string[]> {
    const all = new Set<string>([categoryId]);
    let level = [categoryId];
    for (let i = 0; level.length && i < 4; i++) {
      const rows: { id: string }[] = await this.m
        .createQueryBuilder(CategoryEntity, 'c')
        .select('c.id', 'id')
        .where('c.parent_id IN (:...ids)', { ids: level })
        .andWhere('c.deleted = 0')
        .getRawMany();
      level = rows.map((r) => r.id).filter((id) => !all.has(id));
      level.forEach((id) => all.add(id));
    }
    return [...all];
  }

  /** Notification (base + WebSocket + push) au créateur de la campagne — ne lève jamais d'erreur */
  async notify(userId: string | null | undefined, key: string, params: Record<string, any>, data: Record<string, any>, lang = 'fr') {
    if (!userId) return;
    const title = this.t(`ads.notif.${key}.title`, lang, params);
    const body = this.t(`ads.notif.${key}.body`, lang, params);
    const payload: Record<string, any> = { category: 'ads', event: key, ...data };
    try {
      await this.notifications.sendAndSaveNotificationToUsers([userId], title, body, NotificationType.AD_UPDATE, payload);
    } catch (e: any) {
      this.logger.warn(`Notification publicité non enregistrée: ${e?.message}`);
    }
    void this.fcm
      .sendPushToUsers([userId], title, body, { type: NotificationType.AD_UPDATE, ...payload }, { tag: data.campaignId ? `ad-${data.campaignId}` : undefined })
      .catch((e) => this.logger.warn(`Push publicité: ${e?.message}`));
  }
}
