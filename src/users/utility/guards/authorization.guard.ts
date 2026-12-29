// src/users/utility/guards/authorization.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { COMPANY_PERMISSION_FALLBACK } from './admin-or-company-permission.guard';

const norm = (r: any): string => String(r ?? '').toUpperCase().replace(/[\s_-]+/g, '');

/**
 * 🛡️ Garde des rôles @AuthorizeRoles(...) — enregistré GLOBALEMENT (APP_GUARD, app.module) depuis le 28/12/2026.
 *
 * Avant : @AuthorizeRoles n'était lu que si la route posait aussi @UseGuards(AuthorizeGuard) — souvent oublié
 * (company/transactions, bookings, roles, platforms, category, app-setting, services, travel…) : tout compte
 * connecté passait. Maintenant il est lu partout, au niveau de la méthode ET du contrôleur.
 *
 * Règles (pour ne rien casser chez les clients, chauffeurs, vendeurs) :
 *  - liste qui contient CUSTOMER        → tout compte connecté (comme avant) ;
 *  - liste d'administration (ADMIN / SUPER_ADMIN, sans CUSTOMER) → ce rôle obligatoire, SUPER_ADMIN passe toujours ;
 *  - autre liste (ex. DELIVER seul)      → inchangé (pas de blocage) ;
 *  - route avec @AllowCompanyPermission  → laissée à AdminOrCompanyPermissionGuard (rôle OU permission).
 */
@Injectable()
export class AuthorizeGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const allowedRoles = this.reflector.getAllAndOverride<string[]>('allowedRoles', targets);
    if (!allowedRoles || allowedRoles.length === 0) return true;
    if (this.reflector.getAllAndOverride(COMPANY_PERMISSION_FALLBACK, targets)) return true;

    const required = allowedRoles.map(norm);
    const isAdminList =
      !required.includes('CUSTOMER') && (required.includes('ADMIN') || required.includes('SUPERADMIN'));

    const request = context.switchToHttp().getRequest();
    const user = request.currentUser;
    if (!user || !user.role) {
      throw new UnauthorizedException('Utilisateur non authentifié ou rôle manquant.');
    }
    if (!isAdminList) return true;

    const role = norm(user.role);
    if (role === 'SUPERADMIN' || required.includes(role)) return true;
    throw new ForbiddenException(`Accès refusé. Rôle requis : ${allowedRoles.join(', ')}.`);
  }
}
