import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { timingSafeEqual } from 'crypto';
import * as speakeasy from 'speakeasy';
import * as qrcode from 'qrcode';
import { UserEntity } from 'src/users/entities/user.entity';
import { OtpEntity } from 'src/otp/entities/otp.entity';
import { MailService } from 'src/email/email.service';
import { WhatsAppService } from 'src/notification/whatsapp/whatsapp.service';
import { SecurityAlertService } from './security-alert.service';
import { generateOtpCode } from './otp-code.util';
import { isDisposableEmail } from './disposable-email.util';

/**
 * 🛡️ DOUBLE AUTHENTIFICATION OBLIGATOIRE — selon l'APPLICATION (x-platform), pas le rôle
 *  ADMIN_2FA_MODE=required + ADMIN_2FA_PLATFORMS="group,admin" : tout compte qui se connecte au back-office
 *  Group ou Help doit la passer. ADMIN_2FA_ROLES (facultatif) protège en plus des rôles sur toutes les applications.
 *
 *  Application : Google Authenticator, Microsoft Authenticator, Authy… (code à 6 chiffres, 30 s).
 *  Connexion  POST /users/signin { email, password, totpCode }.
 *  Sans totpCode → 200 { twoFactorRequired: true } (aucun jeton) : le front affiche la saisie du code puis rappelle signin.
 *
 *  Première activation (compte admin sans 2FA), en trois appels à /users/signin (même e-mail + mot de passe) :
 *   1) sans code            → { twoFactorSetupRequired: true, setupCodeSent: true } : code envoyé par e-mail (+ WhatsApp)
 *   2) + setupCode          → { twoFactorSetupRequired: true, secret, otpauthUrl, qrCode } : l'admin scanne le QR code
 *   3) + setupCode + totpCode → 2FA activée, connexion normale (jetons)
 *  Le secret n'est montré qu'après le code e-mail : un mot de passe volé ne suffit pas à enrôler l'appareil d'un pirate.
 *
 *  5 codes faux en 15 minutes → refus 429 pendant 15 minutes + alerte.
 *  Connexion Google / Apple refusée sur ces applications (pas de second facteur).
 *  ADMIN_2FA_MODE=off (défaut) tant que le back-office ne gère pas ces écrans.
 */
@Injectable()
export class AdminTwoFactorService {
  private readonly logger = new Logger('Admin2FA');
  private readonly failures = new Map<string, number[]>();
  private readonly lastSteps = new Map<string, number>();

  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(OtpEntity) private readonly otps: Repository<OtpEntity>,
    private readonly alerts: SecurityAlertService,
    @Optional() private readonly mail?: MailService,
    @Optional() private readonly whatsapp?: WhatsAppService,
  ) {}

  get mode(): 'off' | 'required' {
    return String(process.env.ADMIN_2FA_MODE ?? 'off').toLowerCase() === 'required' ? 'required' : 'off';
  }

  private list(name: string, def: string, upper = false): string[] {
    return String(process.env[name] ?? def)
      .split(',')
      .map((r) => (upper ? r.trim().toUpperCase() : r.trim().toLowerCase()))
      .filter(Boolean);
  }

  /** Applications où la double authentification est exigée (en-tête x-platform) : ADMIN_2FA_PLATFORMS="group,admin" */
  private platforms(): string[] {
    return this.list('ADMIN_2FA_PLATFORMS', 'group,admin');
  }

  /** Facultatif : rôles protégés sur TOUTES les applications (ADMIN_2FA_ROLES, vide par défaut) */
  private roles(): string[] {
    return this.list('ADMIN_2FA_ROLES', '', true);
  }

  /**
   * 🛡️ La double authentification dépend de l'APPLICATION utilisée (x-platform), pas du rôle :
   *    tout compte qui se connecte au back-office Group ou Help (x-platform = group / admin) doit la passer,
   *    quel que soit son rôle. ADMIN_2FA_ROLES peut ajouter des rôles protégés partout (ex. SUPER_ADMIN).
   */
  /**
   * 📱 Applications dispensées de la 2FA pour les comptes ADMIN / SUPER_ADMIN : ADMIN_2FA_EXEMPT_PLATFORMS="mobile".
   *    Ne s'applique jamais à une application du back-office (ADMIN_2FA_PLATFORMS) ni aux routes du back-office.
   */
  isExemptPlatform(platform?: string | null): boolean {
    const p = String(platform ?? '').trim().toLowerCase();
    if (!p || this.platforms().includes(p)) return false;
    return this.list('ADMIN_2FA_EXEMPT_PLATFORMS', '').includes(p);
  }

  /**
   * ⏸️ PAUSE TEMPORAIRE de la 2FA pour une application : ADMIN_2FA_PAUSED_PLATFORMS="group".
   *    Sur cette application : pas de code à la connexion, routes du back-office et droits d'entreprise
   *    accessibles sans 2FA. À RETIRER dès que l'application avec l'écran 2FA est publiée.
   */
  isPausedPlatform(platform?: string | null): boolean {
    const p = String(platform ?? '').trim().toLowerCase();
    return !!p && this.list('ADMIN_2FA_PAUSED_PLATFORMS', '').includes(p);
  }

  isProtected(user: { role?: any }, platform?: string | null): boolean {
    const p = String(platform ?? '').trim().toLowerCase();
    if (this.isPausedPlatform(p)) return false;
    if (p && this.platforms().includes(p)) return true;
    if (this.isExemptPlatform(p)) return false;
    return this.roles().includes(String(user?.role ?? '').toUpperCase());
  }

  /** Rôle dont les droits exigent une session passée par la 2FA (ADMIN_2FA_ROLES), quand ADMIN_2FA_MODE=required */
  roleNeedsMfa(role: any): boolean {
    // Rôles dont les DROITS exigent un jeton passé par la 2FA (par défaut ADMIN, SUPER_ADMIN), quelle que soit l'application
    const r = this.list('ADMIN_RIGHTS_REQUIRE_2FA_ROLES', 'ADMIN,SUPER_ADMIN', true);
    return this.mode === 'required' && r.includes(String(role ?? '').toUpperCase());
  }

  /** Application qui exige une session passée par la 2FA (ADMIN_2FA_PLATFORMS), quand ADMIN_2FA_MODE=required */
  platformNeedsMfa(platform?: string | null): boolean {
    const p = String(platform ?? '').trim().toLowerCase();
    return this.mode === 'required' && !!p && this.platforms().includes(p) && !this.isPausedPlatform(p);
  }

  /** Compte administrateur (pour les adresses e-mail jetables) */
  isProtectedRole(role: any): boolean {
    return ['ADMIN', 'SUPER_ADMIN'].includes(String(role ?? '').toUpperCase());
  }

  private t(lang: string, fr: string, en: string) {
    return String(lang || 'fr').startsWith('en') ? en : fr;
  }

  /** Code TOTP : ±1 période (30 s), un même code n'est accepté qu'une fois */
  private verify(userId: string, secret: string, code: string): boolean {
    const clean = String(code ?? '').replace(/\s/g, '');
    if (!secret || !/^\d{6}$/.test(clean)) return false;
    const step = Math.floor(Date.now() / 30000);
    for (const d of [0, -1, 1]) {
      const s = step + d;
      if ((this.lastSteps.get(userId) ?? -1) >= s) continue;
      const expected = speakeasy.totp({ secret, encoding: 'base32', time: s * 30 });
      if (expected === clean) {
        this.lastSteps.set(userId, s);
        return true;
      }
    }
    return false;
  }

  private recentFailures(userId: string): number {
    const now = Date.now();
    const arr = (this.failures.get(userId) ?? []).filter((t) => now - t < 15 * 60000);
    this.failures.set(userId, arr);
    return arr.length;
  }

  private async fail(user: UserEntity, ip: string | null, lang: string, what: string): Promise<never> {
    const arr = this.failures.get(user.id) ?? [];
    arr.push(Date.now());
    this.failures.set(user.id, arr);
    const left = Math.max(0, 5 - this.recentFailures(user.id));
    if (left <= 2) {
      await this.alerts.raise({
        type: 'ADMIN_2FA_FAILURES',
        severity: 'CRITICAL',
        title: 'Codes de double authentification erronés',
        message: `${user.email ?? user.id} (${user.role}) : mot de passe correct mais ${what} faux. Essais restants : ${left}.`,
        userId: user.id,
        ip,
        dedupKey: `2fa-fail:${user.id}`,
      });
    }
    throw new HttpException(
      { statusCode: 401, message: what === 'setup' ? this.t(lang, 'Code reçu par e-mail incorrect ou expiré.', 'Incorrect or expired e-mail code.') : this.t(lang, 'Code de double authentification incorrect.', 'Incorrect two-factor code.'), attemptsLeft: left },
      HttpStatus.UNAUTHORIZED,
    );
  }

  /** Compte back-office avec une adresse jetable : connexion refusée */
  async assertBackOfficeEmail(user: UserEntity, ip: string | null, lang: string, platform?: string | null) {
    const backOffice = this.isProtectedRole(user.role) || this.platforms().includes(String(platform ?? '').toLowerCase());
    if (!backOffice || !isDisposableEmail(user.email)) return;
    await this.alerts.raise({
      type: 'DISPOSABLE_EMAIL_ADMIN',
      severity: 'CRITICAL',
      title: 'Connexion au back-office refusée : adresse e-mail jetable',
      message: `Le compte ${user.email} (${user.role}, application ${platform ?? '?'}) utilise une adresse jetable. Vérifiez qui l'a créé et bloquez-le si besoin.`,
      userId: user.id,
      ip,
    });
    throw new ForbiddenException(this.t(lang, "Les adresses e-mail temporaires ne sont pas autorisées pour l'administration.", 'Temporary e-mail addresses are not allowed for administration accounts.'));
  }

  /** Connexion Google / Apple : refusée pour les comptes protégés */
  assertSocialLoginAllowed(user: UserEntity, lang: string, platform?: string | null) {
    if (this.mode === 'off' || !this.isProtected(user, platform)) return;
    throw new ForbiddenException(
      this.t(lang, 'Sur cette application, la connexion se fait avec e-mail, mot de passe et code de double authentification.', 'On this application, sign in with e-mail, password and two-factor code.'),
    );
  }

  /**
   * null → la connexion continue. Objet → réponse sans jeton (étape suivante attendue par le front).
   */
  async step(
    user: UserEntity,
    dto: { totpCode?: string; setupCode?: string },
    ip: string | null,
    lang: string,
    platform?: string | null,
  ): Promise<Record<string, any> | null> {
    if (this.mode === 'off' || !this.isProtected(user, platform)) return null;
    if (this.recentFailures(user.id) >= 5) {
      throw new HttpException(
        { statusCode: 429, message: this.t(lang, 'Trop de codes erronés. Réessayez dans 15 minutes.', 'Too many wrong codes. Try again in 15 minutes.') },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const totp = String(dto?.totpCode ?? '').replace(/\s/g, '');
    const fresh = await this.users.findOne({ where: { id: user.id }, select: ['id', 'email', 'phone', 'role', 'isTwoFAEnabled', 'twoFASecret'] as any });
    if (!fresh) return null;

    // --- Déjà activée
    if (fresh.isTwoFAEnabled && fresh.twoFASecret) {
      if (!totp) {
        return { success: false, twoFactorRequired: true, message: this.t(lang, "Saisissez le code à 6 chiffres de votre application d'authentification.", 'Enter the 6-digit code from your authenticator app.') };
      }
      if (!this.verify(fresh.id, fresh.twoFASecret, totp)) await this.fail(fresh, ip, lang, 'code 2FA');
      this.failures.delete(fresh.id);
      return null;
    }

    // --- Première activation
    const setupKey = `2fa-setup:${fresh.id}`;
    const setupCode = String(dto?.setupCode ?? '').trim();

    if (!setupCode) {
      const recent = await this.otps.findOne({ where: { email: setupKey, isUsed: false, createdAt: MoreThan(new Date(Date.now() - 2 * 60000)) } as any });
      if (!recent) {
        const code = generateOtpCode();
        await this.otps.update({ email: setupKey, isUsed: false } as any, { isUsed: true } as any);
        await this.otps.save(this.otps.create({ email: setupKey, otpCode: code, isUsed: false, user: { id: fresh.id } as any } as any));
        if (fresh.email) {
          await this.mail
            ?.sendRawHtml(
              fresh.email,
              'Favor Help — activation de la double authentification',
              `<p>Code d'activation de la double authentification : <b style="font-size:20px">${code}</b></p><p>Valable 10 minutes. Si vous n'êtes pas à l'origine de cette demande, changez votre mot de passe et prévenez l'administrateur.</p>`,
            )
            .catch((e: any) => this.logger.warn(`E-mail 2FA non envoyé : ${e?.message}`));
        }
        if (fresh.phone) await this.whatsapp?.safeSendNotification(fresh.phone, `Favor Help : code d'activation de la double authentification : ${code}`).catch(() => undefined);
      }
      return {
        success: false,
        twoFactorSetupRequired: true,
        setupCodeSent: true,
        message: this.t(lang, 'Double authentification obligatoire : saisissez le code reçu par e-mail pour commencer.', 'Two-factor authentication is required: enter the code sent by e-mail to start.'),
      };
    }

    const otp = await this.otps.findOne({
      where: { email: setupKey, isUsed: false, createdAt: MoreThan(new Date(Date.now() - 10 * 60000)) } as any,
      order: { createdAt: 'DESC' } as any,
    });
    const okCode = !!otp && otp.otpCode.length === setupCode.length && timingSafeEqual(Buffer.from(otp.otpCode), Buffer.from(setupCode));
    if (!okCode) await this.fail(fresh, ip, lang, 'setup');

    if (!totp) {
      // Nouveau secret à chaque étape 2 (un secret n'est jamais réutilisé d'une tentative à l'autre)
      const secret = speakeasy.generateSecret({ name: `Favor Help Admin (${fresh.email ?? fresh.phone ?? fresh.id})`, length: 20 });
      await this.users.update({ id: fresh.id } as any, { twoFASecret: secret.base32, isTwoFAEnabled: false } as any);
      return {
        success: false,
        twoFactorSetupRequired: true,
        secret: secret.base32,
        otpauthUrl: secret.otpauth_url,
        qrCode: await qrcode.toDataURL(secret.otpauth_url as string),
        message: this.t(lang, "Scannez le QR code avec votre application d'authentification, puis saisissez le code à 6 chiffres affiché.", 'Scan the QR code with your authenticator app, then enter the 6-digit code shown.'),
      };
    }

    if (!fresh.twoFASecret || !this.verify(fresh.id, fresh.twoFASecret, totp)) await this.fail(fresh, ip, lang, 'code 2FA');
    await this.otps.update({ id: otp!.id } as any, { isUsed: true } as any);
    await this.users.update({ id: fresh.id } as any, { isTwoFAEnabled: true } as any);
    this.failures.delete(fresh.id);
    await this.alerts.raise({
      type: 'ADMIN_2FA_ENABLED',
      severity: 'WARNING',
      title: 'Double authentification activée',
      message: `${fresh.email ?? fresh.id} (${fresh.role}) a activé la double authentification.`,
      userId: fresh.id,
      ip,
    });
    return null;
  }

  /** SUPER_ADMIN : réinitialiser (téléphone perdu) */
  async reset(userId: string) {
    await this.users.update({ id: userId } as any, { isTwoFAEnabled: false, twoFASecret: null } as any);
    this.failures.delete(userId);
    this.lastSteps.delete(userId);
  }
}
