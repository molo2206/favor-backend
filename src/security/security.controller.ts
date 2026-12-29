import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { RolesGuard } from 'src/users/utility/decorators/roles.guard';
import { Roles } from 'src/users/utility/decorators/roles.decorator';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { AdminTwoFactorService } from './admin-two-factor.service';
import { SecurityAlertService } from './security-alert.service';
import { SecurityMonitorService } from './security-monitor.service';
import { isDisposableEmail } from './disposable-email.util';

/**
 * 🛡️ TABLEAU DE BORD SÉCURITÉ — SUPER_ADMIN uniquement (préfixe /api/v1/security)
 *  GET  overview                     résumé 24 h : alertes par type, dernières alertes, admins (2FA, adresse jetable),
 *                                    fidélités versées / refusées, liaisons F-Pay modifiées (7 jours), réglages
 *  GET  alerts?page&limit&type&severity   historique des alertes
 *  GET  loyalty-payouts?page&limit&status  fidélités (SENT, REFUSED, FAILED, RESERVED) avec le motif
 *  GET  fpay-links?page&limit        historique des liaisons / déliaisons F-Pay
 *  POST admins/:id/reset-2fa         réinitialise la double authentification (téléphone perdu)
 *  POST audit-export { day: 'AAAA-MM-JJ' }   refait la copie du journal d'audit d'un jour
 */
@Controller('security')
@UseGuards(AuthentificationGuard, RolesGuard)
@Roles('SUPER_ADMIN')
export class SecurityController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly twoFactor: AdminTwoFactorService,
    private readonly alerts: SecurityAlertService,
    private readonly monitor: SecurityMonitorService,
  ) {}

  private page(q: any) {
    const limit = Math.min(100, Math.max(1, Number(q?.limit) || 30));
    const page = Math.max(1, Number(q?.page) || 1);
    return { limit, page, offset: (page - 1) * limit };
  }

  @Get('overview')
  async overview() {
    const q = (sql: string, p: any[] = []) => this.dataSource.query(sql, p).catch(() => []);
    const [byType, latest, admins, loyalty, links] = await Promise.all([
      q('SELECT `type`, `severity`, COUNT(*) AS `count` FROM `security_alerts` WHERE `createdAt` >= UTC_TIMESTAMP() - INTERVAL 1 DAY GROUP BY `type`, `severity` ORDER BY `count` DESC'),
      q('SELECT `id`, `type`, `severity`, `title`, `message`, `userId`, `ip`, `createdAt` FROM `security_alerts` ORDER BY `createdAt` DESC LIMIT 20'),
      q("SELECT `id`, `email`, `phone`, `role`, `isActive`, `isTwoFAEnabled`, `createdAt` FROM `users` WHERE `role` IN ('ADMIN', 'SUPER_ADMIN') AND (`deleted` = 0 OR `deleted` IS NULL) ORDER BY `createdAt` DESC"),
      q('SELECT `status`, `currency`, COUNT(*) AS `count`, COALESCE(SUM(`amount`), 0) AS `amount` FROM `loyalty_payouts` WHERE `createdAt` >= UTC_TIMESTAMP() - INTERVAL 1 DAY GROUP BY `status`, `currency`'),
      q("SELECT COUNT(*) AS `n` FROM `fpay_link_history` WHERE `createdAt` >= UTC_TIMESTAMP() - INTERVAL 7 DAY AND (`action` = 'UNLINK' OR `oldFpayUserId` IS NOT NULL)"),
    ]);
    return {
      success: true,
      data: {
        alerts24h: byType.map((r: any) => ({ type: r.type, severity: r.severity, count: Number(r.count) })),
        latestAlerts: latest,
        admins: admins.map((a: any) => ({
          id: a.id,
          email: a.email,
          phone: a.phone,
          role: a.role,
          active: !!Number(a.isActive),
          twoFactorEnabled: !!Number(a.isTwoFAEnabled),
          disposableEmail: isDisposableEmail(a.email),
          createdAt: a.createdAt,
        })),
        loyalty24h: loyalty.map((r: any) => ({ status: r.status, currency: r.currency, count: Number(r.count), amount: Number(r.amount) })),
        fpayLinkChanges7d: Number(links?.[0]?.n) || 0,
        settings: {
          admin2fa: this.twoFactor.mode,
          proxyBlock: String(process.env.PROXY_BLOCK_MODE ?? 'log'),
          proxyBlockOnlyPaths: String(process.env.PROXY_BLOCK_ONLY_PATHS ?? ''),
          loyaltyPayoutsEnabled: String(process.env.LOYALTY_PAYOUTS_ENABLED ?? 'false') === 'true',
          otpDigits: Number(process.env.OTP_DIGITS) || 6,
          alertEmails: String(process.env.SECURITY_ALERT_EMAILS ?? '').split(',').filter(Boolean).length,
          alertWhatsapp: String(process.env.SECURITY_ALERT_WHATSAPP ?? '').split(',').filter(Boolean).length,
        },
      },
    };
  }

  @Get('alerts')
  async list(@Query() q: any) {
    const { limit, page, offset } = this.page(q);
    const where: string[] = [];
    const params: any[] = [];
    if (q?.type) {
      where.push('`type` = ?');
      params.push(String(q.type));
    }
    if (q?.severity) {
      where.push('`severity` = ?');
      params.push(String(q.severity).toUpperCase());
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [rows, [c]] = await Promise.all([
      this.dataSource.query(`SELECT * FROM \`security_alerts\` ${w} ORDER BY \`createdAt\` DESC LIMIT ${limit} OFFSET ${offset}`, params),
      this.dataSource.query(`SELECT COUNT(*) AS \`n\` FROM \`security_alerts\` ${w}`, params),
    ]);
    return { success: true, data: rows, meta: { total: Number(c?.n) || 0, page, limit } };
  }

  @Get('loyalty-payouts')
  async loyalty(@Query() q: any) {
    const { limit, page, offset } = this.page(q);
    const params: any[] = [];
    let w = '';
    if (q?.status) {
      w = 'WHERE p.`status` = ?';
      params.push(String(q.status).toUpperCase());
    }
    const [rows, [c]] = await Promise.all([
      this.dataSource.query(
        `SELECT p.*, u.\`email\` AS \`beneficiaryEmail\`, u.\`phone\` AS \`beneficiaryPhone\` FROM \`loyalty_payouts\` p LEFT JOIN \`users\` u ON u.\`id\` = p.\`beneficiaryUserId\` ${w} ORDER BY p.\`createdAt\` DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      this.dataSource.query(`SELECT COUNT(*) AS \`n\` FROM \`loyalty_payouts\` p ${w}`, params),
    ]);
    return { success: true, data: rows, meta: { total: Number(c?.n) || 0, page, limit } };
  }

  @Get('fpay-links')
  async links(@Query() q: any) {
    const { limit, page, offset } = this.page(q);
    const [rows, [c]] = await Promise.all([
      this.dataSource.query(
        `SELECT h.*, u.\`email\`, u.\`phone\`, u.\`role\` FROM \`fpay_link_history\` h LEFT JOIN \`users\` u ON u.\`id\` = h.\`userId\` ORDER BY h.\`createdAt\` DESC LIMIT ${limit} OFFSET ${offset}`,
      ),
      this.dataSource.query('SELECT COUNT(*) AS `n` FROM `fpay_link_history`'),
    ]);
    return { success: true, data: rows, meta: { total: Number(c?.n) || 0, page, limit } };
  }

  @Post('admins/:id/reset-2fa')
  async reset(@Param('id') id: string, @CurrentUser() me: any, @Req() req: any) {
    const [u] = await this.dataSource.query('SELECT `id`, `email`, `role` FROM `users` WHERE `id` = ? LIMIT 1', [id]);
    if (!u) throw new NotFoundException('Compte introuvable');
    await this.twoFactor.reset(id);
    await this.dataSource.query('UPDATE `user_sessions` SET `revokedAt` = UTC_TIMESTAMP() WHERE `userId` = ? AND `revokedAt` IS NULL', [id]).catch(() => undefined);
    await this.alerts.raise({
      type: 'ADMIN_2FA_RESET',
      severity: 'WARNING',
      title: 'Double authentification réinitialisée',
      message: `${me?.email ?? me?.id} a réinitialisé la 2FA de ${u.email ?? id} (${u.role}).`,
      userId: id,
      ip: req?.ip ?? null,
      dedupKey: `2fa-reset:${id}:${Date.now()}`,
    });
    return { success: true, message: 'Double authentification réinitialisée : elle sera réactivée à la prochaine connexion (code e-mail + application).' };
  }

  @Post('audit-export')
  async exportDay(@Body() body: { day?: string }) {
    const day = String(body?.day ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('day attendu au format AAAA-MM-JJ');
    const start = new Date(`${day}T00:00:00.000Z`);
    const res = await this.monitor.exportRange(start, new Date(start.getTime() + 86400000));
    return { success: true, data: res };
  }
}
