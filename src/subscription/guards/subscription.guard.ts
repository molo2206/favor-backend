import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SubscriptionService } from '../subscription.service';
import { REQUIRES_MODULE_KEY, moduleForPath } from './requires-module.decorator';

/**
 * 🛡️ Guard GLOBAL d'abonnement — ne contrôle QUE les routes back-office.
 *
 * Fonctionnement :
 *   1. on détermine le module requis : décorateur @RequiresModule, sinon préfixe d'URL
 *   2. route non back-office → laissé passer (aucun impact sur le reste de l'app)
 *   3. SUPER_ADMIN → laissé passer
 *   4. essai gratuit en cours → laissé passer (tous modules)
 *   5. abonnement actif incluant le module → laissé passer
 *   6. période de grâce → lecture seule (GET) tolérée
 *   7. sinon → 403 "Abonnement requis"
 *
 * `req.currentUser` est posé en amont par CurrentUserMiddleware (global).
 */
@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly subscriptionService: SubscriptionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req: any = context.switchToHttp().getRequest();

    // 1) module requis : décorateur explicite, sinon détection par URL
    const explicit = this.reflector.getAllAndOverride<string>(REQUIRES_MODULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const path = req.originalUrl || req.url || '';
    const moduleCode = explicit || moduleForPath(path);

    // 2) route non concernée → on ne touche à rien
    if (!moduleCode) return true;

    const user = req.currentUser;
    // 3) pas d'utilisateur : on laisse l'AuthentificationGuard renvoyer 401
    if (!user) return true;

    // SUPER_ADMIN : accès total
    if (String(user.role || '').toUpperCase() === 'SUPER_ADMIN') return true;

    const companyId = user.activeCompanyId;
    // pas d'entreprise active : le contrôleur gérera (ne pas bloquer ici)
    if (!companyId) return true;

    const readOnly = req.method === 'GET' || req.method === 'HEAD';
    const allowed = await this.subscriptionService.hasModuleAccess(companyId, moduleCode, readOnly);

    if (!allowed) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'SUBSCRIPTION_REQUIRED',
        module: moduleCode,
        message: `Votre abonnement ne couvre pas le module « ${moduleCode} ». Veuillez souscrire ou le renouveler.`,
      });
    }
    return true;
  }
}
