import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';

/**
 * 📲 WhatsApp Cloud API (Meta Graph API).
 * Config via .env — JAMAIS de token en dur :
 *   WHATSAPP_ACCESS_TOKEN=...            (token d'accès Meta)
 *   WHATSAPP_PHONE_NUMBER_ID=...         (ex: 1079732078567439)
 *   WHATSAPP_API_VERSION=v25.0           (optionnel, défaut v25.0)
 *   WHATSAPP_DEFAULT_TEMPLATE_LANG=fr    (optionnel, défaut en_US)
 *
 * Dégradation douce : si la config manque, le service ne plante pas —
 * il journalise et renvoie false (les envois WhatsApp sont simplement ignorés).
 */
@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);
  private readonly client: AxiosInstance | null = null;
  private readonly phoneNumberId: string | null = null;
  private readonly apiVersion: string;
  private readonly defaultTemplateLang: string;

  constructor(private readonly configService: ConfigService) {
    const token = this.configService.get<string>('WHATSAPP_ACCESS_TOKEN');
    const phoneNumberId = this.configService.get<string>('WHATSAPP_PHONE_NUMBER_ID');
    this.apiVersion = this.configService.get<string>('WHATSAPP_API_VERSION') || 'v25.0';
    this.defaultTemplateLang = this.configService.get<string>('WHATSAPP_DEFAULT_TEMPLATE_LANG') || 'en_US';

    if (!token || !phoneNumberId) {
      this.logger.warn(
        'WhatsApp désactivé : WHATSAPP_ACCESS_TOKEN et/ou WHATSAPP_PHONE_NUMBER_ID absents du .env.',
      );
      return;
    }

    this.phoneNumberId = phoneNumberId;
    this.client = axios.create({
      baseURL: `https://graph.facebook.com/${this.apiVersion}/${phoneNumberId}/messages`,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    });
  }

  /** WhatsApp est-il configuré et prêt ? */
  isEnabled(): boolean {
    return !!this.client;
  }

  /** Normalise un numéro pour l'API (chiffres uniquement, ex: 243979649404). */
  private normalize(phone?: string | null): string | null {
    if (!phone) return null;
    const digits = String(phone).replace(/[^\d]/g, '');
    return digits.length >= 8 ? digits : null;
  }

  /**
   * Envoie un message TEXTE libre.
   * ⚠️ WhatsApp n'autorise le texte libre QUE dans la fenêtre de 24 h après un message du client.
   *    Hors de cette fenêtre, utilisez sendTemplate() (modèle approuvé).
   */
  async sendText(to: string, message: string): Promise<boolean> {
    if (!this.client) return false;
    const dest = this.normalize(to);
    if (!dest || !message?.trim()) return false;
    try {
      const { data } = await this.client.post('', {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: dest,
        type: 'text',
        text: { preview_url: false, body: message },
      });
      this.logger.log(`WhatsApp texte envoyé à ${dest} (id: ${data?.messages?.[0]?.id ?? '?'})`);
      return true;
    } catch (error: any) {
      this.logger.error(
        `WhatsApp texte -> ${dest} : ${error?.response?.data?.error?.message || error.message}`,
      );
      return false;
    }
  }

  /**
   * Envoie un message TEMPLATE pré-approuvé (fonctionne hors fenêtre 24 h).
   * @param to        numéro destinataire
   * @param name      nom du template (ex: 'hello_world')
   * @param langCode  code langue du template (ex: 'en_US', 'fr')
   * @param components composants dynamiques (variables), optionnel
   */
  async sendTemplate(
    to: string,
    name: string,
    langCode?: string,
    components?: any[],
  ): Promise<boolean> {
    if (!this.client) return false;
    const dest = this.normalize(to);
    if (!dest || !name) return false;
    try {
      const template: any = {
        name,
        language: { code: langCode || this.defaultTemplateLang },
      };
      if (components?.length) template.components = components;

      const { data } = await this.client.post('', {
        messaging_product: 'whatsapp',
        to: dest,
        type: 'template',
        template,
      });
      this.logger.log(`WhatsApp template "${name}" envoyé à ${dest} (id: ${data?.messages?.[0]?.id ?? '?'})`);
      return true;
    } catch (error: any) {
      this.logger.error(
        `WhatsApp template "${name}" -> ${dest} : ${error?.response?.data?.error?.message || error.message}`,
      );
      return false;
    }
  }

  /**
   * 📲 Envoi d'un OTP via le template `otp_code` (délivré même hors fenêtre 24 h).
   *   Template Meta attendu :
   *     - body : {{1}} = code, {{2}} = durée de validité (minutes)
   *     - bouton URL (copier le code) : paramètre = code
   * @param to      numéro destinataire
   * @param code    code OTP
   * @param minutes durée de validité affichée (défaut 5)
   */
  async sendOtp(
    to: string,
    code: string | number,
    minutes: number = 5,
    opts?: { templateName?: string; langCode?: string },
  ): Promise<boolean> {
    const name =
      opts?.templateName ||
      this.configService.get<string>('WHATSAPP_OTP_TEMPLATE') ||
      'otp_code';
    const langCode =
      opts?.langCode ||
      this.configService.get<string>('WHATSAPP_OTP_TEMPLATE_LANG') ||
      'en_US';

    // Le nombre de paramètres DOIT correspondre EXACTEMENT au template défini dans Meta.
    //   WHATSAPP_OTP_INCLUDE_MINUTES = true  -> corps = {{1}} code + {{2}} minutes
    //   WHATSAPP_OTP_INCLUDE_MINUTES = false -> corps = {{1}} code seul   (défaut : template Authentication standard)
    //   WHATSAPP_OTP_INCLUDE_BUTTON  = false -> pas de bouton « copier le code »
    const includeMinutes =
      String(this.configService.get<string>('WHATSAPP_OTP_INCLUDE_MINUTES') ?? 'true').toLowerCase() === 'true';
    const includeButton =
      String(this.configService.get<string>('WHATSAPP_OTP_INCLUDE_BUTTON') ?? 'true').toLowerCase() === 'true';

    const bodyParams: any[] = [{ type: 'text', text: String(code) }];
    if (includeMinutes) bodyParams.push({ type: 'text', text: String(minutes) });

    const components: any[] = [{ type: 'body', parameters: bodyParams }];
    if (includeButton) {
      components.push({
        type: 'button',
        sub_type: 'url',
        index: '0',
        parameters: [{ type: 'text', text: String(code) }],
      });
    }
    return this.sendTemplate(to, name, langCode, components);
  }

  /**
   * Helper « best effort » non bloquant : tente le texte libre, ne lève jamais d'exception.
   * À utiliser dans les flux SMS/notifications pour ne pas bloquer l'envoi principal.
   */
  async safeSendText(to?: string | null, message?: string | null): Promise<void> {
    try {
      if (this.client && to && message) await this.sendText(to, message);
    } catch {
      /* best effort : on n'interrompt jamais le flux appelant */
    }
  }
}
