// company-permissions.guard.ts
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { PERMISSION_METADATA as LEGACY_PERMISSION_METADATA } from '../decorators/permissions.decorator';
import { PERMISSION_METADATA, Permission } from './permissions.guard';

type Action = Permission['action'];
const LEGACY_ACTION: Record<string, Action> = {
  create: 'canCreate',
  read: 'canRead',
  update: 'canUpdate',
  delete: 'canDelete',
  validate: 'canManage',
};
const COLUMN: Record<Action, string> = {
  canCreate: 'can_create',
  canRead: 'can_read',
  canUpdate: 'can_update',
  canDelete: 'can_delete',
  canManage: 'can_manage',
};

/**
 * 🛡️ Droits d'entreprise des routes @Permissions({ resource, action }) — corrigé le 29/12/2026.
 *
 * Avant : le garde lisait la clé 'permission_required' alors que @Permissions range les droits sous 'permissions'
 * → il ne trouvait jamais rien et laissait passer tout le monde (163 routes : comptabilité, réquisitions,
 * service client, chat, publicités, ramassages, tarifs…). Il lisait aussi request.user (jamais rempli).
 *
 * Maintenant :
 *  - lit 'permissions' (objet seul ou tableau) et l'ancienne clé 'permission_required' (@RequirePermission) ;
 *  - utilisateur = request.currentUser ;
 *  - passent sans contrôle : rôles COMPANY_PERMISSIONS_BYPASS_ROLES (défaut SUPER_ADMIN,ADMIN — un ADMIN sans 2FA
 *    est déjà ramené à CUSTOMER par CurrentUserMiddleware) et le PROPRIÉTAIRE de l'entreprise active ;
 *  - sinon : membre de l'entreprise active ET droit dans company_has_user_resource (ressource par son nom,
 *    branche active ou ligne sans branche ; can_manage donne tout) ;
 *  - COMPANY_PERMISSIONS_MODE=warn (transition) : refus seulement journalisés. Défaut : enforce.
 */
@Injectable()
export class CompanyPermissionsGuard implements CanActivate {
  private readonly logger = new Logger('CompanyPermissions');

  constructor(
    private reflector: Reflector,
    private dataSource: DataSource,
  ) {}

  private read(context: ExecutionContext): Permission[] {
    const targets = [context.getHandler(), context.getClass()];
    const out: Permission[] = [];
    const add = (v: any) => {
      for (const p of Array.isArray(v) ? v : v ? [v] : []) {
        if (!p?.resource) continue;
        const action = (LEGACY_ACTION[String(p.action)] ?? p.action) as Action;
        if (COLUMN[action]) out.push({ resource: String(p.resource), action });
      }
    };
    add(this.reflector.getAllAndOverride(PERMISSION_METADATA, targets));
    add(this.reflector.getAllAndOverride(LEGACY_PERMISSION_METADATA, targets));
    return out;
  }

  private get enforce() {
    return String(process.env.COMPANY_PERMISSIONS_MODE ?? 'enforce').trim().toLowerCase() !== 'warn';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.read(context);
    if (!required.length) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.currentUser ?? req.user;
    if (!user?.id) throw new UnauthorizedException('Utilisateur non authentifié');

    const bypass = String(process.env.COMPANY_PERMISSIONS_BYPASS_ROLES ?? 'SUPER_ADMIN,ADMIN')
      .split(',')
      .map((r) => r.trim().toUpperCase())
      .filter(Boolean);
    if (bypass.includes(String(user.role ?? '').toUpperCase())) return true;

    const deny = (msg: string) => {
      const where = `${req.method} ${String(req.originalUrl || req.url || '').split('?')[0]}`;
      if (!this.enforce) {
        this.logger.warn(`[mode warn] ${msg} — ${user.id} — ${where} (laissé passer)`);
        return true;
      }
      throw new ForbiddenException(msg);
    };

    const companyId: string | null = user.activeCompanyId ?? null;
    if (!companyId) return deny('Aucune entreprise active.');

    const [member] = await this.dataSource.query(
      'SELECT `id`, `isOwner` FROM `user_has_company` WHERE `userId` = ? AND `companyId` = ? LIMIT 1',
      [user.id, companyId],
    );
    if (!member) return deny("Vous n'appartenez pas à cette entreprise.");
    if (Number(member.isOwner) === 1 || member.isOwner === true) return true;

    const branchId: string | null = user.activeBranchId ?? null;
    for (const perm of required) {
      const params: any[] = [member.id, perm.resource];
      let branchSql = '';
      if (branchId) {
        branchSql = ' AND (p.`branchId` = ? OR p.`branchId` IS NULL)';
        params.push(branchId);
      }
      const rows = await this.dataSource.query(
        'SELECT MAX(p.`can_manage`) AS m, MAX(p.`' + COLUMN[perm.action] + '`) AS a FROM `company_has_user_resource` p ' +
          'JOIN `resources` r ON r.`id` = p.`resourceId` ' +
          'WHERE p.`userCompanyId` = ? AND UPPER(r.`name`) = UPPER(?) AND COALESCE(r.`deleted`, 0) = 0' +
          ' AND COALESCE(p.`status`, 1) = 1' + branchSql,
        params,
      );
      const r = rows?.[0] ?? {};
      if (Number(r.m) === 1 || Number(r.a) === 1) continue;
      const ok = deny(`Accès refusé : droit « ${perm.action} » sur « ${perm.resource} » requis dans votre entreprise.`);
      if (ok === true) continue;
    }
    return true;
  }
}
