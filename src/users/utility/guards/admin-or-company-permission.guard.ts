import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';

export const COMPANY_PERMISSION_FALLBACK = 'company_permission_fallback';

export type CompanyPermissionAction = 'canCreate' | 'canRead' | 'canUpdate' | 'canDelete' | 'canManage';

export type CompanyPermissionFallback = {
  /** Variable .env qui liste les noms de ressources acceptées (séparés par des virgules) */
  resourcesEnv: string;
  /** Noms de ressources par défaut (comparés sans tenir compte de la casse) */
  defaultResources: string[];
  action: CompanyPermissionAction;
  /**
   * shipment : le colis (:id) doit concerner l'entreprise active (ramassage, expédition ou livraison) ;
   * platform : seulement pour les collaborateurs des entreprises de la plateforme (PLATFORM_COMPANY_IDS).
   */
  scope: 'shipment' | 'platform';
};

/** À poser avec @AuthorizeRoles(...) et @UseGuards(AuthentificationGuard, AdminOrCompanyPermissionGuard) */
export const AllowCompanyPermission = (opts: CompanyPermissionFallback) => SetMetadata(COMPANY_PERMISSION_FALLBACK, opts);

/**
 * 🛡️ RÔLE OU PERMISSION D'ENTREPRISE
 *
 *  Accès accordé si :
 *   1. le rôle du compte est dans @AuthorizeRoles (ADMIN, SUPER_ADMIN…) — comme avant ;
 *   2. OU le compte est collaborateur de son entreprise active et y a la permission demandée
 *      (company_has_user_resource, ressource listée, droit demandé ou « gérer »), dans sa branche active
 *      (ou une de ses branches s'il n'a pas de branche active).
 *  Portée en plus pour le cas 2 :
 *   - shipment : le colis doit concerner son entreprise (ramassage, expédition ou livraison) ;
 *   - platform : son entreprise doit être une entreprise de la plateforme (PLATFORM_COMPANY_IDS, ids séparés par des virgules).
 *  Les collaborateurs invités (qui ne deviennent plus ADMIN) gardent ainsi l'accès prévu par leurs permissions.
 */
@Injectable()
export class AdminOrCompanyPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.currentUser;
    if (!user?.id) throw new UnauthorizedException('Utilisateur non authentifié.');

    const roles = this.reflector.get<string[]>('allowedRoles', context.getHandler()) ?? [];
    if (!roles.length || roles.includes(user.role)) return true;

    const opts = this.reflector.get<CompanyPermissionFallback>(COMPANY_PERMISSION_FALLBACK, context.getHandler());
    const denied = () => new ForbiddenException(`Accès refusé : permission « ${opts?.defaultResources?.[0] ?? '?'} » requise dans votre entreprise.`);
    if (!opts) throw new ForbiddenException(`Accès refusé pour le rôle : ${user.role}`);

    // 🛡️ 28/12/2026 : les droits d'entreprise sur ces routes d'administration exigent un jeton passé par la 2FA
    //    (sinon un collaborateur connecté sur l'app mobile, sans 2FA, appellerait directement ces routes)
    if (String(process.env.ADMIN_2FA_MODE ?? '').trim().toLowerCase() === 'required' && user.mfa !== true && req.mfaPaused !== true) {
      throw new ForbiddenException('Reconnectez-vous au back-office avec la double authentification.');
    }

    const companyId: string | undefined = user.activeCompanyId;
    if (!companyId) throw denied();

    if (opts.scope === 'platform') {
      const platform = String(process.env.PLATFORM_COMPANY_IDS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!platform.includes(companyId)) throw denied();
    }

    const [member] = await this.dataSource.query(
      'SELECT `id` FROM `user_has_company` WHERE `userId` = ? AND `companyId` = ? LIMIT 1',
      [user.id, companyId],
    );
    if (!member) throw denied();

    const names = String(process.env[opts.resourcesEnv] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const resources = (names.length ? names : opts.defaultResources).map((s) => s.toUpperCase());
    const col = { canCreate: 'can_create', canRead: 'can_read', canUpdate: 'can_update', canDelete: 'can_delete', canManage: 'can_manage' }[opts.action];
    const branchFilter = user.activeBranchId ? ' AND p.`branchId` = ?' : '';
    const params: any[] = [member.id, resources];
    if (user.activeBranchId) params.push(user.activeBranchId);
    const [perm] = await this.dataSource.query(
      'SELECT 1 AS `ok` FROM `company_has_user_resource` p JOIN `resources` r ON r.`id` = p.`resourceId` ' +
        `WHERE p.\`userCompanyId\` = ? AND UPPER(r.\`name\`) IN (?) AND (p.\`can_manage\` = 1 OR p.\`${col}\` = 1) ` +
        `AND COALESCE(p.\`status\`, 1) = 1 AND COALESCE(r.\`deleted\`, 0) = 0${branchFilter} LIMIT 1`,
      params,
    );
    if (!perm) throw denied();

    if (opts.scope === 'shipment') {
      const id = req.params?.id;
      if (id) {
        const [sh] = await this.dataSource.query(
          'SELECT 1 AS `ok` FROM `shipments` WHERE `id` = ? AND ? IN (`pickupCompanyId`, `shippingCompanyId`, `deliveryCompanyId`) LIMIT 1',
          [id, companyId],
        );
        if (!sh) throw new ForbiddenException("Ce colis ne concerne pas votre entreprise.");
      }
    }
    return true;
  }
}
