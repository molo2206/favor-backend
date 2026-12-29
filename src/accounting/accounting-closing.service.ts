import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { UserRole } from 'src/users/enum/user-role-enum';
import { AccountingCoreService, accToday, AccUserRef, PostLineInput, round2 } from './accounting-core.service';
import { AccBankReconciliationEntity, AccFixedAssetEntity } from './entities/acc-extra.entity';
import { AccEntryEntity, AccEntryLineEntity } from './entities/acc-entry.entity';
import { AccFiscalYearEntity, AccPeriodEntity } from './entities/acc-structure.entity';
import { AccEntryOrigin, AccEntryStatus, AccPeriodStatus } from './accounting.enums';

type U = AccUserRef & { role?: string };
const cents = (n: number) => Math.round(Number(n || 0) * 100);

/** Compte d'amortissement SYSCOHADA d'une immobilisation (2xx → 28xx) */
export function depreciationAccountFor(assetAccount: string): string {
  if (assetAccount.startsWith('21')) return '2813';
  if (assetAccount.startsWith('22') || assetAccount.startsWith('23')) return '283';
  if (assetAccount.startsWith('2441') || assetAccount.startsWith('2442') || assetAccount.startsWith('2444') || assetAccount.startsWith('244')) return '2844';
  if (assetAccount.startsWith('245')) return '2845';
  return '2841';
}

/** 🧾 Étape 3 : immobilisations, amortissements, clôture d'exercice, lettrage, rapprochements */
@Injectable()
export class AccountingClosingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
  ) {}

  private get m() {
    return this.dataSource.manager;
  }

  // ═════════════════════ Immobilisations ═════════════════════
  async listAssets(q: { ledgerId?: string; status?: string; search?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const qb = this.m.createQueryBuilder(AccFixedAssetEntity, 'a').where('a.ledgerId = :l', { l: ledger.id });
    if (q.status) qb.andWhere('a.status = :s', { s: q.status });
    if (q.search) qb.andWhere('(a.label LIKE :x OR a.code LIKE :x)', { x: `%${q.search}%` });
    const rows = await qb.orderBy('a.acquisitionDate', 'DESC').getMany();
    return {
      data: rows.map((a) => ({
        ...a,
        netBookValue: round2(Number(a.cost) - Number(a.depreciatedAmount)),
        monthly: round2((Number(a.cost) - Number(a.residualValue)) / a.durationMonths),
      })),
      totals: {
        cost: round2(rows.reduce((s, a) => s + Number(a.cost), 0)),
        depreciated: round2(rows.reduce((s, a) => s + Number(a.depreciatedAmount), 0)),
      },
    };
  }

  /**
   * Nouvelle immobilisation. Si paymentAccountNumber est indiqué, l'écriture d'acquisition est passée :
   * Débit 2xx ; Crédit trésorerie (ou fournisseur d'immobilisation 481 avec un tiers).
   */
  async createAsset(
    dto: {
      ledgerId?: string;
      label: string;
      accountNumber: string;
      acquisitionDate: string;
      startDate?: string;
      cost: number;
      residualValue?: number;
      durationMonths: number;
      branchId?: string;
      activity?: string;
      paymentAccountNumber?: string;
      thirdPartyId?: string;
      currency?: string;
      amountInCurrency?: number;
      reference?: string;
    },
    user: U,
  ) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    const acc = await this.core.findAccount(ledger.id, dto.accountNumber);
    if (!acc || acc.accountClass !== 2 || dto.accountNumber.startsWith('28')) throw new BadRequestException("Le compte doit être un compte d'immobilisation (classe 2, hors 28).");
    const depAcc = depreciationAccountFor(dto.accountNumber);
    if (!(await this.core.findAccount(ledger.id, depAcc))) throw new BadRequestException(`Compte d'amortissement ${depAcc} absent du plan.`);
    if (Number(dto.residualValue || 0) >= Number(dto.cost)) throw new BadRequestException('La valeur résiduelle doit être inférieure au coût.');
    return this.dataSource.transaction(async (m) => {
      const [{ n }] = await m.query('SELECT COUNT(*) n FROM acc_fixed_assets WHERE ledgerId = ?', [ledger.id]);
      const code = `IMM-${String(Number(n) + 1).padStart(5, '0')}`;
      let countryId: string | null = null;
      if (dto.branchId) countryId = (await m.query('SELECT countryId FROM branches WHERE id = ?', [dto.branchId]))[0]?.countryId ?? null;
      let acquisitionEntryId: string | null = null;
      let cost = round2(dto.cost);
      if (dto.paymentAccountNumber) {
        const currency = (dto.currency || ledger.baseCurrency).toUpperCase();
        const amount = dto.amountInCurrency ?? dto.cost;
        const lines: PostLineInput[] = [
          { accountNumber: dto.accountNumber, debit: amount, currency, label: dto.label, branchId: dto.branchId, activity: dto.activity },
          { accountNumber: dto.paymentAccountNumber, credit: amount, currency, thirdPartyId: dto.thirdPartyId, label: dto.label, branchId: dto.branchId, activity: dto.activity },
        ];
        const r = await this.core.postEntry(
          { ledgerId: ledger.id, journalCode: dto.paymentAccountNumber.startsWith('5') ? (dto.paymentAccountNumber.startsWith('57') ? 'CA' : 'BQ') : 'AC', entryDate: dto.acquisitionDate, label: `Acquisition ${dto.label}`, reference: dto.reference, lines },
          user,
          { validate: true, manager: m },
        );
        acquisitionEntryId = r.entry.id;
        cost = round2(r.lines[0].debit);
      }
      await m.insert(AccFixedAssetEntity, {
        ledgerId: ledger.id,
        code,
        label: dto.label,
        accountNumber: dto.accountNumber,
        depreciationAccount: depAcc,
        expenseAccount: '681',
        acquisitionDate: dto.acquisitionDate,
        startDate: dto.startDate || dto.acquisitionDate,
        cost,
        residualValue: round2(dto.residualValue || 0),
        durationMonths: dto.durationMonths,
        depreciatedAmount: 0,
        status: 'ACTIVE',
        branchId: dto.branchId ?? null,
        countryId,
        activity: dto.activity ?? null,
        thirdPartyId: dto.thirdPartyId ?? null,
        acquisitionEntryId,
        createdById: user.id ?? null,
      });
      const a = await m.findOneOrFail(AccFixedAssetEntity, { where: { ledgerId: ledger.id, code } });
      await this.core.audit(ledger.id, 'CREATE', 'FIXED_ASSET', a.id, user, dto, m);
      return { message: `Immobilisation ${code} enregistrée${acquisitionEntryId ? " avec son écriture d'acquisition" : ''}.`, data: a };
    });
  }

  /**
   * Dotations aux amortissements jusqu'au mois indiqué (rattrape les mois manquants).
   * Une écriture par mois : Débit 681 ; Crédit 28xx de chaque immobilisation.
   */
  async runDepreciation(dto: { ledgerId?: string; year: number; month: number }, user: U | null) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    const target = `${dto.year}-${String(dto.month).padStart(2, '0')}`;
    const assets = await this.m.find(AccFixedAssetEntity, { where: { ledgerId: ledger.id, status: 'ACTIVE' } });
    const byMonth = new Map<string, Array<{ asset: AccFixedAssetEntity; amountC: number }>>();
    const progress = new Map<string, { amountC: number; last: string }>();
    for (const a of assets) {
      let month = a.lastDepreciationPeriod ? nextMonth(a.lastDepreciationPeriod) : a.startDate.slice(0, 7);
      const baseC = cents(a.cost) - cents(a.residualValue);
      let doneC = cents(a.depreciatedAmount);
      const monthlyC = Math.round(baseC / a.durationMonths);
      while (month <= target && doneC < baseC) {
        const amountC = Math.min(monthlyC, baseC - doneC);
        doneC += amountC;
        if (!byMonth.has(month)) byMonth.set(month, []);
        byMonth.get(month)!.push({ asset: a, amountC });
        progress.set(a.id, { amountC: doneC, last: month });
        month = nextMonth(month);
      }
    }
    const months = [...byMonth.keys()].sort();
    const entries: string[] = [];
    for (const month of months) {
      const items = byMonth.get(month)!;
      const [y, mo] = month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const date = `${month}-${String(lastDay).padStart(2, '0')}`;
      await this.dataSource.transaction(async (m) => {
        const [{ n }] = await m.query(`SELECT COUNT(*) n FROM acc_entries WHERE ledgerId = ? AND sourceType = 'DEPRECIATION' AND sourceId = ?`, [ledger.id, month]);
        const lines: PostLineInput[] = [];
        for (const it of items) {
          lines.push({ accountNumber: it.asset.expenseAccount, debit: it.amountC / 100, label: `Dotation ${it.asset.code}`, branchId: it.asset.branchId, countryId: it.asset.countryId, activity: it.asset.activity });
          lines.push({ accountNumber: it.asset.depreciationAccount, credit: it.amountC / 100, label: `Amortissement ${it.asset.code} ${it.asset.label}`.slice(0, 255), branchId: it.asset.branchId, countryId: it.asset.countryId, activity: it.asset.activity });
        }
        const r = await this.core.postEntry(
          { ledgerId: ledger.id, journalCode: 'OD', entryDate: date, label: `Dotations aux amortissements ${month.slice(5)}/${month.slice(0, 4)}`, origin: AccEntryOrigin.AUTO, sourceType: 'DEPRECIATION', sourceId: month, sourceKey: `DEPRECIATION:${ledger.id}:${month}:${Number(n) + 1}`, lines },
          user,
          { validate: true, manager: m },
        );
        entries.push(r.entry.number || r.entry.id);
        for (const it of items) {
          const done = await m.findOneOrFail(AccFixedAssetEntity, { where: { id: it.asset.id } });
          const newDone = round2(Number(done.depreciatedAmount) + it.amountC / 100);
          await m.update(AccFixedAssetEntity, it.asset.id, {
            depreciatedAmount: newDone,
            lastDepreciationPeriod: month,
            status: cents(newDone) >= cents(done.cost) - cents(done.residualValue) ? 'FULLY_DEPRECIATED' : 'ACTIVE',
          });
        }
      });
    }
    if (entries.length) await this.core.audit(ledger.id, 'DEPRECIATION', 'FIXED_ASSET', null, user, { target, entries });
    return { message: entries.length ? `${entries.length} écriture(s) de dotation passée(s) jusqu'à ${target.slice(5)}/${target.slice(0, 4)}.` : 'Rien à amortir pour cette période.', data: { entries } };
  }

  /**
   * Sortie d'une immobilisation (cession ou mise au rebut).
   * Débit 28xx (amortissements) + Débit 81x (valeur nette) ; Crédit 2xx (coût).
   * Prix de cession : Débit trésorerie ou 485 ; Crédit 82x.
   */
  async disposeAsset(id: string, dto: { date: string; saleAmount?: number; paymentAccountNumber?: string; thirdPartyId?: string; reason?: string }, user: U) {
    const a = await this.m.findOne(AccFixedAssetEntity, { where: { id } });
    if (!a) throw new NotFoundException('Immobilisation introuvable.');
    if (a.status === 'DISPOSED') throw new BadRequestException('Immobilisation déjà sortie.');
    const [y, mo] = [Number(dto.date.slice(0, 4)), Number(dto.date.slice(5, 7))];
    // Amortissement jusqu'au mois de sortie inclus
    await this.runDepreciation({ ledgerId: a.ledgerId, year: y, month: mo }, user);
    const fresh = await this.m.findOneOrFail(AccFixedAssetEntity, { where: { id } });
    const intangible = fresh.accountNumber.startsWith('21');
    const vnc = round2(Number(fresh.cost) - Number(fresh.depreciatedAmount));
    const dims = { branchId: fresh.branchId, countryId: fresh.countryId, activity: fresh.activity };
    const lines: PostLineInput[] = [];
    if (Number(fresh.depreciatedAmount) > 0) lines.push({ accountNumber: fresh.depreciationAccount, debit: Number(fresh.depreciatedAmount), label: `Amortissements ${fresh.code}`, ...dims });
    if (vnc > 0) lines.push({ accountNumber: intangible ? '811' : '812', debit: vnc, label: `Valeur nette ${fresh.code}`, ...dims });
    lines.push({ accountNumber: fresh.accountNumber, credit: Number(fresh.cost), label: `Sortie ${fresh.code} ${fresh.label}`.slice(0, 255), ...dims });
    const sale = round2(dto.saleAmount || 0);
    if (sale > 0) {
      const pay = dto.paymentAccountNumber || '485';
      lines.push({ accountNumber: pay, debit: sale, thirdPartyId: dto.thirdPartyId, label: `Prix de cession ${fresh.code}`, ...dims });
      lines.push({ accountNumber: intangible ? '821' : '822', credit: sale, label: `Cession ${fresh.code}`, ...dims });
    }
    return this.dataSource.transaction(async (m) => {
      const r = await this.core.postEntry(
        { ledgerId: fresh.ledgerId, journalCode: 'OD', entryDate: dto.date, label: `Sortie d'immobilisation ${fresh.code}${dto.reason ? ' : ' + dto.reason : ''}`.slice(0, 255), origin: AccEntryOrigin.MANUAL, sourceType: 'ASSET_DISPOSAL', sourceId: fresh.id, sourceKey: `ASSET_DISPOSAL:${fresh.id}`, lines },
        user,
        { validate: true, manager: m },
      );
      await m.update(AccFixedAssetEntity, id, { status: 'DISPOSED', disposedAt: dto.date, disposalAmount: sale, disposalEntryId: r.entry.id });
      await this.core.audit(fresh.ledgerId, 'DISPOSE', 'FIXED_ASSET', id, user, dto, m);
      return { message: `Immobilisation ${fresh.code} sortie (écriture ${r.entry.number}). Valeur nette : ${vnc}, prix de cession : ${sale}.`, data: { entryId: r.entry.id } };
    });
  }

  // ═════════════════════ Clôture d'exercice ═════════════════════
  /**
   * Clôture : toutes les périodes doivent être clôturées.
   * 1) Écriture de détermination du résultat (soldes des classes 6, 7 et 8 → 131 bénéfice / 139 perte).
   * 2) À-nouveaux au 1er janvier suivant (journal AN) : soldes des comptes de bilan, par tiers.
   */
  async closeFiscalYear(id: string, user: U) {
    if (user.role !== UserRole.SUPER_ADMIN) throw new ForbiddenException('Seul un super administrateur peut clôturer un exercice.');
    const fy = await this.m.findOne(AccFiscalYearEntity, { where: { id } });
    if (!fy) throw new NotFoundException('Exercice introuvable.');
    if (fy.status === AccPeriodStatus.CLOSED) throw new BadRequestException('Exercice déjà clôturé.');
    const open = await this.m.count(AccPeriodEntity, { where: { fiscalYearId: id, status: AccPeriodStatus.OPEN } });
    if (open) throw new BadRequestException(`${open} période(s) encore ouverte(s) : clôturez les 12 mois avant l'exercice.`);
    const prevOpen = await this.m
      .createQueryBuilder(AccFiscalYearEntity, 'f')
      .where('f.ledgerId = :l AND f.code < :c AND f.status = :s', { l: fy.ledgerId, c: fy.code, s: AccPeriodStatus.OPEN })
      .getCount();
    if (prevOpen) throw new BadRequestException("Clôturez d'abord les exercices précédents.");
    const ledger = await this.core.getLedger(fy.ledgerId);
    const year = Number(fy.code);
    return this.dataSource.transaction(async (m) => {
      // 1) Résultat
      const pl: Array<{ accountNumber: string; countryId: string | null; branchId: string | null; activity: string | null; s: string }> = await m.query(
        `SELECT l.accountNumber, l.countryId, l.branchId, l.activity, SUM(l.debit - l.credit) s
           FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
          WHERE l.ledgerId = ? AND e.entryDate BETWEEN ? AND ? AND e.status IN ('VALIDATED','REVERSED')
            AND LEFT(l.accountNumber, 1) IN ('6','7','8')
          GROUP BY l.accountNumber, l.countryId, l.branchId, l.activity HAVING ABS(SUM(l.debit - l.credit)) >= 0.005`,
        [ledger.id, fy.startDate, fy.endDate],
      );
      const lines: PostLineInput[] = pl.map((r) => {
        const s = round2(Number(r.s));
        return { accountNumber: r.accountNumber, debit: s < 0 ? -s : 0, credit: s > 0 ? s : 0, label: 'Solde de fin d’exercice', countryId: r.countryId, branchId: r.branchId, activity: r.activity };
      });
      const resultC = pl.reduce((acc, r) => acc - cents(Number(r.s)), 0); // produits - charges
      if (resultC !== 0) lines.push({ accountNumber: resultC > 0 ? '131' : '139', debit: resultC < 0 ? -resultC / 100 : 0, credit: resultC > 0 ? resultC / 100 : 0, label: resultC > 0 ? 'Bénéfice de l’exercice' : 'Perte de l’exercice' });
      let resultEntry: string | null = null;
      if (lines.length >= 2) {
        const r = await this.core.postEntry(
          { ledgerId: ledger.id, journalCode: 'OD', entryDate: fy.endDate, label: `Détermination du résultat ${fy.code}`, origin: AccEntryOrigin.OPENING, sourceType: 'YEAR_RESULT', sourceId: fy.id, sourceKey: `YEAR_RESULT:${fy.id}`, lines },
          user,
          { validate: true, skipPeriodCheck: true, manager: m },
        );
        resultEntry = r.entry.number ?? null;
      }
      // 2) À-nouveaux
      const next = await this.core.ensureFiscalYear(ledger.id, year + 1, m);
      const bs: Array<{ accountNumber: string; thirdPartyId: string | null; s: string }> = await m.query(
        `SELECT l.accountNumber, l.thirdPartyId, SUM(l.debit - l.credit) s
           FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
          WHERE l.ledgerId = ? AND e.entryDate <= ? AND e.entryDate >= ? AND e.status IN ('VALIDATED','REVERSED')
            AND LEFT(l.accountNumber, 1) IN ('1','2','3','4','5')
          GROUP BY l.accountNumber, l.thirdPartyId HAVING ABS(SUM(l.debit - l.credit)) >= 0.005`,
        [ledger.id, fy.endDate, await this.core.cumulativeStart(ledger.id, fy.endDate, m)],
      );
      let openingEntry: string | null = null;
      if (bs.length >= 2) {
        const r = await this.core.postEntry(
          {
            ledgerId: ledger.id,
            journalCode: 'AN',
            entryDate: next.startDate,
            label: `À-nouveaux ${year + 1}`,
            origin: AccEntryOrigin.OPENING,
            sourceType: 'OPENING',
            sourceId: next.id,
            sourceKey: `OPENING:${next.id}`,
            lines: bs.map((b) => {
              const s = round2(Number(b.s));
              return { accountNumber: b.accountNumber, thirdPartyId: b.thirdPartyId, debit: s > 0 ? s : 0, credit: s < 0 ? -s : 0, label: 'Report' };
            }),
          },
          user,
          { validate: true, skipPeriodCheck: true, manager: m },
        );
        openingEntry = r.entry.number ?? null;
      }
      await m.update(AccFiscalYearEntity, fy.id, { status: AccPeriodStatus.CLOSED, closedAt: new Date(), closedById: user.id ?? null });
      await this.core.audit(ledger.id, 'CLOSE', 'FISCAL_YEAR', fy.id, user, { result: resultC / 100, resultEntry, openingEntry }, m);
      return {
        message: `Exercice ${fy.code} clôturé. ${resultC >= 0 ? 'Bénéfice' : 'Perte'} : ${Math.abs(resultC / 100)} ${ledger.baseCurrency}. À-nouveaux passés au ${next.startDate}.`,
        data: { result: resultC / 100, resultEntry, openingEntry, nextFiscalYear: next.code },
      };
    });
  }

  // ═════════════════════ Lettrage ═════════════════════
  /** Lignes non lettrées d'un tiers (ou d'un compte) */
  async unletteredLines(q: { ledgerId?: string; thirdPartyId?: string; accountNumber?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    if (!q.thirdPartyId && !q.accountNumber) throw new BadRequestException('Indiquez un tiers ou un compte.');
    const params: any[] = [ledger.id];
    let where = `l.ledgerId = ? AND l.letteringCode IS NULL AND e.status IN ('VALIDATED','REVERSED') AND (e.sourceType IS NULL OR e.sourceType <> 'OPENING')`;
    if (q.thirdPartyId) ((where += ' AND l.thirdPartyId = ?'), params.push(q.thirdPartyId));
    if (q.accountNumber) ((where += ' AND l.accountNumber = ?'), params.push(q.accountNumber));
    const rows = await this.m.query(
      `SELECT l.id, l.accountNumber, l.thirdPartyId, l.label, l.debit, l.credit, l.currency, l.currencyDebit, l.currencyCredit, e.number, DATE_FORMAT(e.entryDate, '%Y-%m-%d') entryDate, e.label entryLabel
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId WHERE ${where} ORDER BY e.entryDate, e.number`,
      params,
    );
    const data = rows.map((r: any) => ({ ...r, debit: Number(r.debit), credit: Number(r.credit), currencyDebit: Number(r.currencyDebit), currencyCredit: Number(r.currencyCredit) }));
    return { data, balance: round2(data.reduce((s: number, r: any) => s + r.debit - r.credit, 0)) };
  }

  /** Lettrer des lignes : même compte, même tiers, total débit = total crédit */
  async letter(dto: { lineIds: string[] }, user: U) {
    if (!dto.lineIds?.length || dto.lineIds.length < 2) throw new BadRequestException('Choisissez au moins deux lignes.');
    return this.dataSource.transaction(async (m) => {
      const lines = await m.find(AccEntryLineEntity, { where: { id: In(dto.lineIds) } });
      if (lines.length !== dto.lineIds.length) throw new NotFoundException('Ligne introuvable.');
      return this.letterLines(lines, user, m);
    });
  }

  /**
   * 💱 Écart de change au règlement : une somme en devise réglée dans la même devise, mais à un autre taux.
   * Écriture OD : la ligne du compte (même tiers) remet le solde à zéro en devise de tenue ; la contrepartie va en 676 (perte) ou 776 (gain).
   */
  private async fxSettlementLine(lines: AccEntryLineEntity[], diffCents: number, user: U | null, m: EntityManager): Promise<AccEntryLineEntity> {
    const ref = lines[0];
    const ledger = await this.core.getLedger(ref.ledgerId, m);
    const amount = Math.abs(diffCents) / 100;
    // diff > 0 : plus de débit que de crédit en devise de tenue → on crédite le compte, perte de change (676)
    const loss = diffCents > 0;
    const dims = { branchId: ref.branchId ?? null, countryId: ref.countryId ?? null, activity: ref.activity ?? null };
    const { entry, lines: posted } = await this.core.postEntry(
      {
        ledgerId: ref.ledgerId,
        journalCode: 'OD',
        entryDate: accToday(),
        label: `${loss ? 'Perte' : 'Gain'} de change au règlement (${ref.currency})`,
        origin: AccEntryOrigin.AUTO,
        sourceType: 'FX_SETTLEMENT',
        lines: [
          { accountNumber: ref.accountNumber, thirdPartyId: ref.thirdPartyId ?? null, currency: ledger.baseCurrency, exchangeRate: 1, label: 'Écart de change', ...(loss ? { credit: amount } : { debit: amount }), ...dims },
          { accountNumber: loss ? '676' : '776', currency: ledger.baseCurrency, exchangeRate: 1, label: loss ? 'Perte de change' : 'Gain de change', ...(loss ? { debit: amount } : { credit: amount }), ...dims },
        ],
      },
      user,
      { validate: true, manager: m },
    );
    const line = posted.find((l) => l.accountNumber === ref.accountNumber);
    if (!line || entry.status !== AccEntryStatus.VALIDATED) throw new BadRequestException("L'écart de change n'a pas pu être comptabilisé.");
    return line;
  }

  private async letterLines(lines: AccEntryLineEntity[], user: U | null, m: EntityManager) {
    if (lines.some((l) => l.letteringCode)) throw new BadRequestException('Une ligne est déjà lettrée.');
    if (new Set(lines.map((l) => l.accountNumber)).size > 1 || new Set(lines.map((l) => l.thirdPartyId ?? '')).size > 1) throw new BadRequestException('Les lignes doivent être sur le même compte et le même tiers.');
    const entries = await m.find(AccEntryEntity, { where: { id: In([...new Set(lines.map((l) => l.entryId))]) } });
    if (entries.some((e) => ![AccEntryStatus.VALIDATED, AccEntryStatus.REVERSED].includes(e.status))) throw new BadRequestException('Seules les lignes validées se lettrent.');
    if (entries.some((e) => e.sourceType === 'OPENING')) throw new BadRequestException("Les à-nouveaux ne se lettrent pas : lettrez les lignes d'origine.");
    const ledgerId = lines[0].ledgerId;
    // 💱 Une seule devise : l'égalité se juge dans cette devise ; l'écart en devise de tenue (taux qui a bougé) passe en 676 / 776
    const currencies = new Set(lines.map((l) => String(l.currency)));
    const diff = lines.reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0);
    if (currencies.size === 1) {
      const [cur] = [...currencies];
      const curDiff = lines.reduce((s, l) => s + cents(l.currencyDebit) - cents(l.currencyCredit), 0);
      if (curDiff !== 0) throw new BadRequestException(`Les lignes ne s'équilibrent pas (écart ${Math.abs(curDiff / 100).toFixed(2)} ${cur}).`);
      if (diff !== 0) lines = [...lines, await this.fxSettlementLine(lines, diff, user, m)];
    } else if (diff !== 0) {
      throw new BadRequestException(`Les lignes ne s'équilibrent pas (écart ${Math.abs(diff / 100).toFixed(2)} en devise de tenue).`);
    }
    await m.query('SELECT id FROM acc_ledgers WHERE id = ? FOR UPDATE', [ledgerId]);
    const [last] = await m.query(`SELECT letteringCode c FROM acc_entry_lines WHERE ledgerId = ? AND letteringCode IS NOT NULL ORDER BY LENGTH(letteringCode) DESC, letteringCode DESC LIMIT 1`, [ledgerId]);
    const code = nextLetterCode(last?.c ?? null);
    await m.update(AccEntryLineEntity, { id: In(lines.map((l) => l.id)) }, { letteringCode: code, letteredAt: new Date() });
    await this.core.audit(ledgerId, 'LETTER', 'ENTRY_LINES', null, user, { code, lines: lines.length }, m);
    return { message: `Lignes lettrées (code ${code}).`, data: { code } };
  }

  /** Lettrage automatique d'un tiers : toutes ses lignes non lettrées dont le total est nul */
  async autoLetter(dto: { ledgerId?: string; thirdPartyId: string }, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    return this.dataSource.transaction(async (m) => {
      const lines = await m
        .createQueryBuilder(AccEntryLineEntity, 'l')
        .innerJoin(AccEntryEntity, 'e', 'e.id = l.entryId')
        .where('l.ledgerId = :ld AND l.thirdPartyId = :t AND l.letteringCode IS NULL', { ld: ledger.id, t: dto.thirdPartyId })
        .andWhere("e.status IN ('VALIDATED','REVERSED')")
        .andWhere("(e.sourceType IS NULL OR e.sourceType <> 'OPENING')")
        .getMany();
      const byAccount = new Map<string, AccEntryLineEntity[]>();
      lines.forEach((l) => byAccount.set(l.accountNumber, [...(byAccount.get(l.accountNumber) ?? []), l]));
      const codes: string[] = [];
      for (const ls of byAccount.values()) {
        if (ls.length < 2) continue;
        const single = new Set(ls.map((l) => l.currency)).size === 1;
        const balanced = single
          ? ls.reduce((s, l) => s + cents(l.currencyDebit) - cents(l.currencyCredit), 0) === 0
          : ls.reduce((s, l) => s + cents(l.debit) - cents(l.credit), 0) === 0;
        if (balanced) codes.push((await this.letterLines(ls, user, m)).data.code);
      }
      return { message: codes.length ? `Lettrage fait (${codes.join(', ')}).` : 'Rien à lettrer : le solde non lettré du tiers n’est pas nul.', data: { codes } };
    });
  }

  async unletter(dto: { ledgerId?: string; code: string }, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    const r = await this.m.update(AccEntryLineEntity, { ledgerId: ledger.id, letteringCode: dto.code }, { letteringCode: null, letteredAt: null });
    if (!r.affected) throw new NotFoundException('Code de lettrage introuvable.');
    await this.core.audit(ledger.id, 'UNLETTER', 'ENTRY_LINES', null, user, dto);
    return { message: `Lettrage ${dto.code} retiré (${r.affected} ligne(s)).` };
  }

  // ═════════════════════ Rapprochements ═════════════════════
  /** Prépare un rapprochement : solde comptable au jour du relevé et lignes non rapprochées */
  /** 💱 Devise d'un compte de trésorerie : celle du compte, sinon la seule devise de ses lignes, sinon la devise de tenue */
  private async accountCurrency(ledgerId: string, accountNumber: string, m: EntityManager): Promise<{ currency: string; original: boolean }> {
    const ledger = await this.core.getLedger(ledgerId, m);
    const acc = await this.core.findAccount(ledgerId, accountNumber, m);
    let cur = (acc as any)?.currency ? String((acc as any).currency).toUpperCase() : null;
    if (!cur) {
      const rows: any[] = await m.query('SELECT DISTINCT currency FROM acc_entry_lines WHERE ledgerId = ? AND accountNumber = ? LIMIT 2', [ledgerId, accountNumber]);
      if (rows.length === 1) cur = String(rows[0].currency).toUpperCase();
    }
    return cur ? { currency: cur, original: true } : { currency: ledger.baseCurrency, original: false };
  }

  async reconciliationDraft(q: { ledgerId?: string; accountNumber: string; statementDate: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const acc = await this.core.findAccount(ledger.id, q.accountNumber);
    if (!acc || acc.accountClass !== 5) throw new BadRequestException('Choisissez un compte de trésorerie (classe 5).');
    const ac = await this.accountCurrency(ledger.id, q.accountNumber, this.m);
    const amt = ac.original ? 'l.currencyDebit - l.currencyCredit' : 'l.debit - l.credit';
    const [{ s }] = await this.m.query(
      `SELECT COALESCE(SUM(${amt}), 0) s FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND l.accountNumber = ? AND e.entryDate <= ? AND e.entryDate >= ? AND e.status IN ('VALIDATED','REVERSED')`,
      [ledger.id, q.accountNumber, q.statementDate, await this.core.cumulativeStart(ledger.id, q.statementDate)],
    );
    const open = await this.m.query(
      `SELECT l.id, l.label, l.debit, l.credit, l.currency, l.currencyDebit, l.currencyCredit, e.number, DATE_FORMAT(e.entryDate, '%Y-%m-%d') entryDate, e.label entryLabel, e.reference
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND l.accountNumber = ? AND e.entryDate <= ? AND e.status IN ('VALIDATED','REVERSED') AND l.reconciliationId IS NULL
          AND (e.sourceType IS NULL OR e.sourceType <> 'OPENING')
        ORDER BY e.entryDate, e.number`,
      [ledger.id, q.accountNumber, q.statementDate],
    );
    const history = await this.m.find(AccBankReconciliationEntity, { where: { ledgerId: ledger.id, accountNumber: q.accountNumber }, order: { statementDate: 'DESC' }, take: 12 });
    return {
      data: {
        accountNumber: acc.number,
        accountLabel: acc.label,
        // 💱 Montants dans la devise du compte (celle du relevé)
        currency: ac.currency,
        bookBalance: round2(Number(s)),
        unreconciled: open.map((r: any) => ({
          ...r,
          debit: Number(ac.original ? r.currencyDebit : r.debit),
          credit: Number(ac.original ? r.currencyCredit : r.credit),
          debitBase: Number(r.debit),
          creditBase: Number(r.credit),
        })),
        history,
      },
    };
  }

  /**
   * Enregistre un rapprochement : lignes pointées sur le relevé.
   * Écart = solde du relevé − (solde des lignes pointées, cumul des rapprochements précédents inclus).
   */
  async reconcile(dto: { ledgerId?: string; accountNumber: string; statementDate: string; statementBalance: number; lineIds: string[]; note?: string; close?: boolean }, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    return this.dataSource.transaction(async (m) => {
      const draft = await m.findOne(AccBankReconciliationEntity, { where: { ledgerId: ledger.id, accountNumber: dto.accountNumber, status: 'DRAFT' } });
      let rec = draft;
      if (!rec) {
        await m.insert(AccBankReconciliationEntity, { ledgerId: ledger.id, accountNumber: dto.accountNumber, statementDate: dto.statementDate, statementBalance: dto.statementBalance, status: 'DRAFT', note: dto.note ?? null, createdById: user.id ?? null });
        rec = await m.findOneOrFail(AccBankReconciliationEntity, { where: { ledgerId: ledger.id, accountNumber: dto.accountNumber, status: 'DRAFT' } });
      }
      if (dto.lineIds?.length) {
        const lines = await m.find(AccEntryLineEntity, { where: { id: In(dto.lineIds), ledgerId: ledger.id, accountNumber: dto.accountNumber } });
        if (lines.length !== dto.lineIds.length) throw new BadRequestException('Une ligne ne correspond pas à ce compte.');
        if (lines.some((l) => l.reconciliationId && l.reconciliationId !== rec!.id)) throw new BadRequestException('Une ligne est déjà rapprochée.');
        const opening = await m.count(AccEntryEntity, { where: { id: In([...new Set(lines.map((l) => l.entryId))]), sourceType: 'OPENING' } });
        if (opening) throw new BadRequestException('Les à-nouveaux ne se rapprochent pas.');
        await m.update(AccEntryLineEntity, { id: In(dto.lineIds) }, { reconciliationId: rec.id });
      }
      // 💱 Le relevé est dans la devise du compte : on compare dans cette devise
      const ac = await this.accountCurrency(ledger.id, dto.accountNumber, m);
      const amt = ac.original ? 'l.currencyDebit - l.currencyCredit' : 'l.debit - l.credit';
      const [{ s }] = await m.query(
        `SELECT COALESCE(SUM(${amt}), 0) s FROM acc_entry_lines l WHERE l.ledgerId = ? AND l.accountNumber = ? AND l.reconciliationId IS NOT NULL`,
        [ledger.id, dto.accountNumber],
      );
      const pointed = round2(Number(s));
      const difference = round2(Number(dto.statementBalance) - pointed);
      const close = !!dto.close;
      if (close && difference !== 0) throw new BadRequestException(`Écart de ${difference} entre le relevé et les lignes pointées : impossible de clôturer le rapprochement.`);
      await m.update(AccBankReconciliationEntity, rec.id, {
        statementDate: dto.statementDate,
        statementBalance: dto.statementBalance,
        bookBalance: pointed,
        difference,
        note: dto.note ?? rec.note ?? null,
        ...(close && { status: 'CLOSED', closedAt: new Date() }),
      });
      await this.core.audit(ledger.id, close ? 'CLOSE' : 'UPDATE', 'RECONCILIATION', rec.id, user, { accountNumber: dto.accountNumber, difference, lines: dto.lineIds?.length ?? 0 }, m);
      return {
        message: close ? 'Rapprochement clôturé.' : difference === 0 ? 'Rapprochement équilibré : vous pouvez le clôturer.' : `Écart restant : ${difference} ${ac.currency}.`,
        data: { ...(await m.findOne(AccBankReconciliationEntity, { where: { id: rec.id } })), currency: ac.currency },
      };
    });
  }

  async unreconcileLine(lineId: string, user: U) {
    const l = await this.m.findOne(AccEntryLineEntity, { where: { id: lineId } });
    if (!l?.reconciliationId) throw new NotFoundException('Ligne non rapprochée.');
    const rec = await this.m.findOne(AccBankReconciliationEntity, { where: { id: l.reconciliationId } });
    if (rec?.status === 'CLOSED') throw new BadRequestException('Le rapprochement est clôturé.');
    await this.m.update(AccEntryLineEntity, lineId, { reconciliationId: null });
    await this.core.audit(l.ledgerId, 'UNRECONCILE', 'ENTRY_LINE', lineId, user);
    return { message: 'Ligne retirée du rapprochement.' };
  }
}

function nextMonth(ym: string): string {
  let [y, m] = ym.split('-').map(Number);
  m++;
  if (m > 12) {
    m = 1;
    y++;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

/** A, B … Z, AA, AB … */
function nextLetterCode(last: string | null): string {
  if (!last) return 'A';
  const chars = last.split('');
  let i = chars.length - 1;
  while (i >= 0) {
    if (chars[i] !== 'Z') {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join('');
    }
    chars[i] = 'A';
    i--;
  }
  return 'A' + chars.join('');
}
