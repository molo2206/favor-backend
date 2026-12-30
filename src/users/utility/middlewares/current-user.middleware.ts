import { nativeAppPlatform } from 'src/security/native-app.util';
import { AdminTwoFactorService } from 'src/security/admin-two-factor.service';
// src/users/current-user.middleware.ts

import {
  ForbiddenException,
  Injectable,
  NestMiddleware,
  Optional,
} from '@nestjs/common';
import { UserSessionsService } from 'src/users/sessions/user-sessions.service';
import { WorkSchedulesService } from 'src/work-schedules/work-schedules.service';
import { requestLang } from 'src/common/errors/message-translator';
import { currentAudit } from 'src/audit/context/audit-context';
import { Request, Response, NextFunction } from 'express';
import { verify, TokenExpiredError, JsonWebTokenError } from 'jsonwebtoken';
import { UsersService } from 'src/users/users.service';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { JwtPayload } from 'src/users/interfaces/jwt-payload.interface';
import { CompanyStatus } from 'src/company/enum/company-status.enum';

declare global {
  namespace Express {
    interface Request {
      currentUser?: {
        id: string;
        email: string;
        fullName?: string;
        phone?: string;
        role: string;
        image: string;
        isActive: boolean;
        country?: string;
        city?: string;
        address?: string;
        preferredLanguage?: string;
        loyaltyPoints?: number;
        dateOfBirth?: Date;
        vehicleType?: string;
        plateNumber?: string;
        activeCompanyId?: string;
        activeBranchId?: string;     // 🏢 branche effective du traitement
        isCrossBranch?: boolean;     // 🏢 utilisateur transversal (toutes branches)
        companyFromHeader?: boolean; // 🏢 entreprise fixée par l'en-tête x-company-id (non persistée)
        defaultAddressId?: string;
        companyStatus?: CompanyStatus;
        userIdFpay?: string;  // ✅ AJOUTER
        isLink?: boolean;     // ✅ AJOUTER
        sessionId?: string | null; // ✅ Session de connexion du jeton
        mfa?: boolean; // 🛡️ jeton obtenu avec la double authentification
      } | null;
    }
  }
}

@Injectable()
export class CurrentUserMiddleware implements NestMiddleware {
  constructor(
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
    @Optional() private readonly sessions?: UserSessionsService,
    @Optional() private readonly workSchedules?: WorkSchedulesService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly twoFactor?: AdminTwoFactorService,
  ) { }

  /**
   * 🛡️ Préfixes des routes du back-office (après /api/v1). BACKOFFICE_2FA_PATHS (séparés par des virgules) remplace la liste.
   */
  private static readonly BO_DEFAULT = [
    'backoffice', 'hr', 'payroll', 'commercial', 'positions', 'service-client',
    'agency', 'ticketing', 'transfers', 'message-logs', 'ads/admin', 'security', 'audit',
  ];
  static isBackOfficeRoute(path: string): boolean {
    const list = String(process.env.BACKOFFICE_2FA_PATHS ?? '').split(',').map((x) => x.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
    const prefixes = list.length ? list : CurrentUserMiddleware.BO_DEFAULT;
    const p = path.replace(/^\/api\/v\d+\//, '').replace(/^\/+/, '');
    return prefixes.some((x) => p === x || p.startsWith(x + '/'));
  }
  /**
   * 🛡️ 29/12/2026 : routes sensibles HORS des préfixes du back-office, protégées par la 2FA
   *    (gestion des collaborateurs et invitations, horaires, tarifs de ramassage, attribution des ramassages).
   *    BACKOFFICE_2FA_EXTRA_OFF=true les désactive.
   */
  private static readonly BO_EXTRA_RULES: { re: RegExp; methods?: string[] }[] = [
    { re: /^company\/invitations(\/|$)(?!token\/|me\/?$|page\/?$)/ },
    { re: /^company\/collaborators(\/|$)/ },
    { re: /^company\/admin(\/|$)/ },
    { re: /^work-schedules(\/|$)(?!me\/?$|check\/?$)/ },
    { re: /^pickup-tariffs(\/|$)/, methods: ['POST', 'PUT', 'PATCH', 'DELETE'] },
    { re: /^delivery\/pickups\/[^/]+\/assign\/?$/ },
    { re: /^delivery\/pickups\/[^/]+\/deliverers\/?$/ },
    { re: /^delivery\/pickups\/assigned\/?$/ },
    { re: /^delivery\/orders\/[^/]+\/assign\/?$/ },
  ];
  /**
   * 📱 Applications mobiles (MOBILE_APP_PLATFORMS, défaut « mobile,seller,driver ») : les routes SENSIBLES
   *    (collaborateurs, invitations, horaires, affectations…) passent sans 2FA pour TOUS les comptes,
   *    ADMIN et SUPER_ADMIN compris (décision du 30/12/2026). Les routes du back-office (RH, paie,
   *    comptabilité, sécurité, audit…) gardent la 2FA.
   */
  static isMobileAppPlatform(platform: string | null | undefined): boolean {
    const p = String(platform ?? '').trim().toLowerCase();
    if (!p) return false;
    return String(process.env.MOBILE_APP_PLATFORMS ?? 'mobile,seller,driver')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean)
      .includes(p);
  }

  static isSensitiveRoute(path: string, method: string): boolean {
    if (String(process.env.BACKOFFICE_2FA_EXTRA_OFF ?? '').toLowerCase() === 'true') return false;
    const p = path.replace(/^\/api\/v\d+\//, '').replace(/^\/+/, '');
    const m = String(method || '').toUpperCase();
    return CurrentUserMiddleware.BO_EXTRA_RULES.some((r) => r.re.test(p) && (!r.methods || r.methods.includes(m)));
  }

  /** Routes du back-office utilisées par les clients depuis les apps (créer / voir SES tickets et réclamations) */
  private static readonly BO_CUSTOMER_ROUTES: { re: RegExp; methods: string[] }[] = [
    { re: /\/service-client\/(tickets|complaints)\/?$/, methods: ['POST'] },
    { re: /\/service-client\/(tickets|complaints)\/me\/?$/, methods: ['GET'] },
  ];
  /** Membre d'au moins une entreprise (collaborateur / propriétaire) — cache 60 s */
  private static readonly memberCache = new Map<string, { v: boolean; at: number }>();
  private async isCompanyMember(userId: string): Promise<boolean> {
    const c = CurrentUserMiddleware.memberCache.get(userId);
    if (c && Date.now() - c.at < 60_000) return c.v;
    let v = true; // doute → considéré comme collaborateur (2FA exigée)
    try {
      const rows = await this.dataSource?.query('SELECT 1 AS x FROM `user_has_company` WHERE `userId` = ? LIMIT 1', [userId]);
      v = !!rows?.length;
    } catch { /* garde v = true */ }
    CurrentUserMiddleware.memberCache.set(userId, { v, at: Date.now() });
    return v;
  }

  /** Routes de connexion : jamais bloquées par le contrôle 2FA (un ancien jeton envoyé par erreur ne doit pas empêcher de se reconnecter) */
  private static readonly MFA_EXEMPT = /\/users\/(signin|refresh-token|google-login|apple-login)\/?$|\/sessions\/logout\/?$/;

  /** Routes accessibles même en dehors des horaires de travail (déconnexion, consultation de son programme) */
  private static readonly OUTSIDE_HOURS_ALLOWED = [/\/sessions\/logout\/?$/, /\/work-schedules\/me\/?$/];

  /** Plateformes NON soumises aux horaires de travail (apps client / chauffeur / e-commerce) */
  private static readonly NO_WORK_HOURS_PLATFORMS = new Set([
    'web',
    'mobile',
    'ios',
    'android',
    'driver',
  ]);

  /**
   * Résout l'entreprise active pour une plateforme back-office, indépendamment de la valeur
   * globale persistée : admin → entreprise FavorHelp, group → entreprise FavorGroup.
   * Préfère isMain, puis la 1ère VALIDATED du bon type. Renvoie aussi la branche du lien.
   */
  private async resolvePlatformCompany(
    userId: string,
    platform: string,
  ): Promise<{ companyId: string; branchId: string | null; isCrossBranch: boolean } | null> {
    if (!this.dataSource) return null;
    const rows = await this.dataSource.query(
      `SELECT uhc.companyId AS companyId, uhc.branchId AS branchId, uhc.isCrossBranch AS isCrossBranch,
              c.typePlatform AS typePlatform, c.isMain AS isMain, c.status AS status
         FROM user_has_company uhc
         JOIN company c ON c.id = uhc.companyId
        WHERE uhc.userId = ?`,
      [userId],
    );
    if (!Array.isArray(rows) || !rows.length) return null;

    const isGroup = (r: any) => String(r.typePlatform) === 'FavorGroup';
    const validated = rows.filter((r) => String(r.status) === 'VALIDATED');
    const pool = platform === 'group' ? validated.filter(isGroup) : validated.filter((r) => !isGroup(r));
    if (!pool.length) return null;

    const expected = platform === 'admin' ? 'FavorHelp' : 'FavorGroup';
    const byMain = pool.find(
      (r) => String(r.typePlatform) === expected && (r.isMain === 1 || r.isMain === true),
    );
    const byExpected = pool.find((r) => String(r.typePlatform) === expected);
    const chosen = byMain ?? byExpected ?? pool[0];
    return {
      companyId: chosen.companyId,
      branchId: chosen.branchId ?? null,
      isCrossBranch: !!Number(chosen.isCrossBranch),
    };
  }

  async use(req: Request, res: Response, next: NextFunction) {
    const rawAuthHeader = req.headers.authorization || req.headers.Authorization;
    const authHeader = Array.isArray(rawAuthHeader) ? rawAuthHeader[0] : rawAuthHeader;

    if (!authHeader?.startsWith('Bearer ')) {
      req.currentUser = null;
      return next();
    }

    const token = authHeader.split(' ')[1];

    try {
      const secretKey = this.configService.get<string>('ACCESS_TOKEN_SECRET_KEY');
      if (!secretKey) throw new Error('ACCESS_TOKEN_SECRET_KEY is not defined');

      const payload = verify(token, secretKey) as JwtPayload;

      // ✅ Session fermée (déconnexion, autre appareil, admin, mot de passe changé…) → jeton refusé
      const sid = typeof payload.sid === 'string' ? payload.sid : null;
      if (sid && this.sessions && !(await this.sessions.isActive(sid, payload.id))) {
        req.currentUser = null;
        return next();
      }

      // ✅ Requête légère (colonnes utiles + statut de l'entreprise active) au lieu de findOne() et ses ~15 jointures
      const user = await this.usersService.findForAuth(payload.id);

      if (!user) {
        req.currentUser = null;
        return next();
      }

      if (!user.isActive) {
        throw new ForbiddenException('Votre compte est désactivé');
      }

      // 🛡️ Rôle lu en base (sinon celui du jeton, ancien comportement)
      let role = (user as any).role ?? (Array.isArray(payload.role) ? payload.role[0] : payload.role);

      // 🛡️ DOUBLE AUTHENTIFICATION NON CONTOURNABLE (ADMIN_2FA_MODE=required)
      //   - requête du back-office (x-platform group / admin) avec un jeton obtenu SANS 2FA : refusée
      //     (401 TWO_FACTOR_REQUIRED → le front renvoie vers la connexion) ;
      //   - ailleurs (ex. jeton de l'app mobile) : les droits ADMIN / SUPER_ADMIN ne s'appliquent PAS,
      //     le compte est traité comme un client ordinaire sur cette requête.
      const tokenMfa = (payload as any).mfa === true;
      const reqPathMfa = String(req.originalUrl || req.url || '').split('?')[0];
      const reqPlatformRaw = req.headers['x-platform'] || req.headers['platform'] || req.headers['x-platform-type'];
      // 📱 Application native qui annonce « admin » / « group » : traitée comme mobile (hors comptes ADMIN)
      const reqPlatform = nativeAppPlatform(String(Array.isArray(reqPlatformRaw) ? reqPlatformRaw[0] : reqPlatformRaw || '').toLowerCase().trim(), req, role);
      // ⏸️ Pause temporaire (ADMIN_2FA_PAUSED_PLATFORMS) : jeton obtenu sur l'application en pause ET utilisé par elle
      const mfaPaused =
        !!this.twoFactor && this.twoFactor.isPausedPlatform((payload as any).plt) && this.twoFactor.isPausedPlatform(reqPlatform);
      (req as any).mfaPaused = mfaPaused;
      if (this.twoFactor && !tokenMfa && !mfaPaused && !CurrentUserMiddleware.MFA_EXEMPT.test(reqPathMfa)) {
        // 🛡️ 29/12/2026 : la 2FA dépend aussi de la ROUTE appelée (l'en-tête x-platform est choisi par l'appelant).
        //    Routes du back-office (RH, paie, finance, comptabilité, commercial, service client…) : un compte
        //    ADMIN / SUPER_ADMIN ou membre d'une entreprise doit avoir un jeton passé par la 2FA.
        //    Un simple client (aucune entreprise) garde ses routes (ses tickets, ses réclamations).
        //    🛡️ Toujours ADMIN / SUPER_ADMIN ici (indépendant de ADMIN_RIGHTS_REQUIRE_2FA_ROLES) : même avec
        //    x-platform: mobile, ces routes exigent la 2FA. Les applications mobiles gardent leurs autres routes.
        if (
          this.twoFactor.mode === 'required' &&
          (CurrentUserMiddleware.isBackOfficeRoute(reqPathMfa) ||
            (!CurrentUserMiddleware.isMobileAppPlatform(reqPlatform) && CurrentUserMiddleware.isSensitiveRoute(reqPathMfa, req.method))) &&
          !CurrentUserMiddleware.BO_CUSTOMER_ROUTES.some((r) => r.re.test(reqPathMfa) && r.methods.includes(String(req.method).toUpperCase())) &&
          (this.twoFactor.isProtectedRole(role) || (await this.isCompanyMember(payload.id)))
        ) {
          return res.status(401).json({
            statusCode: 401,
            code: 'TWO_FACTOR_REQUIRED',
            message: 'Reconnectez-vous : le back-office exige la double authentification.',
          });
        }
        // 📒 Trace : compte ADMIN / SUPER_ADMIN sur une route sensible depuis une application mobile, sans 2FA
        if (
          this.twoFactor.isProtectedRole(role) &&
          CurrentUserMiddleware.isMobileAppPlatform(reqPlatform) &&
          CurrentUserMiddleware.isSensitiveRoute(reqPathMfa, req.method)
        ) {
          const ip = String(req.headers['x-real-ip'] ?? req.ip ?? '');
          console.warn(`[MOBILE-SENSIBLE] ${role} ${(payload as any).email ?? payload.id} sans 2FA, x-platform=${reqPlatform}, ip=${ip}, ${req.method} ${reqPathMfa}`);
        }
        if (this.twoFactor.platformNeedsMfa(reqPlatform)) {
          return res.status(401).json({
            statusCode: 401,
            code: 'TWO_FACTOR_REQUIRED',
            message: 'Reconnectez-vous : cette application exige la double authentification.',
          });
        }
        // 📱 Jeton de l'app mobile dispensée (ADMIN_2FA_EXEMPT_PLATFORMS) utilisé par cette même app : droits conservés
        //    (les routes du back-office et sensibles restent refusées plus haut sans 2FA)
        const mobileExempt =
          this.twoFactor.isExemptPlatform((payload as any).plt) && this.twoFactor.isExemptPlatform(reqPlatform);
        if (this.twoFactor.roleNeedsMfa(role) && !mobileExempt) role = 'CUSTOMER';
      }
      {
        const st = currentAudit();
        if (st) {
          st.mfa = tokenMfa;
          st.mfaUserId = payload.id;
        }
      }

      // ✅ Attacher l'utilisateur avec userIdFpay et isLink
      req.currentUser = {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        image: user.image,
        isActive: user.isActive,
        country: user.country,
        city: user.city,
        preferredLanguage: user.preferredLanguage,
        loyaltyPoints: user.loyaltyPoints,
        dateOfBirth: user.dateOfBirth,
        vehicleType: user.vehicleType,
        plateNumber: user.plateNumber,
        activeCompanyId: user.activeCompanyId,
        defaultAddressId: user.defaultAddressId,
        role,
        companyStatus: user.companyStatus,
        userIdFpay: user.userIdFpay,  // ✅ AJOUTER
        isLink: user.isLink,           // ✅ AJOUTER
        sessionId: sid,
        mfa: tokenMfa, // 🛡️ jeton obtenu avec la double authentification
      };
      if (sid) {
        const store = currentAudit();
        if (store) store.sessionId = sid;
        this.sessions?.touch(sid);
      }

      // Plateforme courante (back-office : admin/group ; apps : web/mobile/ios/android/driver)
      const rawPlatformHeader = req.headers['x-platform'] || req.headers['platform'] || req.headers['x-platform-type'];
      const platform = String(Array.isArray(rawPlatformHeader) ? rawPlatformHeader[0] : rawPlatformHeader || '')
        .toLowerCase()
        .trim();

      // 🏢 PÉRIMÈTRE ENTREPRISE + BRANCHE
      //    - GROUP : vue globale (transversal, entreprise persistée, aucun filtre par branche) PARTOUT,
      //      comme avant — rien ne change pour group.
      //    - BACK-OFFICE uniquement (routes /api/v1/agency, /ticketing, /transfers, /message-logs) :
      //      admin → entreprise FavorHelp ; en-tête x-company-id → entreprise choisie ; branche active.
      //    - ⚠️ Les autres parties DÉJÀ EN PRODUCTION (LTA, colis, shipments, logistique, apps
      //      client/chauffeur…) NE sont PAS touchées : entreprise active PERSISTÉE et AUCUN filtre par
      //      branche → fonctionnent par permission (ex. canManage), exactement comme avant.
      const boPath = String(req.originalUrl || req.url || '').split('?')[0];
      const isBackOfficeScope = /\/api\/v1\/(agency|ticketing|transfers|message-logs)(\/|$)/.test(boPath);
      try {
        const isSuperAdmin = String(role || '').toUpperCase() === 'SUPER_ADMIN';
        let effectiveCompanyId: string | null = user.activeCompanyId ?? null;
        let isCrossBranch = false;
        let ownBranchId: string | null = null; // pas de filtre par branche par défaut (hors back-office)

        // 🏢 Entreprise CHOISIE PAR L'APPLI pour CETTE requête (en-tête x-company-id) — BACK-OFFICE SEULEMENT.
        //    users.activeCompanyId est partagé par toutes les applis : on ne s'y fie pas pour restreindre.
        //    Rien n'est persisté ; l'utilisateur doit être membre de l'entreprise (ou SUPER_ADMIN).
        const rawCompanyHeader = req.headers['x-company-id'];
        const headerCompany = String(Array.isArray(rawCompanyHeader) ? rawCompanyHeader[0] : rawCompanyHeader || '').trim();
        let pinned: { companyId: string; branchId: string | null; isCrossBranch: boolean; status?: string } | null = null;
        // Back-office Favor Group (x-platform: group) : l'en-tête vaut pour TOUTES ses routes (profil, RH, commercial…),
        // sinon users.activeCompanyId (changé par Favor Admin / mobile) fait agir dans une autre entreprise.
        // Les autres applis n'envoient pas x-company-id : aucun effet sur elles.
        const headerApplies = isBackOfficeScope || platform === 'group';
        if (headerApplies && headerCompany && this.dataSource) {
          const rows = /^[0-9a-f-]{36}$/i.test(headerCompany)
            ? await this.dataSource.query(
                `SELECT uhc.branchId AS branchId, uhc.isCrossBranch AS isCrossBranch, c.status AS status
                   FROM user_has_company uhc JOIN company c ON c.id = uhc.companyId
                  WHERE uhc.userId = ? AND uhc.companyId = ? LIMIT 1`,
                [user.id, headerCompany],
              )
            : [];
          const uhc = Array.isArray(rows) ? rows[0] : null;
          if (uhc) {
            // Membre de l'entreprise : on prend sa branche de lien
            pinned = { companyId: headerCompany, branchId: uhc.branchId ?? null, isCrossBranch: !!Number(uhc.isCrossBranch), status: uhc.status };
          } else if (isSuperAdmin) {
            // SUPER_ADMIN : peut cibler n'importe quelle entreprise existante
            const exists = await this.dataSource.query('SELECT status FROM company WHERE id = ? LIMIT 1', [headerCompany]);
            if (Array.isArray(exists) && exists.length) pinned = { companyId: headerCompany, branchId: null, isCrossBranch: true, status: exists[0].status };
          } else if (platform === 'group' && isBackOfficeScope) {
            // 🏢 GROUP = vue globale : accès à TOUTE entreprise existante,
            //    même sans lien user_has_company. Transversal, aucun filtre par branche.
            const exists = await this.dataSource.query('SELECT status FROM company WHERE id = ? LIMIT 1', [headerCompany]);
            if (Array.isArray(exists) && exists.length) {
              pinned = { companyId: headerCompany, branchId: null, isCrossBranch: true, status: exists[0].status };
            }
          }
          // ⚠️ NON BLOQUANT : si l'en-tête n'est pas résolu (entreprise inconnue, non membre…),
          //    on NE bloque PAS (pas de 403). On ignore l'en-tête et on retombe sur la résolution
          //    par défaut ci-dessous (entreprise persistée / logique plateforme) → le changement
          //    d'entreprise (switch) ne renvoie jamais d'erreur bloquante.
        }

        if (pinned && platform === 'group' && !isBackOfficeScope) {
          // Group hors routes Agence : seule l'ENTREPRISE suit l'en-tête ; vue globale inchangée
          // (transversal, aucun filtre par branche), comme pour group sans en-tête.
          effectiveCompanyId = pinned.companyId;
          ownBranchId = null;
          isCrossBranch = true;
          if (pinned.status) req.currentUser.companyStatus = pinned.status as CompanyStatus;
        } else if (pinned) {
          // Back-office avec en-tête x-company-id
          effectiveCompanyId = pinned.companyId;
          isCrossBranch = pinned.isCrossBranch;
          ownBranchId = pinned.branchId;
          if (pinned.status) req.currentUser.companyStatus = pinned.status as CompanyStatus;
        } else if (platform === 'group') {
          // 🏢 GROUP = vue globale PARTOUT : transversal, entreprise persistée, aucun filtre par branche.
          effectiveCompanyId = user.activeCompanyId ?? null;
          ownBranchId = null;
          isCrossBranch = true;
        } else if (isBackOfficeScope && this.dataSource) {
          if (platform === 'admin') {
            // Back-office admin : entreprise FavorHelp + sa branche (filtrage par branche actif)
            const pc = await this.resolvePlatformCompany(user.id, platform);
            if (pc) {
              effectiveCompanyId = pc.companyId;
              ownBranchId = pc.branchId;
              isCrossBranch = pc.isCrossBranch;
            } else {
              ownBranchId = null;
            }
          } else if (user.activeCompanyId) {
            // Autres plateformes EN BACK-OFFICE : entreprise active persistée + branche du lien
            const rows = await this.dataSource.query(
              'SELECT branchId, isCrossBranch FROM user_has_company WHERE userId = ? AND companyId = ? LIMIT 1',
              [user.id, user.activeCompanyId],
            );
            const uhc = Array.isArray(rows) ? rows[0] : null;
            if (uhc) {
              isCrossBranch = !!Number(uhc.isCrossBranch);
              if (uhc.branchId) ownBranchId = uhc.branchId;
            }
          }
        }
        // ⚠️ Hors back-office et hors group : on garde effectiveCompanyId = entreprise persistée,
        //    ownBranchId = null → AUCUN filtre par branche (comportement d'origine LTA/colis/etc.).

        // Repli branche PRINCIPALE — BACK-OFFICE uniquement (et ni transversal ni super admin)
        if (isBackOfficeScope && this.dataSource && effectiveCompanyId && !ownBranchId && !isCrossBranch && !isSuperAdmin) {
          const mainRows = await this.dataSource.query(
            'SELECT id FROM branches WHERE company_id = ? AND isMain = 1 AND (deleted = 0 OR deleted IS NULL) LIMIT 1',
            [effectiveCompanyId],
          );
          if (Array.isArray(mainRows) && mainRows[0]) ownBranchId = mainRows[0].id;
        }

        // Transversal/super admin : x-branch-id — BACK-OFFICE uniquement, s'il appartient à l'entreprise
        let targetedBranch: string | null = null;
        if (isBackOfficeScope) {
          const rawHeader = req.headers['x-branch-id'];
          const headerBranch = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
          if ((isCrossBranch || isSuperAdmin) && headerBranch && this.dataSource && effectiveCompanyId) {
            const okHeader = await this.dataSource.query(
              'SELECT 1 FROM branches WHERE id = ? AND company_id = ? LIMIT 1',
              [String(headerBranch), effectiveCompanyId],
            );
            if (Array.isArray(okHeader) && okHeader.length) targetedBranch = String(headerBranch);
          }
        }
        const effectiveBranchId = targetedBranch ?? ownBranchId;

        req.currentUser.activeCompanyId = effectiveCompanyId ?? undefined;
        req.currentUser.activeBranchId = effectiveBranchId ?? undefined;
        req.currentUser.isCrossBranch = isCrossBranch;
        req.currentUser.companyFromHeader = Boolean(pinned);

        const store = currentAudit();
        if (store) {
          store.branchId = effectiveBranchId ?? null;
          store.companyId = effectiveCompanyId ?? null;
          store.isCrossBranch = isCrossBranch;
        }
      } catch (e) {
        // Accès refusé à l'entreprise demandée : on le remonte ; le reste se dégrade en silence
        if (e instanceof ForbiddenException) throw e;
      }

      // ✅ Horaires de travail : UNIQUEMENT pour le back-office (admin / group).
      //    Toute autre plateforme (web, mobile, ios, android, driver) ET une plateforme
      //    ABSENTE/inconnue n'y sont PAS soumises (liste positive = plus robuste).
      const workHoursApplies = ['admin', 'group'].includes(String(platform ?? '').toLowerCase().trim());

      // ✅ Horaires de travail : Super Admin > dérogation > programme individuel > programme de l'entreprise
      if (this.workSchedules && workHoursApplies) {
        const decision = await this.workSchedules.decide({ id: user.id, role, activeCompanyId: req.currentUser.activeCompanyId ?? user.activeCompanyId });
        if (!decision.allowed) {
          const path = String(req.originalUrl || req.url || '').split('?')[0];
          if (!CurrentUserMiddleware.OUTSIDE_HOURS_ALLOWED.some((re) => re.test(path))) {
            throw this.workSchedules.denial(decision, requestLang(req));
          }
        }
      }
    } catch (err) {
      if (err instanceof TokenExpiredError || err instanceof JsonWebTokenError) {
        req.currentUser = null;
      } else {
        throw err;
      }
    }

    return next();
  }
}