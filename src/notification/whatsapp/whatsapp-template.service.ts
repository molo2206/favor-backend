import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WhatsAppTemplateEntity } from './entities/whatsapp-template.entity';
import { WhatsAppService } from './whatsapp.service';

/** Clés d'événement métier gérées (doivent correspondre aux lignes de whatsapp_templates). */
export enum WhatsAppEvent {
  OTP = 'OTP',
  WELCOME = 'WELCOME',
  ORDER_CREATED = 'ORDER_CREATED',
  ORDER_STATUS = 'ORDER_STATUS',
  PAYMENT_SUCCESS = 'PAYMENT_SUCCESS',
  PAYMENT_FAILED = 'PAYMENT_FAILED',
  SHIPMENT_CREATED = 'SHIPMENT_CREATED',
  SHIPMENT_STATUS = 'SHIPMENT_STATUS',
  SHIPMENT_PARTIAL_PAYMENT = 'SHIPMENT_PARTIAL_PAYMENT', // ✅ versement reçu sur l'expédition (payé / reste)
  DELIVERY_UPDATE = 'DELIVERY_UPDATE',
  WAYBILL_RELEASED = 'WAYBILL_RELEASED',
  RIDE_NEW = 'RIDE_NEW',
  RIDE_ACCEPTED = 'RIDE_ACCEPTED',
  RESERVATION_CREATED = 'RESERVATION_CREATED',
  TRIP_REMINDER = 'TRIP_REMINDER',
  PROMOTION = 'PROMOTION',
  NEWSLETTER = 'NEWSLETTER',
}

/**
 * 📲 Envoi de templates WhatsApp piloté par la configuration ADMIN (table whatsapp_templates).
 * Cache en mémoire (rechargé au boot et après toute modification admin).
 */
@Injectable()
export class WhatsAppTemplateService implements OnModuleInit {
  private readonly logger = new Logger(WhatsAppTemplateService.name);
  private cache = new Map<string, WhatsAppTemplateEntity>();

  constructor(
    @InjectRepository(WhatsAppTemplateEntity)
    private readonly repo: Repository<WhatsAppTemplateEntity>,
    private readonly whatsapp: WhatsAppService,
  ) {}

  async onModuleInit() {
    await this.reload();
  }

  /** Recharge le cache depuis la base (appelé au boot et après modif admin). */
  async reload(): Promise<void> {
    try {
      const rows = await this.repo.find();
      this.cache = new Map(rows.map((r) => [r.eventKey, r]));
      this.logger.log(`Templates WhatsApp chargés : ${rows.length}`);
    } catch (e: any) {
      this.logger.warn(`Chargement templates WhatsApp impossible : ${e?.message}`);
    }
  }

  getConfig(eventKey: string): WhatsAppTemplateEntity | undefined {
    return this.cache.get(eventKey);
  }

  /**
   * Envoie le template associé à un ÉVÉNEMENT métier (non bloquant, best-effort).
   * @param eventKey  clé (WhatsAppEvent)
   * @param to        numéro destinataire
   * @param params    valeurs ORDONNÉES des variables de corps ({{1}}, {{2}}, …)
   */
  async sendEvent(
    eventKey: WhatsAppEvent | string,
    to: string | null | undefined,
    params: Array<string | number> = [],
  ): Promise<boolean> {
    if (!this.whatsapp.isEnabled() || !to) return false;
    const cfg = this.cache.get(String(eventKey));
    if (!cfg || !cfg.enabled) return false;

    const body = params.map((p) => ({ type: 'text', text: String(p ?? '') }));
    const components: any[] = [{ type: 'body', parameters: body }];

    if (cfg.hasButton) {
      const idx = Math.max(0, Number(cfg.buttonParamIndex) || 0);
      const btnVal = params[idx] ?? params[0] ?? '';
      components.push({
        type: 'button',
        sub_type: 'url',
        index: '0',
        parameters: [{ type: 'text', text: String(btnVal) }],
      });
    }

    return this.whatsapp.sendTemplate(to, cfg.templateName, cfg.languageCode, components);
  }

  /** Variante non bloquante (ne lève jamais). */
  safeSendEvent(eventKey: WhatsAppEvent | string, to: string | null | undefined, params: Array<string | number> = []) {
    void this.sendEvent(eventKey, to, params).catch(() => undefined);
  }
}
