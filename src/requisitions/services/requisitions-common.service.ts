import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NotificationsService } from 'src/notification/notifications.service';
import { FcmService } from 'src/notification/fcm.service';
import { NotificationType } from 'src/notification/type/notification.type';
import { ClientRequisition } from '../entities/requisition.entity';
import { ClientRequisitionEvent } from '../entities/requisition-event.entity';

export const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;

export function reqReference(prefix: string): string {
  const d = new Date();
  const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${prefix}-${day}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export function reqPage(page?: number, limit?: number, max = 100) {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(max, Math.max(1, Number(limit) || 20));
  return { page: p, limit: l, skip: (p - 1) * l };
}

/** Briques communes : base, historique, notifications au client */
@Injectable()
export class RequisitionsCommonService {
  private readonly logger = new Logger('Requisitions');

  constructor(
    @InjectDataSource() readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
    private readonly fcm: FcmService,
  ) {}

  get m() {
    return this.dataSource.manager;
  }

  async load(id: string): Promise<ClientRequisition> {
    const r = await this.m.findOne(ClientRequisition, { where: { id } });
    if (!r) throw new NotFoundException('Réquisition introuvable.');
    return r;
  }

  /**
   * 🏢 Seule une entreprise FavorGroup (company.typePlatform = 'FavorGroup') qui a ELLE-MÊME la permission
   * RELEASED_REQUISITIONS (company_has_resource, active) traite les réquisitions.
   * L'utilisateur doit en plus avoir la permission (vérifiée par le guard).
   */
  async assertGroupCompany(companyId: string) {
    const rows = await this.dataSource.query('SELECT typePlatform FROM company WHERE id = ? LIMIT 1', [companyId]);
    if (!rows[0] || String(rows[0].typePlatform) !== 'FavorGroup') {
      throw new ForbiddenException('Les réquisitions sont traitées seulement par le service commercial de Favor Group.');
    }
    const perm = await this.dataSource.query(
      `SELECT 1 FROM company_has_resource chr JOIN resources rs ON rs.id = chr.resourceId
        WHERE chr.companyId = ? AND rs.name = 'RELEASED_REQUISITIONS' AND chr.status = 1 AND (chr.can_read = 1 OR chr.can_manage = 1)
        LIMIT 1`,
      [companyId],
    );
    if (!perm[0]) throw new ForbiddenException("Votre entreprise n'a pas la permission « Réquisitions ».");
  }

  /**
   * Réquisition vue par le service commercial de Favor Group (toutes, directement dès leur création).
   * write = true : refusée si le service commercial a déjà validé la fin du traitement.
   */
  async loadForCompany(id: string, companyId: string, write = true): Promise<ClientRequisition> {
    await this.assertGroupCompany(companyId);
    const r = await this.m.findOne(ClientRequisition, { where: { id } });
    if (!r) throw new NotFoundException('Réquisition introuvable.');
    if (write && r.commercialClosedAt) throw new BadRequestException('Traitement terminé : cette réquisition est en lecture seule.');
    return r;
  }

  /** Utilisateurs d'une entreprise (propriétaire et membres) — pour prévenir un fournisseur */
  async companyUserIds(companyId: string, limit = 50): Promise<string[]> {
    const rows = await this.dataSource.query('SELECT DISTINCT userId AS id FROM user_has_company WHERE companyId = ? AND userId IS NOT NULL LIMIT ?', [companyId, limit]);
    return rows.map((x: any) => String(x.id)).filter(Boolean);
  }

  /** Notification à des utilisateurs (application + push) — n'échoue jamais */
  async notifyUsers(ids: string[], title: string, body: string, payload: Record<string, any>, tag: string) {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return;
    try {
      await this.notifications.sendAndSaveNotificationToUsers(list, title, body, NotificationType.ORDER_UPDATED, payload);
      void this.fcm
        .sendPushToUsers(list, title, body, { type: NotificationType.ORDER_UPDATED, ...payload }, { tag })
        .catch((e) => this.logger.warn(`Push réquisition: ${e?.message}`));
    } catch (e: any) {
      this.logger.warn(`Notification réquisition non envoyée: ${e?.message}`);
    }
  }

  /** Notification au service commercial de Favor Group : l'agent attribué, sinon ceux qui ont la permission — n'échoue jamais */
  async notifyCompany(r: ClientRequisition, title: string, body: string, event: string) {
    if (r.commercialClosedAt) return;
    try {
      let ids: string[] = r.assignedToId ? [r.assignedToId] : [];
      if (!ids.length) {
        const rows = await this.dataSource.query(
          `SELECT DISTINCT uhc.userId AS id
             FROM company_has_user_resource chur
             JOIN user_has_company uhc ON uhc.id = chur.userCompanyId
             JOIN resources rs ON rs.id = chur.resourceId
             JOIN company c ON c.id = uhc.companyId
             JOIN company_has_resource chr ON chr.companyId = c.id AND chr.resourceId = rs.id AND chr.status = 1 AND (chr.can_read = 1 OR chr.can_manage = 1)
            WHERE c.typePlatform = 'FavorGroup' AND rs.name = 'RELEASED_REQUISITIONS' AND chur.status = 1 AND (chur.can_read = 1 OR chur.can_manage = 1)
            LIMIT 50`,
        );
        ids = rows.map((x: any) => String(x.id)).filter(Boolean);
      }
      if (!ids.length) return;
      const payload = { category: 'requisition', event, requisitionId: r.id, reference: r.reference, scope: 'commercial' };
      await this.notifications.sendAndSaveNotificationToUsers(ids, title, body, NotificationType.ORDER_UPDATED, payload);
      void this.fcm
        .sendPushToUsers(ids, title, body, { type: NotificationType.ORDER_UPDATED, ...payload }, { tag: `req-co-${r.id}` })
        .catch((e) => this.logger.warn(`Push réquisition (entreprise): ${e?.message}`));
    } catch (e: any) {
      this.logger.warn(`Notification réquisition (entreprise) non envoyée: ${e?.message}`);
    }
  }

  /** Ajoute une ligne à l'historique (n'échoue jamais) */
  async event(requisitionId: string, type: string, message: string | null, userId: string | null, visibleToClient = true, data: Record<string, any> | null = null) {
    try {
      await this.m.save(ClientRequisitionEvent, this.m.create(ClientRequisitionEvent, { requisitionId, type, message, userId, visibleToClient, data }));
    } catch (e: any) {
      this.logger.warn(`Historique réquisition non enregistré: ${e?.message}`);
    }
  }

  /** Notification au client (application + push) — n'échoue jamais */
  async notifyClient(r: ClientRequisition, title: string, body: string, event: string, extra: Record<string, any> = {}) {
    if (!r.clientUserId) return;
    const payload = { category: 'requisition', event, requisitionId: r.id, reference: r.reference, ...extra };
    try {
      await this.notifications.sendAndSaveNotificationToUsers([r.clientUserId], title, body, NotificationType.ORDER_UPDATED, payload);
    } catch (e: any) {
      this.logger.warn(`Notification réquisition non enregistrée: ${e?.message}`);
    }
    void this.fcm
      .sendPushToUsers([r.clientUserId], title, body, { type: NotificationType.ORDER_UPDATED, ...payload }, { tag: `req-${r.id}` })
      .catch((e) => this.logger.warn(`Push réquisition: ${e?.message}`));
  }

  /** Noms des utilisateurs (agents, clients) */
  async userNames(ids: (string | null | undefined)[]): Promise<Map<string, any>> {
    const list = [...new Set(ids.filter(Boolean) as string[])];
    if (!list.length) return new Map();
    const rows = await this.dataSource.query(`SELECT id, fullName, phone, email FROM users WHERE id IN (${list.map(() => '?').join(',')})`, list);
    return new Map(rows.map((u: any) => [String(u.id), u]));
  }
}
