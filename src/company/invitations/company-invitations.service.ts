import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createHash, randomBytes, randomUUID } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { MailService } from 'src/email/email.service';
import { UserEntity } from 'src/users/entities/user.entity';
import { UserRole } from 'src/users/enum/user-role-enum';
import { isDisposableEmail } from 'src/security/disposable-email.util';
import { SecurityAlertService } from 'src/security/security-alert.service';
import { CompanyService } from '../company.service';
import { AssignUserToCompanyDto } from '../dto/assign-user-to-company.dto';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';

/**
 * ✉️ INVITATIONS DES COLLABORATEURS (comme GitHub)
 *
 *  1. Le propriétaire de l'entreprise active (ou un SUPER_ADMIN) invite une adresse e-mail,
 *     avec la branche et les permissions voulues. Personne n'est ajouté tant que l'invité n'a pas accepté.
 *  2. L'invité reçoit un e-mail avec les boutons Accepter / Refuser :
 *       ${INVITATION_URL}?token=…   (défaut : ${FRONTEND_URL}/invitation)
 *     Jeton aléatoire (256 bits), stocké haché (SHA-256), à usage unique, valable INVITATION_TTL_DAYS (7) jours.
 *  3. Acceptation :
 *       - il a un compte : il se connecte avec l'adresse invitée, puis accepte ;
 *       - il n'a pas de compte : il donne nom, téléphone et mot de passe → compte créé (adresse vérifiée par le lien).
 *     Il est alors rattaché à l'entreprise (branche + permissions, sans dépasser celles du propriétaire).
 *     Son rôle ne change pas : il ne devient PAS ADMIN.
 *  Limites : INVITATION_DAILY_LIMIT (30) invitations par entreprise et par jour ; adresses jetables refusées ;
 *  un SUPER_ADMIN peut être invité (01/01/2027) : il doit accepter lui-même, et chaque étape est signalée (WARNING).
 */
@Injectable()
export class CompanyInvitationsService {
  private readonly logger = new Logger('CompanyInvitations');

  constructor(
    private readonly dataSource: DataSource,
    private readonly companies: CompanyService,
    private readonly mail: MailService,
    @Optional() private readonly alerts?: SecurityAlertService,
  ) {}

  // ------------------------------------------------------------
  // Outils
  // ------------------------------------------------------------
  private en(lang?: string) {
    return String(lang || 'fr').startsWith('en');
  }

  private t(lang: string | undefined, fr: string, en: string) {
    return this.en(lang) ? en : fr;
  }

  private hash(token: string) {
    return createHash('sha256').update(String(token ?? '').trim()).digest('hex');
  }

  private ttlDays() {
    return Math.max(1, Number(process.env.INVITATION_TTL_DAYS) || 7);
  }

  /**
   * Lien de l'e-mail : la page d'invitation servie par le backend (boutons Accepter / Refuser fonctionnels).
   *   INVITATION_PAGE_URL = adresse publique de la page, ex. https://api.favorhelp.com/api/v1/company/invitations/page
   *   (sinon APP_URL + /api/v1/company/invitations/page ; INVITATION_URL reste accepté pour une page du front).
   */
  private link(token: string) {
    const base =
      process.env.INVITATION_PAGE_URL ||
      process.env.INVITATION_URL ||
      `${String(process.env.APP_URL || '').replace(/\/+$/, '')}/api/v1/company/invitations/page`;
    return `${base}${base.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
  }

  /** Après accepter / refuser : site Favor Help (test http://localhost:3001/, prod https://www.favorhelp.com/) */
  redirectUrl(): string {
    return String(process.env.INVITATION_REDIRECT_URL || process.env.FRONTEND_URL || 'https://www.favorhelp.com/').trim();
  }

  private normEmail(e?: string | null) {
    return String(e ?? '').trim().toLowerCase();
  }

  private async isOwner(userId: string, companyId: string): Promise<boolean> {
    const [r] = await this.dataSource.query(
      'SELECT 1 AS `ok` FROM `user_has_company` WHERE `userId` = ? AND `companyId` = ? AND `isOwner` = 1 LIMIT 1',
      [userId, companyId],
    );
    return !!r;
  }

  private async assertCanManage(currentUser: UserEntity, companyId: string, lang: string) {
    if (currentUser.role === UserRole.SUPER_ADMIN) return;
    if (!(await this.isOwner(currentUser.id, companyId))) {
      throw new ForbiddenException(
        this.t(lang, "Seul le propriétaire de l'entreprise peut gérer les invitations.", 'Only the company owner can manage invitations.'),
      );
    }
  }

  private async expireOld() {
    await this.dataSource
      .query("UPDATE `company_invitations` SET `status` = 'EXPIRED' WHERE `status` = 'PENDING' AND `expiresAt` < UTC_TIMESTAMP()")
      .catch(() => undefined);
  }

  private async findByToken(token: string) {
    await this.expireOld();
    const [inv] = await this.dataSource.query(
      'SELECT i.*, c.`companyName`, c.`logo` AS `companyLogo`, u.`fullName` AS `inviterName`, u.`role` AS `inviterRole` ' +
        'FROM `company_invitations` i JOIN `company` c ON c.`id` = i.`companyId` LEFT JOIN `users` u ON u.`id` = i.`invitedById` ' +
        'WHERE i.`tokenHash` = ? LIMIT 1',
      [this.hash(token)],
    );
    return inv ?? null;
  }

  private assertUsable(inv: any, lang: string) {
    if (!inv) throw new NotFoundException(this.t(lang, 'Invitation introuvable ou lien invalide.', 'Invitation not found or invalid link.'));
    if (inv.status === 'ACCEPTED') throw new ConflictException(this.t(lang, 'Cette invitation a déjà été acceptée.', 'This invitation has already been accepted.'));
    if (inv.status === 'DECLINED') throw new GoneException(this.t(lang, 'Cette invitation a été refusée.', 'This invitation was declined.'));
    if (inv.status === 'REVOKED') throw new GoneException(this.t(lang, 'Cette invitation a été annulée.', 'This invitation was cancelled.'));
    if (inv.status === 'EXPIRED') throw new GoneException(this.t(lang, 'Cette invitation a expiré. Demandez-en une nouvelle.', 'This invitation has expired. Ask for a new one.'));
  }

  private row(r: any) {
    return {
      id: r.id,
      companyId: r.companyId,
      companyName: r.companyName ?? undefined,
      branchId: r.branchId,
      email: r.email,
      status: r.status as InvitationStatus,
      permissionsCount: Array.isArray(this.parse(r.resources)) ? this.parse(r.resources).length : 0,
      invitedById: r.invitedById,
      inviterName: r.inviterName ?? undefined,
      acceptedUserId: r.acceptedUserId,
      sendCount: Number(r.sendCount) || 0,
      lastSentAt: r.lastSentAt,
      expiresAt: r.expiresAt,
      acceptedAt: r.acceptedAt,
      declinedAt: r.declinedAt,
      revokedAt: r.revokedAt,
      createdAt: r.createdAt,
    };
  }

  private parse(v: any) {
    if (v == null) return null;
    if (typeof v === 'object') return v;
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }

  private esc(s: any) {
    return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  }

  private async sendEmail(inv: { email: string; companyName?: string; inviterName?: string; expiresAt: Date }, token: string, lang: string) {
    const url = this.link(token);
    const company = this.esc(inv.companyName || 'Favor Help');
    const inviter = this.esc(inv.inviterName || this.t(lang, 'Un responsable', 'A manager'));
    const until = new Date(inv.expiresAt).toLocaleDateString(this.en(lang) ? 'en-GB' : 'fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
    // Style « GitHub » avec les couleurs Favor Help : carte centrée, un bouton principal, refus discret
    const en = this.en(lang);
    const T = {
      title: en ? `<b>${inviter}</b> invited you to join <b>${company}</b>` : `<b>${inviter}</b> vous invite à rejoindre <b>${company}</b>`,
      sub: en ? 'You will work with this company on Favor Help, with the access it gives you.' : "Vous travaillerez avec cette entreprise sur Favor Help, avec les accès qu'elle vous donne.",
      accept: en ? 'View invitation' : "Voir l'invitation",
      decline: en ? 'Decline' : 'Refuser',
      noAccount: en ? 'No account yet? You will create one when accepting.' : 'Pas encore de compte ? Vous le créerez en acceptant.',
      expires: en ? `This invitation expires on ${until}.` : `Cette invitation expire le ${until}.`,
      ignore: en ? 'If you were not expecting this invitation, you can ignore this e-mail.' : "Si vous n'attendiez pas cette invitation, vous pouvez ignorer cet e-mail.",
      foot: en ? 'One ecosystem for all your needs' : 'Un seul écosystème pour tous vos besoins',
    };
    const F = 'font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif';
    const html =
      `<div style="background:#F6F8FA;padding:32px 12px;${F};color:#1F2328">` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;border-collapse:collapse">` +
      `<tr><td style="text-align:center;padding:0 0 20px"><span style="display:inline-block;background:#0A1060;color:#fff;font-weight:700;font-size:15px;padding:8px 14px;border-radius:8px">Favor Help</span></td></tr>` +
      `<tr><td style="background:#ffffff;border:1px solid #D1D9E0;border-radius:12px;padding:28px 28px 24px;text-align:center">` +
      `<div style="font-size:20px;line-height:1.4;margin:0 0 8px;font-weight:400">${T.title}</div>` +
      `<div style="color:#59636E;font-size:14px;line-height:1.5;margin:0 0 22px">${T.sub}</div>` +
      `<a href="${url}&action=accept" style="display:inline-block;background:#0118D8;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 22px;border-radius:6px">${T.accept}</a>` +
      `<div style="margin-top:14px;font-size:13px"><a href="${url}&action=decline" style="color:#59636E;text-decoration:underline">${T.decline}</a></div>` +
      `<div style="margin-top:22px;padding-top:16px;border-top:1px solid #EEF1F4;color:#59636E;font-size:12px;line-height:1.5">${T.noAccount}<br>${T.expires}</div>` +
      `</td></tr>` +
      `<tr><td style="text-align:center;color:#59636E;font-size:12px;padding:18px 8px 0;line-height:1.5">${T.ignore}<br><b style="color:#0118D8">Favor Help</b> · ${T.foot}</td></tr>` +
      `</table></div>`;
    await this.mail.sendRawHtml(
      inv.email,
      this.t(lang, `Invitation à rejoindre ${inv.companyName || 'une entreprise'} sur Favor Help`, `Invitation to join ${inv.companyName || 'a company'} on Favor Help`),
      html,
    );
  }

  // ------------------------------------------------------------
  // Côté entreprise
  // ------------------------------------------------------------
  async invite(dto: AssignUserToCompanyDto, currentUser: UserEntity, lang = 'fr') {
    const companyId = currentUser?.activeCompanyId;
    if (!companyId) throw new BadRequestException(this.t(lang, "Aucune entreprise active : choisissez d'abord une entreprise.", 'No active company.'));
    await this.assertCanManage(currentUser, companyId, lang);

    const email = this.normEmail(dto.email);
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BadRequestException(this.t(lang, 'Adresse e-mail invalide.', 'Invalid e-mail address.'));
    if (isDisposableEmail(email)) {
      throw new ForbiddenException(this.t(lang, "Les adresses e-mail temporaires ne peuvent pas être invitées.", 'Temporary e-mail addresses cannot be invited.'));
    }

    const [company] = await this.dataSource.query('SELECT `id`, `companyName` FROM `company` WHERE `id` = ? LIMIT 1', [companyId]);
    if (!company) throw new NotFoundException(this.t(lang, 'Entreprise introuvable.', 'Company not found.'));

    if (dto.branchId) {
      const [b] = await this.dataSource.query('SELECT 1 AS `ok` FROM `branches` WHERE `id` = ? AND `company_id` = ? LIMIT 1', [dto.branchId, companyId]);
      if (!b) throw new BadRequestException(this.t(lang, "Cette branche n'appartient pas à votre entreprise.", 'This branch does not belong to your company.'));
    }

    const [existingUser] = await this.dataSource.query('SELECT `id`, `role` FROM `users` WHERE LOWER(`email`) = ? LIMIT 1', [email]);
    // 👑 SUPER_ADMIN invité : autorisé (il doit accepter lui-même), mais signalé
    if (existingUser?.role === UserRole.SUPER_ADMIN) {
      await this.alerts?.raise({
        type: 'SUPER_ADMIN_INVITED',
        severity: 'WARNING',
        title: `SUPER_ADMIN invité dans ${company.companyName}`,
        message: `${email} (SUPER_ADMIN) a été invité dans ${company.companyName} par ${currentUser.email ?? currentUser.id}.`,
        userId: existingUser.id,
      }).catch(() => undefined);
    }
    if (existingUser) {
      const [member] = await this.dataSource.query('SELECT 1 AS `ok` FROM `user_has_company` WHERE `userId` = ? AND `companyId` = ? LIMIT 1', [existingUser.id, companyId]);
      if (member) throw new ConflictException(this.t(lang, 'Cette personne fait déjà partie de votre entreprise.', 'This person is already a member of your company.'));
    }

    const limit = Math.max(1, Number(process.env.INVITATION_DAILY_LIMIT) || 30);
    const [cnt] = await this.dataSource.query(
      'SELECT COUNT(*) AS `n` FROM `company_invitations` WHERE `companyId` = ? AND `lastSentAt` >= UTC_TIMESTAMP() - INTERVAL 1 DAY',
      [companyId],
    );
    if (Number(cnt?.n) >= limit) {
      throw new HttpException(this.t(lang, `Limite de ${limit} invitations par jour atteinte.`, `Limit of ${limit} invitations per day reached.`), HttpStatus.TOO_MANY_REQUESTS);
    }

    await this.expireOld();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.ttlDays() * 86400000);
    const resources = dto.resources?.length ? JSON.stringify(dto.resources) : null;

    // Invitation déjà en attente pour cette adresse : nouveau lien (l'ancien ne marche plus) et mêmes réglages mis à jour
    const [pending] = await this.dataSource.query(
      "SELECT `id` FROM `company_invitations` WHERE `companyId` = ? AND `email` = ? AND `status` = 'PENDING' LIMIT 1",
      [companyId, email],
    );
    let id: string;
    if (pending) {
      id = pending.id;
      await this.dataSource.query(
        'UPDATE `company_invitations` SET `tokenHash` = ?, `branchId` = ?, `resources` = ?, `invitedById` = ?, `expiresAt` = ?, `lastSentAt` = UTC_TIMESTAMP(), `sendCount` = `sendCount` + 1 WHERE `id` = ?',
        [this.hash(token), dto.branchId ?? null, resources, currentUser.id, expiresAt, id],
      );
    } else {
      id = randomUUID();
      await this.dataSource.query(
        'INSERT INTO `company_invitations` (`id`, `companyId`, `branchId`, `email`, `resources`, `tokenHash`, `status`, `invitedById`, `expiresAt`, `lastSentAt`, `sendCount`, `createdAt`) ' +
          "VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, UTC_TIMESTAMP(), 1, UTC_TIMESTAMP())",
        [id, companyId, dto.branchId ?? null, email, resources, this.hash(token), currentUser.id, expiresAt],
      );
    }

    let emailSent = true;
    try {
      await this.sendEmail({ email, companyName: company.companyName, inviterName: (currentUser as any).fullName, expiresAt }, token, lang);
    } catch (e: any) {
      emailSent = false;
      this.logger.error(`E-mail d'invitation non envoyé à ${email} : ${e?.message}`);
    }

    return {
      message: emailSent
        ? this.t(lang, `Invitation envoyée à ${email}. La personne sera ajoutée quand elle aura accepté.`, `Invitation sent to ${email}. The person will be added once they accept.`)
        : this.t(lang, `Invitation enregistrée, mais l'e-mail n'a pas pu être envoyé. Réessayez avec « Renvoyer ».`, 'Invitation saved but the e-mail could not be sent. Use "Resend".'),
      data: { id, email, status: 'PENDING', expiresAt, emailSent, accountExists: !!existingUser, resent: !!pending },
    };
  }

  async list(currentUser: UserEntity, status: string | undefined, lang = 'fr') {
    const companyId = currentUser?.activeCompanyId;
    if (!companyId) throw new BadRequestException(this.t(lang, 'Aucune entreprise active.', 'No active company.'));
    await this.assertCanManage(currentUser, companyId, lang);
    await this.expireOld();
    const params: any[] = [companyId];
    let w = '';
    if (status) {
      w = ' AND i.`status` = ?';
      params.push(String(status).toUpperCase());
    }
    const rows = await this.dataSource.query(
      'SELECT i.*, u.`fullName` AS `inviterName` FROM `company_invitations` i LEFT JOIN `users` u ON u.`id` = i.`invitedById` ' +
        `WHERE i.\`companyId\` = ?${w} ORDER BY i.\`createdAt\` DESC LIMIT 500`,
      params,
    );
    return { message: 'OK', data: rows.map((r: any) => this.row(r)) };
  }

  private async ownInvitation(id: string, currentUser: UserEntity, lang: string) {
    await this.expireOld();
    const [inv] = await this.dataSource.query(
      'SELECT i.*, c.`companyName` FROM `company_invitations` i JOIN `company` c ON c.`id` = i.`companyId` WHERE i.`id` = ? LIMIT 1',
      [id],
    );
    if (!inv) throw new NotFoundException(this.t(lang, 'Invitation introuvable.', 'Invitation not found.'));
    await this.assertCanManage(currentUser, inv.companyId, lang);
    return inv;
  }

  async resend(id: string, currentUser: UserEntity, lang = 'fr') {
    const inv = await this.ownInvitation(id, currentUser, lang);
    if (!['PENDING', 'EXPIRED'].includes(inv.status)) {
      throw new ConflictException(this.t(lang, 'Seule une invitation en attente ou expirée peut être renvoyée.', 'Only a pending or expired invitation can be resent.'));
    }
    return this.invite(
      { email: inv.email, branchId: inv.branchId ?? undefined, resources: this.parse(inv.resources) ?? undefined } as any,
      { ...currentUser, activeCompanyId: inv.companyId } as any,
      lang,
    );
  }

  async revoke(id: string, currentUser: UserEntity, lang = 'fr') {
    const inv = await this.ownInvitation(id, currentUser, lang);
    if (inv.status !== 'PENDING') throw new ConflictException(this.t(lang, "Cette invitation n'est plus en attente.", 'This invitation is no longer pending.'));
    await this.dataSource.query("UPDATE `company_invitations` SET `status` = 'REVOKED', `revokedAt` = UTC_TIMESTAMP() WHERE `id` = ?", [id]);
    return { message: this.t(lang, 'Invitation annulée.', 'Invitation cancelled.'), data: { id, status: 'REVOKED' } };
  }

  // ------------------------------------------------------------
  // Côté invité
  // ------------------------------------------------------------
  /** Page du lien : ce que l'invité doit voir (sans connexion) */
  async preview(token: string, lang = 'fr') {
    const inv = await this.findByToken(token);
    if (!inv) throw new NotFoundException(this.t(lang, 'Invitation introuvable ou lien invalide.', 'Invitation not found or invalid link.'));
    const [u] = await this.dataSource.query('SELECT `id` FROM `users` WHERE LOWER(`email`) = ? LIMIT 1', [inv.email]);
    return {
      message: 'OK',
      data: {
        email: inv.email,
        companyName: inv.companyName,
        companyLogo: inv.companyLogo ?? null,
        inviterName: inv.inviterName ?? null,
        status: inv.status,
        expiresAt: inv.expiresAt,
        accountExists: !!u,
        // Ce que le front doit faire pour accepter
        nextStep: inv.status !== 'PENDING' ? null : u ? 'LOGIN_THEN_ACCEPT' : 'CREATE_ACCOUNT',
      },
    };
  }

  /** Invitations en attente du compte connecté (à afficher dans l'application) */
  async mine(currentUser: UserEntity, lang = 'fr') {
    await this.expireOld();
    const email = this.normEmail(currentUser?.email);
    if (!email) return { message: 'OK', data: [] };
    const rows = await this.dataSource.query(
      'SELECT i.*, c.`companyName`, u.`fullName` AS `inviterName` FROM `company_invitations` i JOIN `company` c ON c.`id` = i.`companyId` ' +
        "LEFT JOIN `users` u ON u.`id` = i.`invitedById` WHERE i.`email` = ? AND i.`status` = 'PENDING' ORDER BY i.`createdAt` DESC",
      [email],
    );
    return { message: 'OK', data: rows.map((r: any) => this.row(r)) };
  }

  /**
   * Accepter.
   *  - connecté : l'e-mail du compte doit être celui de l'invitation ;
   *  - non connecté et sans compte : body { fullName, phone, password } → compte créé ;
   *  - non connecté avec un compte existant : 409 LOGIN_REQUIRED (se connecter puis réessayer).
   */
  async accept(
    token: string,
    body: { fullName?: string; phone?: string; password?: string },
    currentUser: UserEntity | null | undefined,
    ip: string | null,
    lang = 'fr',
  ) {
    const inv = await this.findByToken(token);
    this.assertUsable(inv, lang);

    let user: UserEntity | null = null;
    let accountCreated = false;

    if (currentUser?.id) {
      if (this.normEmail(currentUser.email) !== inv.email) {
        throw new ForbiddenException(
          this.t(lang, `Cette invitation est destinée à ${inv.email}. Connectez-vous avec ce compte.`, `This invitation is for ${inv.email}. Sign in with that account.`),
        );
      }
      user = await this.dataSource.getRepository(UserEntity).findOne({ where: { id: currentUser.id } });
    } else {
      const existing = await this.dataSource.getRepository(UserEntity).createQueryBuilder('u').where('LOWER(u.email) = :e', { e: inv.email }).getOne();
      if (existing) {
        throw new ConflictException({
          statusCode: 409,
          code: 'LOGIN_REQUIRED',
          message: this.t(lang, `Un compte existe déjà pour ${inv.email} : connectez-vous, puis acceptez l'invitation.`, `An account already exists for ${inv.email}: sign in, then accept.`),
        });
      }
      user = await this.createAccount(inv.email, body, lang);
      accountCreated = true;
    }
    if (!user) throw new NotFoundException(this.t(lang, 'Compte introuvable.', 'Account not found.'));

    // Jeton à usage unique : un seul appel peut le consommer
    const res: any = await this.dataSource.query(
      "UPDATE `company_invitations` SET `status` = 'ACCEPTED', `acceptedAt` = UTC_TIMESTAMP(), `acceptedUserId` = ? WHERE `id` = ? AND `status` = 'PENDING'",
      [user.id, inv.id],
    );
    if (Number(res?.affectedRows ?? res?.[1] ?? 0) !== 1) {
      throw new ConflictException(this.t(lang, 'Cette invitation a déjà été utilisée.', 'This invitation has already been used.'));
    }

    let assignment: any;
    try {
      // 👑 Invitation envoyée par un SUPER_ADMIN : les droits choisis sont appliqués tels quels
      //    (et ajoutés à l'entreprise si besoin) ; sinon, pas plus que les droits du propriétaire
      assignment = await this.companies.assignFromInvitation(user, inv.companyId, inv.branchId, this.parse(inv.resources), lang, {
        inviterIsSuperAdmin: String(inv.inviterRole ?? '').toUpperCase() === UserRole.SUPER_ADMIN,
      });
    } catch (e) {
      // Échec du rattachement : l'invitation redevient utilisable
      await this.dataSource.query("UPDATE `company_invitations` SET `status` = 'PENDING', `acceptedAt` = NULL, `acceptedUserId` = NULL WHERE `id` = ?", [inv.id]);
      throw e;
    }

    await this.alerts?.raise({
      type: 'COMPANY_INVITATION_ACCEPTED',
      severity: user.role === UserRole.SUPER_ADMIN ? 'WARNING' : 'INFO', // 👑 SUPER_ADMIN devenu membre : mis en avant
      title: `Nouveau collaborateur : ${inv.companyName}`,
      message: `${inv.email} a accepté l'invitation de ${inv.inviterName ?? inv.invitedById}${accountCreated ? ' (compte créé)' : ''}.`,
      userId: user.id,
      ip,
      dedupKey: `invite-accepted:${inv.id}`,
    });

    return {
      message: accountCreated
        ? this.t(lang, `Bienvenue chez ${inv.companyName} ! Votre compte est créé : connectez-vous avec ${inv.email}.`, `Welcome to ${inv.companyName}! Your account is ready: sign in with ${inv.email}.`)
        : this.t(lang, `Vous avez rejoint ${inv.companyName}.`, `You joined ${inv.companyName}.`),
      data: {
        invitationId: inv.id,
        companyId: inv.companyId,
        companyName: inv.companyName,
        accountCreated,
        email: inv.email,
        assignment,
        nextStep: accountCreated ? 'LOGIN' : 'REFRESH_PROFILE',
      },
    };
  }

  async decline(token: string, lang = 'fr') {
    const inv = await this.findByToken(token);
    this.assertUsable(inv, lang);
    await this.dataSource.query("UPDATE `company_invitations` SET `status` = 'DECLINED', `declinedAt` = UTC_TIMESTAMP() WHERE `id` = ? AND `status` = 'PENDING'", [inv.id]);
    return { message: this.t(lang, 'Invitation refusée.', 'Invitation declined.'), data: { status: 'DECLINED', companyName: inv.companyName } };
  }

  /** Compte créé à l'acceptation : l'adresse est prouvée par le lien reçu */
  private async createAccount(email: string, body: { fullName?: string; phone?: string; password?: string }, lang: string): Promise<UserEntity> {
    const fullName = String(body?.fullName ?? '').trim();
    const phone = String(body?.phone ?? '').replace(/[\s()-]/g, '');
    const password = String(body?.password ?? '');
    if (fullName.length < 2) throw new BadRequestException(this.t(lang, 'Indiquez votre nom complet.', 'Enter your full name.'));
    if (!/^\+?\d{8,15}$/.test(phone)) throw new BadRequestException(this.t(lang, 'Numéro de téléphone invalide.', 'Invalid phone number.'));
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw new BadRequestException(
        this.t(lang, 'Le mot de passe doit contenir au moins 8 caractères, dont des lettres et des chiffres.', 'Password must be at least 8 characters with letters and digits.'),
      );
    }
    const repo = this.dataSource.getRepository(UserEntity);
    const digits = phone.replace(/^\+/, '');
    const taken = await repo
      .createQueryBuilder('u')
      .where('u.phone IN (:...p)', { p: [phone, digits, `+${digits}`] })
      .getOne();
    if (taken) {
      throw new ConflictException(
        this.t(lang, 'Ce numéro est déjà utilisé par un autre compte. Connectez-vous avec ce compte ou utilisez un autre numéro.', 'This phone number is already used by another account.'),
      );
    }
    const user = repo.create({
      email,
      fullName,
      phone,
      password: await bcrypt.hash(password, 10),
      role: UserRole.CUSTOMER,
      isActive: true,
      provider: 'invitation',
    } as any);
    return (await repo.save(user)) as unknown as UserEntity;
  }
}
