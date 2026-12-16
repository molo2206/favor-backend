import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';

/**
 * 🏢 Filtrage par BRANCHE réutilisable pour les listes/dashboards back-office.
 *
 *   - Chaque utilisateur ne voit QUE les enregistrements de SA branche active
 *     (colonne `processingBranchId`/`branchId`), + les anciens non estampillés (NULL).
 *   - ⚠️ La branche PRINCIPALE n'est PAS une exception : elle ne voit que ses propres
 *     données, comme toute autre branche.
 *   - Seul cas « voit tout » : aucune branche active résolue (super admin sans branche,
 *     seed, flux public) → pas de filtre.
 *
 * Usage dans un service de liste :
 *   await this.branchScope.apply(qb, 'alias', user);
 */
@Injectable()
export class BranchScopeHelper {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Résout la branche de l'utilisateur : voit-il tout, et quelle est sa branche ? */
  async resolve(user: any): Promise<{ isMain: boolean; branchId: string | null }> {
    const branchId = user?.activeBranchId ?? null;
    if (!branchId) return { isMain: true, branchId: null }; // pas de branche → voit tout
    try {
      const rows = await this.dataSource.query(
        'SELECT isMain FROM branches WHERE id = ? LIMIT 1',
        [branchId],
      );
      const isMain = !!(Array.isArray(rows) && rows[0] && Number(rows[0].isMain));
      return { isMain, branchId };
    } catch {
      // En cas de souci (colonne absente…), on ne bloque pas : voit tout
      return { isMain: true, branchId };
    }
  }

  /**
   * Applique le filtre branche à un QueryBuilder.
   * @param qb     le QueryBuilder
   * @param alias  l'alias de l'entité (ex. 'prospect')
   * @param user   l'utilisateur courant (avec activeBranchId)
   * @param column la colonne branche de la table : `branchId` si elle existe déjà,
   *               sinon `processingBranchId` (estampillé automatiquement). Défaut: processingBranchId.
   */
  async apply<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    alias: string,
    user: any,
    column: string = 'processingBranchId',
  ): Promise<SelectQueryBuilder<T>> {
    const { branchId } = await this.resolve(user);
    if (!branchId) return qb; // pas de branche active → voit tout
    // 🔎 Choisit la VRAIE colonne branche de l'entité : évite "Unknown column processingBranchId"
    const col = this.resolveBranchColumn(qb, alias, column);
    if (!col) return qb; // aucune colonne branche sur cette table → pas de filtre (au lieu de planter)
    qb.andWhere(
      `(${alias}.${col} = :__scopeBranchId OR ${alias}.${col} IS NULL)`,
      { __scopeBranchId: branchId },
    );
    return qb;
  }

  /**
   * Détermine la colonne branche réellement présente sur l'entité de l'alias.
   * Ordre de préférence : la colonne demandée → `branchId` → `processingBranchId`.
   * Retourne null si l'entité n'a aucune de ces colonnes (on n'ajoute alors pas de filtre).
   */
  private resolveBranchColumn<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    alias: string,
    preferred: string,
  ): string | null {
    try {
      const meta = qb.expressionMap.aliases.find((a) => a.name === alias)?.metadata;
      const props = meta?.columns?.map((c) => c.propertyName) ?? [];
      if (!props.length) return preferred; // métadonnées indisponibles → comportement d'origine
      if (props.includes(preferred)) return preferred;
      if (props.includes('branchId')) return 'branchId';
      if (props.includes('processingBranchId')) return 'processingBranchId';
      return null; // table sans colonne branche
    } catch {
      return preferred;
    }
  }

  /** Variante WHERE (objet find) : retourne la condition à fusionner, ou null si « voit tout ». */
  async condition(user: any): Promise<{ isMain: boolean; branchId: string | null }> {
    return this.resolve(user);
  }
}
