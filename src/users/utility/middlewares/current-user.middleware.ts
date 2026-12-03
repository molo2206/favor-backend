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
  ) { }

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

      const role = Array.isArray(payload.role) ? payload.role[0] : payload.role;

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

      // 🏢 PÉRIMÈTRE ENTREPRISE + BRANCHE : UNIQUEMENT pour le BACK-OFFICE
      //    (routes /api/v1/agency, /ticketing, /transfers, /message-logs).
      //    ⚠️ Les autres parties DÉJÀ EN PRODUCTION (LTA, colis, shipments, logistique,
      //    apps client/chauffeur…) ne sont PAS touchées : elles conservent l'entreprise active
      //    PERSISTÉE (user.activeCompanyId, posée plus haut) et AUCUN filtre par branche, et
      //    continuent de fonctionner par permission (ex. canManage), exactement comme avant.
      //    Back-office : admin → entreprise FavorHelp ; group → vue globale ; en-tête
      //    x-company-id → entreprise choisie pour la requête ; filtrage par branche actif.
      const boPath = String(req.originalUrl || req.url || '').split('?')[0];
      const isBackOfficeScope = /\/api\/v1\/(agency|ticketing|transfers|message-logs)(\/|$)/.test(boPath);
      if (isBackOfficeScope) try {
        const isSuperAdmin = String(role || '').toUpperCase() === 'SUPER_ADMIN';
        let effectiveCompanyId: string | null = user.activeCompanyId ?? null;
        let isCrossBranch = false;
        let ownBranchId: string | null = (user as any).activeBranchId ?? null;

        // 🏢 Entreprise CHOISIE PAR L'APPLI pour CETTE requête (en-tête x-company-id, envoyé par le back-office).
        //    users.activeCompanyId est UNE valeur partagée par toutes les applis (admin la remet sur FavorHelp,
        //    mobile/web la changent…) : s'y fier faisait créer/consulter dans la mauvaise entreprise.
        //    Ici rien n'est persisté ; l'utilisateur doit être membre de l'entreprise (ou SUPER_ADMIN).
        const rawCompanyHeader = req.headers['x-company-id'];
        const headerCompany = String(Array.isArray(rawCompanyHeader) ? rawCompanyHeader[0] : rawCompanyHeader || '').trim();
        let pinned: { companyId: string; branchId: string | null; isCrossBranch: boolean; status?: string } | null = null;
        if (headerCompany && this.dataSource) {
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
            pinned = { companyId: headerCompany, branchId: uhc.branchId ?? null, isCrossBranch: !!Number(uhc.isCrossBranch), status: uhc.status };
          } else if (isSuperAdmin) {
            const exists = await this.dataSource.query('SELECT status FROM company WHERE id = ? LIMIT 1', [headerCompany]);
            if (Array.isArray(exists) && exists.length) pinned = { companyId: headerCompany, branchId: null, isCrossBranch: true, status: exists[0].status };
          }
          if (!pinned) {
            // Refus explicite : retomber sur l'entreprise globale ferait agir dans une AUTRE entreprise
            throw new ForbiddenException({
              statusCode: 403,
              code: 'COMPANY_ACCESS_DENIED',
              message: "Vous n'avez pas accès à cette entreprise. Rechargez la page ou choisissez une autre entreprise.",
            });
          }
        }

        if (pinned) {
          effectiveCompanyId = pinned.companyId;
          isCrossBranch = pinned.isCrossBranch;
          ownBranchId = pinned.branchId;
          // Statut de CETTE entreprise (findForAuth donne celui de l'entreprise enregistrée en base)
          if (pinned.status) req.currentUser.companyStatus = pinned.status as CompanyStatus;
        } else if (this.dataSource) {
          if (platform === 'group') {
            // 🏢 GROUP = vue globale : AUCUNE restriction. On NE force PAS d'entreprise
            //    (il voit toutes ses entreprises) et AUCUN filtre par branche (transversal).
            //    L'entreprise active persistée sert seulement de contexte par défaut/estampillage.
            effectiveCompanyId = user.activeCompanyId ?? null;
            ownBranchId = null;
            isCrossBranch = true;
          } else if (platform === 'admin') {
            // Back-office admin : entreprise FavorHelp + sa branche (filtrage par branche actif)
            const pc = await this.resolvePlatformCompany(user.id, platform);
            if (pc) {
              effectiveCompanyId = pc.companyId;
              ownBranchId = pc.branchId;             // branche DU lien de cette entreprise (pas la globale)
              isCrossBranch = pc.isCrossBranch;
            } else {
              ownBranchId = null;
            }
          } else if (user.activeCompanyId) {
            // Autres plateformes : on garde l'entreprise active persistée
            const rows = await this.dataSource.query(
              'SELECT branchId, isCrossBranch FROM user_has_company WHERE userId = ? AND companyId = ? LIMIT 1',
              [user.id, user.activeCompanyId],
            );
            const uhc = Array.isArray(rows) ? rows[0] : null;
            if (uhc) {
              isCrossBranch = !!Number(uhc.isCrossBranch);
              if (ownBranchId) {
                const belongs = await this.dataSource.query(
                  'SELECT 1 FROM branches WHERE id = ? AND company_id = ? LIMIT 1',
                  [ownBranchId, user.activeCompanyId],
                );
                if (!(Array.isArray(belongs) && belongs.length)) ownBranchId = null;
              }
              if (!ownBranchId && uhc.branchId) ownBranchId = uhc.branchId;
            }
          }
        }

        // Repli branche PRINCIPALE si toujours rien (et ni transversal ni super admin)
        if (this.dataSource && effectiveCompanyId && !ownBranchId && !isCrossBranch && !isSuperAdmin) {
          const mainRows = await this.dataSource.query(
            'SELECT id FROM branches WHERE company_id = ? AND isMain = 1 AND (deleted = 0 OR deleted IS NULL) LIMIT 1',
            [effectiveCompanyId],
          );
          if (Array.isArray(mainRows) && mainRows[0]) ownBranchId = mainRows[0].id;
        }

        // Transversal/super admin : x-branch-id autorisé s'il appartient à l'entreprise effective
        const rawHeader = req.headers['x-branch-id'];
        const headerBranch = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
        let targetedBranch: string | null = null;
        if ((isCrossBranch || isSuperAdmin) && headerBranch && this.dataSource && effectiveCompanyId) {
          const okHeader = await this.dataSource.query(
            'SELECT 1 FROM branches WHERE id = ? AND company_id = ? LIMIT 1',
            [String(headerBranch), effectiveCompanyId],
          );
          if (Array.isArray(okHeader) && okHeader.length) targetedBranch = String(headerBranch);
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
      //    Les apps client/chauffeur (web, mobile, ios, android, driver) n'y sont PAS soumises.
      const workHoursApplies = !CurrentUserMiddleware.NO_WORK_HOURS_PLATFORMS.has(platform);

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