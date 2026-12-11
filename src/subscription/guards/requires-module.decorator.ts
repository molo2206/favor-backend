import { SetMetadata } from '@nestjs/common';

export const REQUIRES_MODULE_KEY = 'requires_module';

/**
 * Force le contrôle d'abonnement sur un module précis pour un contrôleur/route,
 * en complément de la détection automatique par préfixe d'URL.
 *   @RequiresModule('RH')
 */
export const RequiresModule = (code: string) => SetMetadata(REQUIRES_MODULE_KEY, code);

/**
 * 🗺️ Correspondance préfixe d'URL back-office → code de module.
 * Ordre important : le plus spécifique d'abord.
 * (Le préfixe global `api/v1` est retiré avant comparaison.)
 */
export const BACKOFFICE_MODULE_MAP: Array<[string, string]> = [
  ['backoffice/chat', 'CHAT'],
  ['backoffice/finance', 'FINANCE'],
  ['backoffice/fleet', 'LOGISTICS'],
  ['backoffice/logistics', 'LOGISTICS'],
  ['backoffice/media', 'MEDIA'],
  ['backoffice/needs', 'NEEDS'],
  ['commercial', 'COMMERCIAL'],
  ['service-client', 'SERVICE_CLIENT'],
  ['payroll', 'RH'],
  ['positions', 'RH'],
  ['hr', 'RH'],
];

/** Retourne le code de module gated pour un chemin, ou null si non concerné */
export function moduleForPath(rawPath: string): string | null {
  let p = String(rawPath || '').split('?')[0].replace(/^\/+/, '');
  // retirer le préfixe global éventuel (api/v1)
  p = p.replace(/^api\/v\d+\//, '').replace(/^api\//, '');
  for (const [prefix, code] of BACKOFFICE_MODULE_MAP) {
    if (p === prefix || p.startsWith(prefix + '/')) return code;
  }
  return null;
}
