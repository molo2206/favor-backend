import { Body, Controller, Delete, ForbiddenException, Get, Injectable, CanActivate, ExecutionContext, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserRole } from 'src/users/enum/user-role-enum';
import { UserEntity } from 'src/users/entities/user.entity';
import { AccountingAdminService } from './accounting-admin.service';
import { AccountingReportsService } from './accounting-reports.service';
import { AccountingSyncService } from './accounting-sync.service';
import { AccountingClosingService } from './accounting-closing.service';
import { AccountingStatementsService } from './accounting-statements.service';
import { AccountingDashboardService } from './accounting-dashboard.service';
import { AccountingOutflowsService } from './accounting-outflows.service';
import { AccountingSettlementsService } from './accounting-settlements.service';
import {
  AutoLetterDto,
  BalanceQueryDto,
  LetterDto,
  PeriodQueryDto,
  ProDashboardQueryDto,
  ReconcileDto,
  SyncDto,
  UnletterDto,
  UpsertPostingRuleDto,
  CreateAccountDto,
  CreateExchangeRateDto,
  CreateJournalDto,
  CreateLedgerDto,
  CreateTaxRateDto,
  CreateThirdPartyDto,
  EntriesQueryDto,
  LedgerReportQueryDto,
  OpenFiscalYearDto,
  ThirdPartyBalanceQueryDto,
  SettlementCandidatesQueryDto,
  CreateSettlementsDto,
  SettlementsQueryDto,
  UpdateAccountDto,
  UpdateCountrySettingDto,
  UpdateJournalDto,
  UpdateLedgerDto,
  UpdateTaxRateDto,
  UpdateThirdPartyDto,
  CreateOutflowDto,
  UpdateOutflowDto,
  OutflowsQueryDto,
  CancelOutflowDto,
  OutflowAvailableQueryDto,
  OutflowGuideQueryDto,
  CreateEntryDto,
  UpdateEntryDto,
  ReverseEntryDto,
} from './dto/accounting.dto';

const who = (u: UserEntity) => ({ id: u?.id, fullName: u?.fullName, role: u?.role });

/** Permission « Comptabilité » (resources.key = ACCOUNTING) */
const ACC = 'ACCOUNTING';

/** 🏢 La comptabilité est dans le back-office de Favor Group seulement (SUPER_ADMIN : toujours) */
@Injectable()
export class FavorGroupAccountingGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.user ?? req.currentUser;
    if (String(user?.role) === UserRole.SUPER_ADMIN) return true;
    const companyId = user?.activeCompanyId;
    if (!companyId) throw new ForbiddenException('Aucune entreprise active.');
    const rows: any[] = await this.dataSource.query('SELECT typePlatform FROM company WHERE id = ? LIMIT 1', [companyId]);
    if (String(rows[0]?.typePlatform ?? '') !== 'FavorGroup') {
      throw new ForbiddenException('La comptabilité est disponible seulement dans le back-office de Favor Group.');
    }
    return true;
  }
}

/**
 * 📒 COMPTABILITÉ — BACK-OFFICE FAVOR GROUP — /backoffice/accounting
 * Permission ACCOUNTING : lecture (voir), création, mise à jour, suppression, gestion (synchroniser, clôturer une période, valider).
 * 29/12/2026 : PLUS d'écritures automatiques ; saisie libre par le comptable (POST entries, PATCH/DELETE entries/:id,
 * POST entries/:id/validate, POST entries/:id/reverse { reason }) et SORTIES MANUELLES (brouillon → validation → annulation).
 * pas d'immobilisation, pas de bilan.
 *
 * Tableau de bord   GET dashboard (?from=&to=&countryId=&branchId=&currency=)
 * Sorties           GET outflows/categories · GET outflows/available?fundingSource=&currency= · GET outflows/guide · GET outflows · GET outflows/:id · POST outflows · PATCH outflows/:id · DELETE outflows/:id
 *                   POST outflows/:id/attachments (form-data « file ») · POST outflows/:id/validate · POST outflows/:id/cancel { reason }
 * Régularisation    GET settlements/candidates?to= · GET settlements · POST settlements · POST settlements/:entryId/cancel { reason }
 * Paramétrage       POST setup · GET/POST ledgers · PATCH ledgers/:id · GET countries · PATCH countries/:countryId
 * Plan / journaux   GET/POST accounts · PATCH accounts/:id · GET/POST journals · PATCH journals/:id
 * Tiers             GET/POST third-parties · PATCH third-parties/:id
 * TVA / change      GET/POST tax-rates · PATCH tax-rates/:id · GET/POST exchange-rates · DELETE exchange-rates/:id
 * Périodes          GET/POST fiscal-years · POST periods/:id/close · POST periods/:id/reopen
 * Écritures         GET entries · GET entries/:id · POST entries/:id/validate (écritures du système seulement)
 * États             GET reports/general-ledger · reports/trial-balance · reports/third-parties · GET audit
 * Automatique       GET/POST posting-rules · DELETE posting-rules/:id · POST sync · GET sync/preview/:sourceType/:sourceId
 * Lettrage          GET lettering · POST lettering · POST lettering/auto · POST lettering/remove
 * Rapprochements    GET reconciliations/draft · POST reconciliations · DELETE reconciliations/lines/:lineId
 * Résultats         GET statements/income-statement · cash-flow · vat · analytics · monthly
 */
@Controller('backoffice/accounting')
@UseGuards(AuthentificationGuard, CompanyPermissionsGuard, FavorGroupAccountingGuard)
export class AccountingController {
  constructor(
    private readonly admin: AccountingAdminService,
    private readonly reports: AccountingReportsService,
    private readonly sync: AccountingSyncService,
    private readonly closing: AccountingClosingService,
    private readonly statements: AccountingStatementsService,
    private readonly dashboardService: AccountingDashboardService,
    private readonly outflows: AccountingOutflowsService,
    private readonly settlements: AccountingSettlementsService,
  ) {}

  // ───────── 🧾 Régularisation des paiements déjà faits hors système (vendeurs et partenaires) ─────────
  /** Soldes à régulariser jusqu'à ?to=, par devise : &kind=VENDORS|DRIVERS &position=DUE_TO (à payer) | DUE_FROM (à encaisser) */
  @Get('settlements/candidates')
  @Permissions({ resource: ACC, action: 'canRead' })
  settlementCandidates(@Query() q: SettlementCandidatesQueryDto) {
    return this.settlements.candidates(q);
  }

  @Get('settlements')
  @Permissions({ resource: ACC, action: 'canRead' })
  listSettlements(@Query() q: SettlementsQueryDto) {
    return this.settlements.list(q);
  }

  /** Marquer comme payé ou reçu (le sens suit le solde du tiers) : { to, paymentDate?, treasuryType?, provider?, branchId?, note?, items: [{ thirdPartyId, currency, amount }] } */
  @Post('settlements')
  @Permissions({ resource: ACC, action: 'canManage' })
  createSettlements(@Body() dto: CreateSettlementsDto, @CurrentUser() u: UserEntity) {
    return this.settlements.create(dto, who(u));
  }

  /** Annuler une régularisation : { reason } */
  @Post('settlements/:entryId/cancel')
  @Permissions({ resource: ACC, action: 'canManage' })
  cancelSettlement(@Param('entryId', ParseUUIDPipe) entryId: string, @Body() dto: CancelOutflowDto, @CurrentUser() u: UserEntity) {
    return this.settlements.cancel(entryId, dto.reason, who(u));
  }

  // ───────── 💸 Sorties manuelles ─────────
  @Get('outflows/categories')
  @Permissions({ resource: ACC, action: 'canRead' })
  outflowCategories() {
    return this.outflows.categories();
  }

  /** 🧭 Guide de saisie : ?fundingSource=&currency=&treasuryType=&provider=&branchId= → reste, solde, maximum */
  @Get('outflows/guide')
  @Permissions({ resource: ACC, action: 'canRead' })
  outflowGuide(@Query() q: OutflowGuideQueryDto) {
    return this.outflows.guide(q);
  }

  /** 💰 Reste disponible d'une entrée : ?fundingSource=ORDER&currency=USD (sans devise : toutes les devises) */
  @Get('outflows/available')
  @Permissions({ resource: ACC, action: 'canRead' })
  async outflowAvailable(@Query() q: OutflowAvailableQueryDto) {
    const ledger = await this.outflows.ledgerFor(q.ledgerId);
    if (q.currency) return { data: [await this.outflows.available(ledger.id, q.fundingSource, q.currency)] };
    const curs = await this.outflows.currenciesOf(ledger.id, q.fundingSource);
    return { data: await Promise.all(curs.map((c) => this.outflows.available(ledger.id, q.fundingSource, c))) };
  }

  @Get('outflows')
  @Permissions({ resource: ACC, action: 'canRead' })
  listOutflows(@Query() q: OutflowsQueryDto) {
    return this.outflows.list(q);
  }

  @Get('outflows/:id')
  @Permissions({ resource: ACC, action: 'canRead' })
  outflow(@Param('id', ParseUUIDPipe) id: string) {
    return this.outflows.detail(id);
  }

  /** Saisir une sortie (brouillon) */
  @Post('outflows')
  @Permissions({ resource: ACC, action: 'canCreate' })
  createOutflow(@Body() dto: CreateOutflowDto, @CurrentUser() u: UserEntity) {
    return this.outflows.create(dto, who(u));
  }

  @Patch('outflows/:id')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  updateOutflow(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOutflowDto, @CurrentUser() u: UserEntity) {
    return this.outflows.update(id, dto, who(u));
  }

  @Delete('outflows/:id')
  @Permissions({ resource: ACC, action: 'canDelete' })
  deleteOutflow(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.outflows.remove(id, who(u));
  }

  @Post('outflows/:id/attachments')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  addOutflowAttachment(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File, @CurrentUser() u: UserEntity) {
    return this.outflows.addAttachment(id, file, who(u));
  }

  /** Valider : la sortie est comptabilisée */
  @Post('outflows/:id/validate')
  @Permissions({ resource: ACC, action: 'canManage' })
  validateOutflow(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.outflows.validate(id, who(u));
  }

  /** Annuler une sortie validée (écriture inverse) */
  @Post('outflows/:id/cancel')
  @Permissions({ resource: ACC, action: 'canManage' })
  cancelOutflow(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelOutflowDto, @CurrentUser() u: UserEntity) {
    return this.outflows.cancel(id, dto, who(u));
  }

  /** 📊 Tableau de bord pro */
  @Get('dashboard')
  @Permissions({ resource: ACC, action: 'canRead' })
  dashboard(@Query() q: ProDashboardQueryDto) {
    return this.dashboardService.pro(q).then((data) => ({ data }));
  }

  // ───────── Paramétrage ─────────
  /** Met à jour ce qui manque (plan, journaux, pays, exercice en cours). Se fait aussi au démarrage. */
  @Post('setup')
  @Permissions({ resource: ACC, action: 'canManage' })
  setup(@CurrentUser() u: UserEntity) {
    return this.admin.setup(who(u));
  }

  @Get('ledgers')
  @Permissions({ resource: ACC, action: 'canRead' })
  ledgers() {
    return this.admin.listLedgers();
  }

  @Post('ledgers')
  @Permissions({ resource: ACC, action: 'canCreate' })
  createLedger(@Body() dto: CreateLedgerDto, @CurrentUser() u: UserEntity) {
    return this.admin.createLedger(dto, who(u));
  }

  @Patch('ledgers/:id')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  updateLedger(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLedgerDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateLedger(id, dto, who(u));
  }

  @Get('countries')
  @Permissions({ resource: ACC, action: 'canRead' })
  countries() {
    return this.admin.listCountries();
  }

  @Patch('countries/:countryId')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  updateCountry(@Param('countryId', ParseUUIDPipe) countryId: string, @Body() dto: UpdateCountrySettingDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateCountry(countryId, dto, who(u));
  }

  // ───────── Plan comptable ─────────
  @Get('accounts')
  @Permissions({ resource: ACC, action: 'canRead' })
  accounts(@Query() q: { ledgerId?: string; search?: string; accountClass?: number; prefix?: string; active?: string }) {
    return this.admin.listAccounts(q);
  }

  @Post('accounts')
  @Permissions({ resource: ACC, action: 'canCreate' })
  createAccount(@Body() dto: CreateAccountDto, @CurrentUser() u: UserEntity) {
    return this.admin.createAccount(dto, who(u));
  }

  @Patch('accounts/:id')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  updateAccount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAccountDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateAccount(id, dto, who(u));
  }

  // ───────── Journaux ─────────
  @Get('journals')
  @Permissions({ resource: ACC, action: 'canRead' })
  journals(@Query('ledgerId') ledgerId?: string) {
    return this.admin.listJournals(ledgerId);
  }

  @Post('journals')
  @Permissions({ resource: ACC, action: 'canCreate' })
  createJournal(@Body() dto: CreateJournalDto, @CurrentUser() u: UserEntity) {
    return this.admin.createJournal(dto, who(u));
  }

  @Patch('journals/:id')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  updateJournal(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateJournalDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateJournal(id, dto, who(u));
  }

  // ───────── Tiers ─────────
  @Get('third-parties')
  @Permissions({ resource: ACC, action: 'canRead' })
  thirdParties(@Query() q: { ledgerId?: string; type?: string; search?: string; page?: number; limit?: number }) {
    return this.admin.listThirdParties(q);
  }

  @Post('third-parties')
  @Permissions({ resource: ACC, action: 'canCreate' })
  createThirdParty(@Body() dto: CreateThirdPartyDto, @CurrentUser() u: UserEntity) {
    return this.admin.createThirdParty(dto, who(u));
  }

  @Patch('third-parties/:id')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  updateThirdParty(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateThirdPartyDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateThirdParty(id, dto, who(u));
  }

  // ───────── TVA ─────────
  @Get('tax-rates')
  @Permissions({ resource: ACC, action: 'canRead' })
  taxRates(@Query('countryId') countryId?: string) {
    return this.admin.listTaxRates(countryId);
  }

  @Post('tax-rates')
  @Permissions({ resource: ACC, action: 'canCreate' })
  createTaxRate(@Body() dto: CreateTaxRateDto, @CurrentUser() u: UserEntity) {
    return this.admin.createTaxRate(dto, who(u));
  }

  @Patch('tax-rates/:id')
  @Permissions({ resource: ACC, action: 'canUpdate' })
  updateTaxRate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTaxRateDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateTaxRate(id, dto, who(u));
  }

  // ───────── Taux de change ─────────
  @Get('exchange-rates')
  @Permissions({ resource: ACC, action: 'canRead' })
  exchangeRates(@Query() q: { currency?: string; from?: string; to?: string }) {
    return this.admin.listExchangeRates(q);
  }

  @Post('exchange-rates')
  @Permissions({ resource: ACC, action: 'canCreate' })
  createExchangeRate(@Body() dto: CreateExchangeRateDto, @CurrentUser() u: UserEntity) {
    return this.admin.createExchangeRate(dto, who(u));
  }

  @Delete('exchange-rates/:id')
  @Permissions({ resource: ACC, action: 'canDelete' })
  deleteExchangeRate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.deleteExchangeRate(id, who(u));
  }

  // ───────── Exercices et périodes ─────────
  @Get('fiscal-years')
  @Permissions({ resource: ACC, action: 'canRead' })
  fiscalYears(@Query('ledgerId') ledgerId?: string) {
    return this.admin.listFiscalYears(ledgerId);
  }

  @Post('fiscal-years')
  @Permissions({ resource: ACC, action: 'canCreate' })
  openFiscalYear(@Body() dto: OpenFiscalYearDto, @CurrentUser() u: UserEntity) {
    return this.admin.openFiscalYear(dto, who(u));
  }

  @Post('periods/:id/close')
  @Permissions({ resource: ACC, action: 'canManage' })
  closePeriod(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.closePeriod(id, who(u));
  }

  @Post('periods/:id/reopen')
  @Permissions({ resource: ACC, action: 'canManage' })
  reopenPeriod(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.reopenPeriod(id, who(u));
  }

  // ───────── Écritures ─────────
  @Get('entries')
  @Permissions({ resource: ACC, action: 'canRead' })
  entries(@Query() q: EntriesQueryDto) {
    return this.admin.listEntries(q);
  }

  @Get('entries/:id')
  @Permissions({ resource: ACC, action: 'canRead' })
  entry(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.getEntryDetail(id).then((data) => ({ data }));
  }

  // ✍️ Saisie libre par le comptable (29/12/2026) : brouillon → validation → annulation par contre-passation
  @Post('entries')
  @Permissions({ resource: ACC, action: 'canManage' })
  createEntry(@Body() dto: CreateEntryDto, @CurrentUser() u: UserEntity) {
    return this.admin.createEntry(dto, who(u));
  }

  @Patch('entries/:id')
  @Permissions({ resource: ACC, action: 'canManage' })
  updateEntry(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEntryDto, @CurrentUser() u: UserEntity) {
    return this.admin.updateEntry(id, dto, who(u));
  }

  @Delete('entries/:id')
  @Permissions({ resource: ACC, action: 'canManage' })
  deleteEntry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.deleteEntry(id, who(u));
  }

  @Post('entries/:id/reverse')
  @Permissions({ resource: ACC, action: 'canManage' })
  reverseEntry(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReverseEntryDto, @CurrentUser() u: UserEntity) {
    return this.admin.reverseEntry(id, dto, who(u));
  }

  @Post('entries/:id/validate')
  @Permissions({ resource: ACC, action: 'canManage' })
  validateEntry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.admin.validateEntry(id, who(u));
  }

  @Get('reports/general-ledger')
  @Permissions({ resource: ACC, action: 'canRead' })
  generalLedger(@Query() q: LedgerReportQueryDto) {
    return this.reports.generalLedger(q);
  }

  @Get('reports/trial-balance')
  @Permissions({ resource: ACC, action: 'canRead' })
  trialBalance(@Query() q: BalanceQueryDto) {
    return this.reports.trialBalance(q);
  }

  @Get('reports/third-parties')
  @Permissions({ resource: ACC, action: 'canRead' })
  thirdPartyBalance(@Query() q: ThirdPartyBalanceQueryDto) {
    return this.reports.thirdPartyBalance(q);
  }

  // ───────── Audit ─────────
  @Get('audit')
  @Permissions({ resource: ACC, action: 'canRead' })
  audit(@Query() q: { ledgerId?: string; objectType?: string; objectId?: string; userId?: string; from?: string; to?: string; page?: number; limit?: number }) {
    return this.admin.listAudit(q);
  }

  // ═════════ Étape 2 : écritures automatiques ═════════
  @Get('posting-rules')
  @Permissions({ resource: ACC, action: 'canRead' })
  postingRules(@Query('ledgerId') ledgerId?: string) {
    return this.sync.listRules(ledgerId);
  }

  /** Créer ou modifier un schéma (général, ou propre à une entreprise avec companyId) */
  @Post('posting-rules')
  @Permissions({ resource: ACC, action: 'canCreate' })
  upsertPostingRule(@Body() dto: UpsertPostingRuleDto, @CurrentUser() u: UserEntity) {
    return this.sync.upsertRule(dto, who(u));
  }

  @Delete('posting-rules/:id')
  @Permissions({ resource: ACC, action: 'canDelete' })
  deletePostingRule(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: UserEntity) {
    return this.sync.deleteRule(id, who(u));
  }

  /** Lancer la comptabilisation maintenant (elle tourne aussi toute seule toutes les 5 minutes) */
  @Post('sync')
  @Permissions({ resource: ACC, action: 'canManage' })
  runSync(@Body() dto: SyncDto, @CurrentUser() u: UserEntity) {
    return this.sync.sync(dto.ledgerId ?? null, who(u), dto.sources as any);
  }

  /** Voir l'écriture qu'une opération donnerait, et celles déjà passées */
  @Get('sync/preview/:sourceType/:sourceId')
  @Permissions({ resource: ACC, action: 'canRead' })
  preview(@Param('sourceType') sourceType: string, @Param('sourceId') sourceId: string, @Query('ledgerId') ledgerId?: string) {
    return this.sync.preview(sourceType, sourceId, ledgerId);
  }

  /** Dotations aux amortissements jusqu'au mois indiqué */
  @Get('lettering')
  @Permissions({ resource: ACC, action: 'canRead' })
  unlettered(@Query() q: { ledgerId?: string; thirdPartyId?: string; accountNumber?: string }) {
    return this.closing.unletteredLines(q);
  }

  @Post('lettering')
  @Permissions({ resource: ACC, action: 'canCreate' })
  letter(@Body() dto: LetterDto, @CurrentUser() u: UserEntity) {
    return this.closing.letter(dto, who(u));
  }

  @Post('lettering/auto')
  @Permissions({ resource: ACC, action: 'canCreate' })
  autoLetter(@Body() dto: AutoLetterDto, @CurrentUser() u: UserEntity) {
    return this.closing.autoLetter(dto, who(u));
  }

  @Post('lettering/remove')
  @Permissions({ resource: ACC, action: 'canCreate' })
  unletter(@Body() dto: UnletterDto, @CurrentUser() u: UserEntity) {
    return this.closing.unletter(dto, who(u));
  }

  // ═════════ Étape 3 : rapprochements ═════════
  @Get('reconciliations/draft')
  @Permissions({ resource: ACC, action: 'canRead' })
  reconciliationDraft(@Query() q: { ledgerId?: string; accountNumber: string; statementDate: string }) {
    return this.closing.reconciliationDraft(q);
  }

  @Post('reconciliations')
  @Permissions({ resource: ACC, action: 'canCreate' })
  reconcile(@Body() dto: ReconcileDto, @CurrentUser() u: UserEntity) {
    return this.closing.reconcile(dto as any, who(u));
  }

  @Delete('reconciliations/lines/:lineId')
  @Permissions({ resource: ACC, action: 'canDelete' })
  unreconcile(@Param('lineId', ParseUUIDPipe) lineId: string, @CurrentUser() u: UserEntity) {
    return this.closing.unreconcileLine(lineId, who(u));
  }

  // ═════════ Étape 3 : états financiers ═════════
  @Get('statements/income-statement')
  @Permissions({ resource: ACC, action: 'canRead' })
  incomeStatement(@Query() q: PeriodQueryDto) {
    return this.statements.withCurrencies(q, (x) => this.statements.incomeStatement(x));
  }

  @Get('statements/cash-flow')
  @Permissions({ resource: ACC, action: 'canRead' })
  cashFlow(@Query() q: PeriodQueryDto) {
    return this.statements.withCurrencies(q, (x) => this.statements.cashFlow(x));
  }

  @Get('statements/vat')
  @Permissions({ resource: ACC, action: 'canRead' })
  vat(@Query() q: PeriodQueryDto) {
    return this.statements.withCurrencies(q, (x) => this.statements.vatReturn(x));
  }

  // ═════════ Étape 4 : analytique ═════════
  /** Résultat par branche (défaut), par pays ou par activité : dimension=branch|country|activity */
  @Get('statements/analytics')
  @Permissions({ resource: ACC, action: 'canRead' })
  analytics(@Query() q: PeriodQueryDto) {
    return this.statements.analytics(q);
  }

  @Get('statements/monthly')
  @Permissions({ resource: ACC, action: 'canRead' })
  monthly(@Query() q: PeriodQueryDto) {
    return this.statements.monthly(q);
  }
}
