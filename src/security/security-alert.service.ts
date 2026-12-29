import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { MailService } from 'src/email/email.service';
import { WhatsAppService } from 'src/notification/whatsapp/whatsapp.service';

export type SecurityAlertInput = {
  /** ex. ADMIN_ROLE_GRANTED, LOGIN_BURST, ADMIN_NEW_COUNTRY, LOYALTY_REFUSED, LOYALTY_LARGE, FPAY_LINK_CHANGED */
  type: string;
  severity?: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  message: string;
  userId?: string | null;
  ip?: string | null;
  details?: Record<string, any>;
  /** Anti-doublon : une même clé n'est envoyée qu'une fois par SECURITY_ALERT_COOLDOWN_MIN (15) minutes */
  dedupKey?: string;
};

/**
 * 🛡️ Alertes de sécurité Favor Help.
 *  - Toujours enregistrées dans la table security_alerts (tableau de bord SUPER_ADMIN).
 *  - Envoyées tout de suite :
 *      e-mail    → SECURITY_ALERT_EMAILS   (adresses séparées par des virgules)
 *      WhatsApp  → SECURITY_ALERT_WHATSAPP (numéros séparés par des virgules, modèle WHATSAPP_NOTIF_TEMPLATE)
 *    SECURITY_ALERT_MIN_SEVERITY (WARNING par défaut) : en dessous, seulement enregistrées.
 *  - Jamais bloquant : une erreur d'envoi est seulement écrite dans les journaux.
 */
@Injectable()
export class SecurityAlertService {
  private readonly logger = new Logger('SecurityAlert');
  private readonly sent = new Map<string, number>();

  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly mail?: MailService,
    @Optional() private readonly whatsapp?: WhatsAppService,
  ) {}

  private list(name: string): string[] {
    return String(process.env[name] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private rank(s?: string) {
    return s === 'CRITICAL' ? 3 : s === 'WARNING' ? 2 : 1;
  }

  async raise(a: SecurityAlertInput): Promise<void> {
    const severity = a.severity ?? 'WARNING';
    try {
      const key = a.dedupKey || `${a.type}:${a.userId ?? ''}`;
      const cooldown = (Number(process.env.SECURITY_ALERT_COOLDOWN_MIN) || 15) * 60000;
      const last = this.sent.get(key);
      if (last && Date.now() - last < cooldown) return;
      this.sent.set(key, Date.now());
      if (this.sent.size > 5000) this.sent.clear();

      await this.dataSource
        .query(
          'INSERT INTO `security_alerts` (`id`, `type`, `severity`, `title`, `message`, `userId`, `ip`, `details`, `createdAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())',
          [randomUUID(), a.type.slice(0, 60), severity, a.title.slice(0, 255), a.message.slice(0, 2000), a.userId ?? null, a.ip ? String(a.ip).slice(0, 45) : null, a.details ? JSON.stringify(a.details) : null],
        )
        .catch((e) => this.logger.error(`Alerte non enregistrée (table security_alerts ?) : ${e?.message}`));

      this.logger.warn(`🚨 [${severity}] ${a.type} — ${a.title} — ${a.message}`);
      const min = String(process.env.SECURITY_ALERT_MIN_SEVERITY ?? 'WARNING').toUpperCase();
      if (this.rank(severity) < this.rank(min)) return;

      const text = `🚨 Favor Help — ${a.title}\n${a.message}${a.ip ? `\nIP : ${a.ip}` : ''}\n${new Date().toISOString()}`;
      for (const to of this.list('SECURITY_ALERT_WHATSAPP')) {
        await this.whatsapp?.safeSendNotification(to, text).catch(() => undefined);
      }
      const html = `<h3 style="color:#b00020">${this.esc(a.title)}</h3><p>${this.esc(a.message).replace(/\n/g, '<br>')}</p>` +
        `<p style="color:#666">Type : ${this.esc(a.type)} · Gravité : ${severity}${a.ip ? ` · IP : ${this.esc(a.ip)}` : ''}<br>${new Date().toISOString()}</p>`;
      for (const to of this.list('SECURITY_ALERT_EMAILS')) {
        await this.mail?.sendRawHtml(to, `[Sécurité Favor Help] ${a.title}`, html).catch((e: any) => this.logger.warn(`E-mail d'alerte non envoyé : ${e?.message}`));
      }
    } catch (e: any) {
      this.logger.error(`Alerte ${a.type} : ${e?.message}`);
    }
  }

  private esc(s: string) {
    return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  }
}
