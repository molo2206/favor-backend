import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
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
   * Réquisition mise à disposition de CETTE entreprise (service commercial).
   * write = true : refusée si le service commercial a déjà validé la fin du traitement.
   */
  async loadForCompany(id: string, companyId: string, write = true): Promise<ClientRequisition> {
    const r = await this.m.findOne(ClientRequisition, { where: { id, availableToCommercial: true, releasedToCommercialCompanyId: companyId } as any });
    if (!r) throw new NotFoundException('Réquisition introuvable ou non mise à disposition de votre entreprise.');
    if (write && r.commercialClosedAt) throw new BadRequestException('Traitement terminé : cette réquisition est en lecture seule.');
    return r;
  }

  /** Notification à l'entreprise qui gère la réquisition : l'agent attribué, sinon son service commercial — n'échoue jamais */
  async notifyCompany(r: ClientRequisition, title: string, body: string, event: string) {
    if (!r.availableToCommercial || !r.releasedToCommercialCompanyId || r.commercialClosedAt) return;
    try {
      let ids: string[] = r.assignedToId ? [r.assignedToId] : [];
      if (!ids.length) {
        const rows = await this.dataSource.query(
          `SELECT DISTINCT uhc.userId AS id
             FROM company_has_user_resource chur
             JOIN user_has_company uhc ON uhc.id = chur.userCompanyId
             JOIN resources rs ON rs.id = chur.resourceId
            WHERE uhc.companyId = ? AND rs.name = 'RELEASED_REQUISITIONS' AND chur.status = 1 AND (chur.can_read = 1 OR chur.can_manage = 1)
            LIMIT 50`,
          [r.releasedToCommercialCompanyId],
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
