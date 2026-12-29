import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesService } from 'src/files/files.service';
import { AccountingController } from './accounting.controller';
import { AccountingCoreService } from './accounting-core.service';
import { AccountingAdminService } from './accounting-admin.service';
import { AccountingReportsService } from './accounting-reports.service';
import { AccountingSyncService } from './accounting-sync.service';
import { AccountingClosingService } from './accounting-closing.service';
import { AccountingStatementsService } from './accounting-statements.service';
import { AccountingDashboardService } from './accounting-dashboard.service';
import { AccountingOutflowsService } from './accounting-outflows.service';
import { AccountingSettlementsService } from './accounting-settlements.service';
import { AccOutflowEntity } from './entities/acc-outflow.entity';
import { AccBankReconciliationEntity, AccFixedAssetEntity, AccPostingRuleEntity } from './entities/acc-extra.entity';
import {
  AccAuditLogEntity,
  AccCountrySettingEntity,
  AccExchangeRateEntity,
  AccLedgerEntity,
  AccTaxRateEntity,
} from './entities/acc-settings.entity';
import { AccAccountEntity, AccFiscalYearEntity, AccJournalEntity, AccPeriodEntity, AccThirdPartyEntity } from './entities/acc-structure.entity';
import { AccAttachmentEntity, AccEntryEntity, AccEntryLineEntity } from './entities/acc-entry.entity';

/**
 * 📒 Comptabilité SYSCOHADA dans le back-office de Favor Group : opérations du système seulement, tableau de bord pro.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      AccLedgerEntity,
      AccCountrySettingEntity,
      AccTaxRateEntity,
      AccExchangeRateEntity,
      AccAuditLogEntity,
      AccFiscalYearEntity,
      AccPeriodEntity,
      AccAccountEntity,
      AccJournalEntity,
      AccThirdPartyEntity,
      AccEntryEntity,
      AccEntryLineEntity,
      AccAttachmentEntity,
      AccPostingRuleEntity,
      AccFixedAssetEntity,
      AccBankReconciliationEntity,
      AccOutflowEntity,
    ]),
  ],
  controllers: [AccountingController],
  providers: [AccountingCoreService, AccountingAdminService, AccountingReportsService, AccountingSyncService, AccountingClosingService, AccountingStatementsService, AccountingDashboardService, AccountingOutflowsService, AccountingSettlementsService, FilesService],
  exports: [AccountingCoreService],
})
export class AccountingModule {}
