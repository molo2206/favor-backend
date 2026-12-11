import { Global, Module } from '@nestjs/common';
import { BranchStampSubscriber } from './branch-stamp.subscriber';
import { BranchScopeHelper } from './branch-scope.helper';

/**
 * 🏢 Trace par branche :
 *   - BranchStampSubscriber : estampille `processingBranchId` à l'insertion
 *   - BranchScopeHelper : filtre les listes/dashboards par branche (réutilisable partout)
 * Global → injectable dans n'importe quel module sans import.
 */
@Global()
@Module({
  providers: [BranchStampSubscriber, BranchScopeHelper],
  exports: [BranchStampSubscriber, BranchScopeHelper],
})
export class BranchContextModule {}
