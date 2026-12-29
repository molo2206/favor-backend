import { Injectable, OnModuleInit } from '@nestjs/common';
import { DataSource, EntitySubscriberInterface, InsertEvent } from 'typeorm';
import { currentAudit } from 'src/audit/context/audit-context';

/**
 * 🏢 Estampille automatiquement la BRANCHE à l'insertion, depuis la branche ACTIVE de
 * l'utilisateur (résolue par CurrentUserMiddleware, stockée dans le contexte AsyncLocalStorage).
 *
 * Remplit, quand la colonne existe ET qu'elle est vide :
 *   - `branchId`            (tables qui ont déjà cette colonne : prospects, employees, cash_*, …)
 *   - `processingBranchId`  (tables sans branchId : activities, opportunities, …)
 *
 * - La branche active est toujours résolue en amont par le middleware, qui retombe
 *   automatiquement sur la BRANCHE PRINCIPALE de l'entreprise si le compte n'en a aucune.
 * - N'écrase jamais une valeur déjà fournie explicitement par le service.
 * - Aucune branche résolue (seed, migration, flux public) → ne fait rien, sans erreur.
 */
@Injectable()
export class BranchStampSubscriber implements EntitySubscriberInterface<any>, OnModuleInit {
  /** Colonnes branche à remplir automatiquement (si présentes et vides) */
  private static readonly BRANCH_COLUMNS = ['branchId', 'processingBranchId'];

  constructor(private readonly dataSource: DataSource) {}

  onModuleInit() {
    if (!this.dataSource.subscribers.includes(this)) this.dataSource.subscribers.push(this);
  }

  beforeInsert(event: InsertEvent<any>) {
    const entity = event.entity;
    if (!entity) return;

    const branchId = currentAudit()?.branchId;
    if (!branchId) return; // pas de branche résolue → rien à estampiller (sans erreur)

    const cols = (event.metadata?.columns ?? []).map((c: any) => c.propertyName);
    for (const col of BranchStampSubscriber.BRANCH_COLUMNS) {
      if (!cols.includes(col)) continue; // la table n'a pas cette colonne
      if (entity[col]) continue;         // déjà renseignée explicitement → on respecte
      entity[col] = branchId;            // ✅ remplie depuis la branche active
    }
  }
}
