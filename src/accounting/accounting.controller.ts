import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserRole } from 'src/users/enum/user-role-enum';
import { UserEntity } from 'src/users/entities/user.entity';
import { AccountingAdminService } from './accounting-admin.service';
import { AccountingReportsService } from './accounting-reports.service';
import { AccountingSyncService } from './accounting-sync.service';
import { AccountingClosingService } from './accounting-closing.service';
import { AccountingStatementsService } from './accounting-statements.service';
import {
  AutoLetterDto,
  BalanceQueryDto,
  CreateFixedAssetDto,
  DisposeAssetDto,
  LetterDto,
  PeriodQueryDto,
  ReconcileDto,
  RunDepreciationDto,
  SyncDto,
  UnletterDto,
  UpsertPostingRuleDto,
  CreateAccountDto,
  CreateEntryDto,
  CreateExchangeRateDto,
  CreateJournalDto,
  CreateLedgerDto,
  CreateTaxRateDto,
  CreateThirdPartyDto,
  EntriesQueryDto,
  LedgerReportQueryDto,
  OpenFiscalYearDto,
  ReverseEntryDto,
  ThirdPartyBalanceQueryDto,
  UpdateAccountDto,
  UpdateCountrySettingDto,
  UpdateEntryDto,
  UpdateJournalDto,
  UpdateLedgerDto,
  UpdateTaxRateDto,
  UpdateThirdPartyDto,
} from './dto/accounting.dto';

const who = (u: UserEntity) => ({ id: u?.id, fullName: u?.fullName, role: u?.role });

/**
 * 📒 COMPTABILITÉ (Help : ADMIN / SUPER_ADMIN) — /admin/accounting
 *
 * Paramétrage   POST setup · GET/POST/PATCH ledgers · GET countries · PATCH countries/:countryId
 * Plan          GET/POST accounts · PATCH accounts/:id
 * Journaux      GET/POST journals · PATCH journals/:id
 * Tiers         GET/POST third-parties · PATCH third-parties/:id
 * TVA           GET/POST tax-rates · PATCH tax-rates/:id
 * Change        GET/POST exchange-rates · DELETE exchange-rates/:id
 * Exercices     GET fiscal-years · POST fiscal-years · POST periods/:id/close · POST periods/:id/reopen (SUPER_ADMIN)
 * Écritures     GET/POST entries · GET/PATCH/DELETE entries/:id · POST entries/:id/validate · POST entries/:id/reverse
 *               POST entries/:id/attachments (form-data « file ») · DELETE entries/:id/attachments/:attachmentId
 * États         GET reports/general-ledger · GET reports/trial-balance · GET reports/third-parties
 * Audit         GET audit
 *
 * Étape 2 — Automatique   GET/POST posting-rules · DELETE posting-rules/:id · POST sync · GET sync/preview/:sourceType/:sourceId
 * Étape 3 — Clôture       GET/POST fixed-assets · POST fixed-assets/depreciation · POST fixed-assets/:id/dispose
 *                         POST fiscal-years/:id/close (SUPER_ADMIN)
 *                         GET lettering · POST lettering · POST lettering/auto · POST lettering/remove
 *                         GET reconciliations/draft · POST reconciliations · DELETE reconciliations/lines/:lineId
 *            États        GET statements/balance-sheet · income-statement · cash-flow · vat
 * Étape 4 — Analytique    GET statements/analytics · statements/monthly · dashboard
 */
@Controller('admin/accounting')
@UseGuards(AuthentificationGuard, AuthorizeGuard)
@AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
export class AccountingController {
  constructor(
    private readonly admin: AccountingAdminService,
    private readonly reports: AccountingReportsService,
    private readonly sync: AccountingSyncService,
    private readonly closing: AccountingClosingService,
    private readonly statements: AccountingStatementsService,
  ) {}

  // ───────── Paramétrage ─────────
  /** Met à jour ce qui manque (plan, journaux, pays, exercice en cours). Se fait aussi au démarrage. */
  @Post('setup')
  setup(@CurrentUser() u: UserEntity) {
    return this.admin.setup(who(u));
  }

  @Get('ledgers')
  ledgers() {
    return this.admin.listLedgers();
  }

  @Post('ledgers')
  createLedger(@Body() dto: CreateLedgerDto, @CurrentUser() u: UserEntity) {
    return this.admin.createLedger(dto, who(u));
  }

  @Patch('ledgers/:id')
  updateLedger(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLedgerDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateLedger(id, dto, who(u));
  }

  @Get('countries')
  countries() {
    return this.admin.listCountries();
  }

  @Patch('countries/:countryId')
  updateCountry(@Param('countryId', ParseUUIDPipe) countryId: string, @Body() dto: UpdateCountrySettingDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateCountry(countryId, dto, who(u));
  }

  // ───────── Plan comptable ─────────
  @Get('accounts')
  accounts(@Query() q: { ledgerId?: string; search?: string; accountClass?: number; prefix?: string; active?: string }) {
    return this.admin.listAccounts(q);
  }

  @Post('accounts')
  createAccount(@Body() dto: CreateAccountDto, @CurrentUser() u: UserEntity) {
    return this.admin.createAccount(dto, who(u));
  }

  @Patch('accounts/:id')
  updateAccount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAccountDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateAccount(id, dto, who(u));
  }

  // ───────── Journaux ─────────
  @Get('journals')
  journals(@Query('ledgerId') ledgerId?: string) {
    return this.admin.listJournals(ledgerId);
  }

  @Post('journals')
  createJournal(@Body() dto: CreateJournalDto, @CurrentUser() u: UserEntity) {
    return this.admin.createJournal(dto, who(u));
  }

  @Patch('journals/:id')
  updateJournal(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateJournalDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateJournal(id, dto, who(u));
  }

  // ───────── Tiers ─────────
  @Get('third-parties')
  thirdParties(@Query() q: { ledgerId?: string; type?: string; search?: string; page?: number; limit?: number }) {
    return this.admin.listThirdParties(q);
  }

  @Post('third-parties')
  createThirdParty(@Body() dto: CreateThirdPartyDto, @CurrentUser() u: UserEntity) {
    return this.admin.createThirdParty(dto, who(u));
  }

  @Patch('third-parties/:id')
  updateThirdParty(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateThirdPartyDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateThirdParty(id, dto, who(u));
  }

  // ───────── TVA ─────────
  @Get('tax-rates')
  taxRates(@Query('countryId') countryId?: string) {
    return this.admin.listTaxRates(countryId);
  }

  @Post('tax-rates')
  createTaxRate(@Body() dto: CreateTaxRateDto, @CurrentUser() u: UserEntity) {
    return this.admin.createTaxRate(dto, who(u));
  }

  @Patch('tax-rates/:id')
  updateTaxRate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTaxRateDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateTaxRate(id, dto, who(u));
  }

  // ───────── Taux de change ─────────
  @Get('exchange-rates')
  exchangeRates(@Query() q: { currency?: string; from?: string; to?: string }) {
    return this.admin.listExchangeRates(q);
  }

  @Post('exchange-rates')
  createExchangeRate(@Body() dto: CreateExchangeRateDto, @CurrentUser() u: UserEntity) {
    return this.admin.createExchangeRate(dto, who(u));
  }

  @Delete('exchange-rates/:id')
  deleteExchangeRate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.deleteExchangeRate(id, who(u));
  }

  // ───────── Exercices et périodes ─────────
  @Get('fiscal-years')
  fiscalYears(@Query('ledgerId') ledgerId?: string) {
    return this.admin.listFiscalYears(ledgerId);
  }

  @Post('fiscal-years')
  openFiscalYear(@Body() dto: OpenFiscalYearDto, @CurrentUser() u: UserEntity) {
    return this.admin.openFiscalYear(dto, who(u));
  }

  @Post('periods/:id/close')
  closePeriod(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.closePeriod(id, who(u));
  }

  @Post('periods/:id/reopen')
  reopenPeriod(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.reopenPeriod(id, who(u));
  }

  // ───────── Écritures ─────────
  @Get('entries')
  entries(@Query() q: EntriesQueryDto) {
    return this.admin.listEntries(q);
  }

  @Post('entries')
  createEntry(@Body() dto: CreateEntryDto, @CurrentUser() u: UserEntity) {
    return this.admin.createEntry(dto, who(u));
  }

  @Get('entries/:id')
  entry(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.getEntryDetail(id).then((data) => ({ data }));
  }

  @Patch('entries/:id')
  updateEntry(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEntryDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateEntry(id, dto, who(u));
  }

  @Delete('entries/:id')
  deleteEntry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.deleteEntry(id, who(u));
  }

  @Post('entries/:id/validate')
  validateEntry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.validateEntry(id, who(u));
  }

  @Post('entries/:id/reverse')
  reverseEntry(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReverseEntryDto, @CurrentUser() u: UserEntity) {
    return this.admin.reverseEntry(id, dto, who(u));
  }

  @Post('entries/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  addAttachment(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File, @CurrentUser() u: UserEntity) {
    return this.admin.addAttachment(id, file, who(u));
  }

  @Delete('entries/:id/attachments/:attachmentId')
  deleteAttachment(@Param('id', ParseUUIDPipe) id: string, @Param('attachmentId', ParseUUIDPipe) attachmentId: string, @CurrentUser() u: UserEntity) {
    return this.admin.deleteAttachment(id, attachmentId, who(u));
  }

  // ───────── États ─────────
  @Get('reports/general-ledger')
  generalLedger(@Query() q: LedgerReportQueryDto) {
    return this.reports.generalLedger(q);
  }

  @Get('reports/trial-balance')
  trialBalance(@Query() q: BalanceQueryDto) {
    return this.reports.trialBalance(q);
  }

  @Get('reports/third-parties')
  thirdPartyBalance(@Query() q: ThirdPartyBalanceQueryDto) {
    return this.reports.thirdPartyBalance(q);
  }

  // ───────── Audit ─────────
  @Get('audit')
  audit(@Query() q: { ledgerId?: string; objectType?: string; objectId?: string; userId?: string; from?: string; to?: string; page?: number; limit?: number }) {
    return this.admin.listAudit(q);
  }

  // ═════════ Étape 2 : écritures automatiques ═════════
  @Get('posting-rules')
  postingRules(@Query('ledgerId') ledgerId?: string) {
    return this.sync.listRules(ledgerId);
  }

  /** Créer ou modifier un schéma (général, ou propre à une entreprise avec companyId) */
  @Post('posting-rules')
  upsertPostingRule(@Body() dto: UpsertPostingRuleDto, @CurrentUser() u: UserEntity) {
    return this.sync.upsertRule(dto, who(u));
  }

  @Delete('posting-rules/:id')
  deletePostingRule(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.sync.deleteRule(id, who(u));
  }

  /** Lancer la comptabilisation maintenant (elle tourne aussi toute seule toutes les 5 minutes) */
  @Post('sync')
  runSync(@Body() dto: SyncDto, @CurrentUser() u: UserEntity) {
    return this.sync.sync(dto.ledgerId ?? null, who(u), dto.sources as any);
  }

  /** Voir l'écriture qu'une opération donnerait, et celles déjà passées */
  @Get('sync/preview/:sourceType/:sourceId')
  preview(@Param('sourceType') sourceType: string, @Param('sourceId') sourceId: string, @Query('ledgerId') ledgerId?: string) {
    return this.sync.preview(sourceType, sourceId, ledgerId);
  }

  // ═════════ Étape 3 : immobilisations ═════════
  @Get('fixed-assets')
  fixedAssets(@Query() q: { ledgerId?: string; status?: string; search?: string }) {
    return this.closing.listAssets(q);
  }

  @Post('fixed-assets')
  createFixedAsset(@Body() dto: CreateFixedAssetDto, @CurrentUser() u: UserEntity) {
    return this.closing.createAsset(dto, who(u));
  }

  /** Dotations aux amortissements jusqu'au mois indiqué */
  @Post('fixed-assets/depreciation')
  runDepreciation(@Body() dto: RunDepreciationDto, @CurrentUser() u: UserEntity) {
    return this.closing.runDepreciation(dto, who(u));
  }

  @Post('fixed-assets/:id/dispose')
  disposeAsset(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DisposeAssetDto, @CurrentUser() u: UserEntity) {
    return this.closing.disposeAsset(id, dto, who(u));
  }

  // ═════════ Étape 3 : clôture d'exercice ═════════
  @Post('fiscal-years/:id/close')
  closeFiscalYear(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.closing.closeFiscalYear(id, who(u));
  }

  // ═════════ Étape 3 : lettrage ═════════
  @Get('lettering')
  unlettered(@Query() q: { ledgerId?: string; thirdPartyId?: string; accountNumber?: string }) {
    return this.closing.unletteredLines(q);
  }

  @Post('lettering')
  letter(@Body() dto: LetterDto, @CurrentUser() u: UserEntity) {
    return this.closing.letter(dto, who(u));
  }

  @Post('lettering/auto')
  autoLetter(@Body() dto: AutoLetterDto, @CurrentUser() u: UserEntity) {
    return this.closing.autoLetter(dto, who(u));
  }

  @Post('lettering/remove')
  unletter(@Body() dto: UnletterDto, @CurrentUser() u: UserEntity) {
    return this.closing.unletter(dto, who(u));
  }

  // ═════════ Étape 3 : rapprochements ═════════
  @Get('reconciliations/draft')
  reconciliationDraft(@Query() q: { ledgerId?: string; accountNumber: string; statementDate: string }) {
    return this.closing.reconciliationDraft(q);
  }

  @Post('reconciliations')
  reconcile(@Body() dto: ReconcileDto, @CurrentUser() u: UserEntity) {
    return this.closing.reconcile(dto as any, who(u));
  }

  @Delete('reconciliations/lines/:lineId')
  unreconcile(@Param('lineId', ParseUUIDPipe) lineId: string, @CurrentUser() u: UserEntity) {
    return this.closing.unreconcileLine(lineId, who(u));
  }

  // ═════════ Étape 3 : états financiers ═════════
  @Get('statements/balance-sheet')
  balanceSheet(@Query() q: PeriodQueryDto) {
    return this.statements.balanceSheet(q);
  }

  @Get('statements/income-statement')
  incomeStatement(@Query() q: PeriodQueryDto) {
    return this.statements.incomeStatement(q);
  }

  @Get('statements/cash-flow')
  cashFlow(@Query() q: PeriodQueryDto) {
    return this.statements.cashFlow(q);
  }

  @Get('statements/vat')
  vat(@Query() q: PeriodQueryDto) {
    return this.statements.vatReturn(q);
  }

  // ═════════ Étape 4 : analytique ═════════
  /** Résultat par branche (défaut), par pays ou par activité : dimension=branch|country|activity */
  @Get('statements/analytics')
  analytics(@Query() q: PeriodQueryDto) {
    return this.statements.analytics(q);
  }

  @Get('statements/monthly')
  monthly(@Query() q: PeriodQueryDto) {
    return this.statements.monthly(q);
  }

  @Get('dashboard')
  dashboard(@Query('ledgerId') ledgerId?: string) {
    return this.statements.dashboard({ ledgerId });
  }
}
