import { CompanyPlatform } from '../entities/company.entity';

/**
 * 🏢 RÈGLE MÉTIER CENTRALE — visibilité des entreprises de l'utilisateur selon la plateforme
 * (en-tête `x-platform`). À utiliser PARTOUT où l'on récupère / affiche / sélectionne les
 * entreprises associées à l'utilisateur connecté, pour garantir un comportement cohérent.
 *
 *  - `group`  (Backoffice / Favor Group) → TOUTES les entreprises associées (aucun filtre).
 *  - `admin` (Favor Admin), `web`, `mobile`, `driver`, inconnu → toutes SAUF le groupe (FavorGroup).
 */

/** Normalise la valeur brute de l'en-tête x-platform. */
export function normalizePlatform(raw?: string | null): string {
  return String(raw ?? '').toLowerCase().trim();
}

/** typePlatform d'une entreprise (robuste aux objets/enum) ; défaut = FavorHelp. */
export function companyPlatformOf(company: any): CompanyPlatform {
  const raw: any = company?.typePlatform;
  const val = raw && typeof raw === 'object' ? raw.typePlatform : raw;
  return (val as CompanyPlatform) ?? CompanyPlatform.FAVOR_HELP;
}

/** Une entreprise appartient-elle au groupe (FavorGroup) ? */
export function isGroupCompany(company: any): boolean {
  return companyPlatformOf(company) === CompanyPlatform.FAVOR_GROUP;
}

/**
 * Une entreprise est-elle visible pour la plateforme donnée ?
 * (voir la règle métier en tête de fichier)
 */
export function isCompanyVisibleForPlatform(company: any, platform?: string | null): boolean {
  const p = normalizePlatform(platform);
  if (p === 'group') return true;        // Backoffice (Favor Group) : toutes les entreprises
  return !isGroupCompany(company);       // Favor Admin & autres : tout sauf le groupe
}

/**
 * Filtre une liste de `user_has_company` selon la plateforme.
 * @param uhcList  liste des liens user↔company (chaque élément doit exposer `.company`)
 * @param platform valeur de l'en-tête x-platform
 */
export function filterUserCompaniesByPlatform<T extends { company?: any }>(
  uhcList: T[] | null | undefined,
  platform?: string | null,
): T[] {
  return (uhcList || []).filter((uhc) => isCompanyVisibleForPlatform(uhc?.company, platform));
}
