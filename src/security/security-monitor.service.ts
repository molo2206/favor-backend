import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { createHash } from 'crypto';
import { gzipSync } from 'zlib';
import * as fs from 'fs';
import * as path from 'path';
import { MailService } from 'src/email/email.service';
import { SecurityAlertService } from './security-alert.service';
import { isDisposableEmail } from './disposable-email.util';

/**
 * 🛡️ SURVEILLANCE AUTOMATIQUE
 *  - Toutes les 5 minutes : liste des comptes ADMIN / SUPER_ADMIN comparée à la précédente.
 *    Nouveau compte admin (même créé directement en base) → alerte CRITICAL ; adresse jetable → alerte.
 *  - Chaque nuit à 01:15 (UTC) : copie du journal d'audit de la veille (audit_logs + security_alerts),
 *    compressée (.jsonl.gz) avec son empreinte SHA-256 :
 *       AUDIT_EXPORT_DIR    dossier local (défaut /var/backups/favor-audit)
 *       AUDIT_EXPORT_EMAILS envoyée en pièce jointe hors du serveur (≤ AUDIT_EXPORT_MAX_MB, 15 Mo par défaut)
 *    L'empreinte est aussi enregistrée dans security_alerts (type AUDIT_EXPORT) : une copie modifiée se repère.
 *  SECURITY_MONITOR=false pour tout désactiver.
 */
@Injectable()
export class SecurityMonitorService {
  private readonly logger = new Logger('SecurityMonitor');

  constructor(
    private readonly dataSource: DataSource,
    private readonly alerts: SecurityAlertService,
    @Optional() private readonly mail?: MailService,
  ) {}

  private get enabled() {
    return String(process.env.SECURITY_MONITOR ?? 'true').toLowerCase() !== 'false';
  }

  private async getState(key: string): Promise<string | null> {
    const [r] = await this.dataSource.query('SELECT `v` FROM `security_state` WHERE `k` = ? LIMIT 1', [key]);
    return r?.v ?? null;
  }

  private async setState(key: string, value: string) {
    await this.dataSource.query(
      'INSERT INTO `security_state` (`k`, `v`, `updatedAt`) VALUES (?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE `v` = VALUES(`v`), `updatedAt` = UTC_TIMESTAMP()',
      [key, value],
    );
  }

  // ------------------------------------------------------------
  // Comptes administrateurs
  // ------------------------------------------------------------
  @Cron('*/5 * * * *')
  async checkAdmins() {
    if (!this.enabled) return;
    try {
      const rows: any[] = await this.dataSource.query(
        "SELECT `id`, `email`, `phone`, `role` FROM `users` WHERE `role` IN ('ADMIN', 'SUPER_ADMIN') AND (`deleted` = 0 OR `deleted` IS NULL)",
      );
      const current = rows.map((r) => `${r.id}:${r.role}`).sort();
      const prevRaw = await this.getState('admin_set');
      await this.setState('admin_set', JSON.stringify(current));
      if (prevRaw == null) return; // premier passage : état de référence
      const prev = new Set<string>(JSON.parse(prevRaw));
      for (const r of rows) {
        if (prev.has(`${r.id}:${r.role}`)) continue;
        await this.alerts.raise({
          type: 'ADMIN_ROLE_GRANTED',
          severity: 'CRITICAL',
          title: `Nouveau compte ${r.role}`,
          message: `${r.email ?? r.phone ?? r.id} est maintenant ${r.role}.${isDisposableEmail(r.email) ? ' ⚠️ Adresse e-mail JETABLE.' : ''} Si ce n'est pas vous, désactivez ce compte immédiatement.`,
          userId: r.id,
          dedupKey: `role:${r.id}:${r.role}`,
        });
      }
      const now = new Set(current);
      const removed = [...prev].filter((x) => !now.has(x));
      if (removed.length) {
        await this.alerts.raise({
          type: 'ADMIN_ROLE_REMOVED',
          severity: 'WARNING',
          title: 'Comptes qui ne sont plus administrateurs',
          message: removed.join(', '),
          dedupKey: `removed:${removed.join(',')}`,
        });
      }
    } catch (e: any) {
      this.logger.warn(`Surveillance admins : ${e?.message}`);
    }
  }

  // ------------------------------------------------------------
  // Copie nocturne du journal d'audit
  // ------------------------------------------------------------
  @Cron('15 1 * * *')
  async nightlyExport() {
    if (!this.enabled) return;
    const end = new Date();
    end.setUTCHours(0, 0, 0, 0);
    const start = new Date(end.getTime() - 86400000);
    await this.exportRange(start, end).catch((e) => this.logger.error(`Copie du journal d'audit : ${e?.message}`));
  }

  async exportRange(start: Date, end: Date): Promise<{ file: string; sha256: string; rows: number; emailed: boolean }> {
    const lines: string[] = [];
    let rows = 0;
    for (const table of ['audit_logs', 'security_alerts']) {
      let offset = 0;
      for (;;) {
        const batch: any[] = await this.dataSource
          .query(`SELECT * FROM \`${table}\` WHERE \`createdAt\` >= ? AND \`createdAt\` < ? ORDER BY \`createdAt\`, \`id\` LIMIT 5000 OFFSET ${offset}`, [start, end])
          .catch(() => []);
        for (const r of batch) lines.push(JSON.stringify({ table, ...r }));
        rows += batch.length;
        if (batch.length < 5000) break;
        offset += 5000;
      }
    }
    const day = start.toISOString().slice(0, 10);
    const gz = gzipSync(Buffer.from(lines.join('\n'), 'utf8'));
    const sha256 = createHash('sha256').update(gz).digest('hex');
    const dir = process.env.AUDIT_EXPORT_DIR || '/var/backups/favor-audit';
    const file = path.join(dir, `audit-${day}.jsonl.gz`);
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, gz, { mode: 0o600 });
      fs.writeFileSync(`${file}.sha256`, `${sha256}  ${path.basename(file)}\n`, { mode: 0o600 });
    } catch (e: any) {
      this.logger.warn(`Copie locale impossible (${dir}) : ${e?.message}`);
    }

    let emailed = false;
    const to = String(process.env.AUDIT_EXPORT_EMAILS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const maxMb = Number(process.env.AUDIT_EXPORT_MAX_MB) || 15;
    for (const t of to) {
      const tooBig = gz.length > maxMb * 1024 * 1024;
      const html = `<p>Journal d'audit Favor Help du ${day} (UTC) : ${rows} ligne(s).</p><p>SHA-256 : <code>${sha256}</code></p>` +
        (tooBig ? `<p>Fichier trop gros pour l'e-mail (${(gz.length / 1048576).toFixed(1)} Mo) : copie locale ${file}.</p>` : '');
      try {
        if (tooBig || !this.mail) await this.mail?.sendRawHtml(t, `[Audit Favor Help] ${day}`, html);
        else await this.mail.sendRawHtmlWithAttachment(t, `[Audit Favor Help] ${day}`, html, gz, path.basename(file), 'application/gzip');
        emailed = true;
      } catch (e: any) {
        this.logger.warn(`Copie du journal non envoyée à ${t} : ${e?.message}`);
      }
    }

    await this.alerts.raise({
      type: 'AUDIT_EXPORT',
      severity: 'INFO',
      title: `Copie du journal d'audit du ${day}`,
      message: `${rows} ligne(s), SHA-256 ${sha256}${emailed ? ', envoyée par e-mail' : ''}.`,
      details: { day, rows, sha256, file, emailed },
      dedupKey: `audit-export:${day}:${sha256}`,
    });
    // Journal vidé ? (incident du 28/12/2026 : audit_logs effacé)
    if (rows === 0) {
      await this.alerts.raise({
        type: 'AUDIT_EMPTY',
        severity: 'CRITICAL',
        title: "Journal d'audit vide",
        message: `Aucune entrée d'audit le ${day} : vérifiez que le journal n'a pas été effacé.`,
        dedupKey: `audit-empty:${day}`,
      });
    }
    return { file, sha256, rows, emailed };
  }
}
