import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountingCoreService, accToday, round2 } from './accounting-core.service';
import { BalanceQueryDto, LedgerReportQueryDto, ThirdPartyBalanceQueryDto } from './dto/accounting.dto';

/** Écritures qui comptent dans les états */
const COUNTED = `e.status IN ('VALIDATED','REVERSED')`;

/** 📊 Grand livre, balance, soldes des tiers */
@Injectable()
export class AccountingReportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
  ) {}

  private lineFilters(q: { branchId?: string; countryId?: string; cityId?: string; activity?: string; thirdPartyId?: string; currency?: string }, params: any[]) {
    const c: string[] = [];
    if (q.branchId) (c.push('l.branchId = ?'), params.push(q.branchId));
    if (q.cityId) (c.push('l.cityId = ?'), params.push(q.cityId));
    if (q.countryId) (c.push('l.countryId = ?'), params.push(q.countryId));
    if (q.activity) (c.push('l.activity = ?'), params.push(q.activity));
    if (q.thirdPartyId) (c.push('l.thirdPartyId = ?'), params.push(q.thirdPartyId));
    if (q.currency) (c.push('l.currency = ?'), params.push(q.currency.toUpperCase()));
    return c.length ? ' AND ' + c.join(' AND ') : '';
  }

  /** Grand livre : solde d'ouverture + mouvements avec solde progressif, par compte */
  async generalLedger(q: LedgerReportQueryDto) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const year = accToday().slice(0, 4);
    const from = q.from || `${year}-01-01`;
    const to = q.to || accToday();
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(1000, Math.max(1, Number(q.limit) || 200));
    const accFilter = q.accountNumber ? ' AND l.accountNumber LIKE ?' : '';
    const accParam = q.accountNumber ? [`${q.accountNumber}%`] : [];

    const start = await this.core.cumulativeStart(ledger.id, from);
    const p1: any[] = [ledger.id, ...accParam, from, start];
    const f1 = this.lineFilters(q, p1);
    const opening: Array<{ accountNumber: string; d: string; c: string; cd: string; cc: string }> = await this.dataSource.query(
      `SELECT l.accountNumber, SUM(l.debit) d, SUM(l.credit) c, SUM(l.currencyDebit) cd, SUM(l.currencyCredit) cc
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ?${accFilter} AND e.entryDate < ? AND e.entryDate >= ? AND ${COUNTED}${f1}
        GROUP BY l.accountNumber`,
      p1,
    );

    const p2: any[] = [ledger.id, ...accParam, from, to];
    const f2 = this.lineFilters(q, p2);
    const [{ n }] = await this.dataSource.query(
      `SELECT COUNT(*) n FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ?${accFilter} AND e.entryDate BETWEEN ? AND ? AND ${COUNTED}${f2}`,
      p2,
    );
    const rows = await this.dataSource.query(
      `SELECT l.accountNumber, a.label accountLabel, e.id entryId, e.number, DATE_FORMAT(e.entryDate, '%Y-%m-%d') entryDate, e.journalCode, e.label entryLabel, e.reference,
              l.label, l.debit, l.credit, l.currency, l.currencyDebit, l.currencyCredit, l.exchangeRate, l.letteringCode,
              t.code thirdPartyCode, t.name thirdPartyName, b.name branchName, l.activity
         FROM acc_entry_lines l
         JOIN acc_entries e ON e.id = l.entryId
         LEFT JOIN acc_accounts a ON a.id = l.accountId
         LEFT JOIN acc_third_parties t ON t.id = l.thirdPartyId
         LEFT JOIN branches b ON b.id COLLATE utf8mb4_unicode_ci = l.branchId COLLATE utf8mb4_unicode_ci
        WHERE l.ledgerId = ?${accFilter} AND e.entryDate BETWEEN ? AND ? AND ${COUNTED}${f2}
        ORDER BY l.accountNumber, e.entryDate, e.number, l.lineNo
        LIMIT ? OFFSET ?`,
      [...p2, limit, (page - 1) * limit],
    );

    // Solde progressif : on part du solde d'ouverture + mouvements des pages précédentes
    const running = new Map<string, number>();
    opening.forEach((o) => running.set(o.accountNumber, round2(Number(o.d) - Number(o.c))));
    if (page > 1) {
      const prev = await this.dataSource.query(
        `SELECT x.accountNumber, SUM(x.debit - x.credit) s FROM (
           SELECT l.accountNumber, l.debit, l.credit FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
            WHERE l.ledgerId = ?${accFilter} AND e.entryDate BETWEEN ? AND ? AND ${COUNTED}${f2}
            ORDER BY l.accountNumber, e.entryDate, e.number, l.lineNo LIMIT ?) x GROUP BY x.accountNumber`,
        [...p2, (page - 1) * limit],
      );
      prev.forEach((r: any) => running.set(r.accountNumber, round2((running.get(r.accountNumber) || 0) + Number(r.s))));
    }
    const accounts = new Map<string, any>();
    for (const o of opening) {
      accounts.set(o.accountNumber, { accountNumber: o.accountNumber, openingBalance: round2(Number(o.d) - Number(o.c)), lines: [] as any[] });
    }
    for (const r of rows) {
      if (!accounts.has(r.accountNumber)) accounts.set(r.accountNumber, { accountNumber: r.accountNumber, openingBalance: 0, lines: [] });
      const acc = accounts.get(r.accountNumber);
      acc.accountLabel = r.accountLabel;
      const bal = round2((running.get(r.accountNumber) || 0) + Number(r.debit) - Number(r.credit));
      running.set(r.accountNumber, bal);
      acc.lines.push({
        ...r,
        debit: Number(r.debit),
        credit: Number(r.credit),
        currencyDebit: Number(r.currencyDebit),
        currencyCredit: Number(r.currencyCredit),
        exchangeRate: Number(r.exchangeRate),
        balance: bal,
      });
    }
    // Libellés des comptes sans mouvement sur la page
    const missing = [...accounts.values()].filter((a) => !a.accountLabel).map((a) => a.accountNumber);
    if (missing.length) {
      const labels: Array<{ number: string; label: string }> = await this.dataSource.query(
        `SELECT number, label FROM acc_accounts WHERE ledgerId = ? AND number IN (${missing.map(() => '?').join(',')})`,
        [ledger.id, ...missing],
      );
      labels.forEach((l) => (accounts.get(l.number).accountLabel = l.label));
    }
    const data = [...accounts.values()]
      .sort((a, b) => a.accountNumber.localeCompare(b.accountNumber))
      .map((a) => {
        const d = round2(a.lines.reduce((s: number, l: any) => s + l.debit, 0));
        const c = round2(a.lines.reduce((s: number, l: any) => s + l.credit, 0));
        return { ...a, totalDebit: d, totalCredit: c, closingBalance: round2(running.get(a.accountNumber) ?? a.openingBalance) };
      });
    return { from, to, baseCurrency: ledger.baseCurrency, data, totalLines: Number(n), page, limit, note: 'Solde positif = débiteur, négatif = créditeur' };
  }

  /** Balance générale (à N chiffres, ou par compte détaillé ; option par devise d'origine) */
  async trialBalance(q: BalanceQueryDto) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const year = accToday().slice(0, 4);
    const from = q.from || `${year}-01-01`;
    const to = q.to || accToday();
    const level = q.level ? Number(q.level) : null;
    const key = level ? `LEFT(l.accountNumber, ${level})` : 'l.accountNumber';
    const cur = q.byCurrency ? ', l.currency' : '';
    const start = await this.core.cumulativeStart(ledger.id, from);
    const params: any[] = [from, from, from, to, from, to, ledger.id, to, start];
    let where = `l.ledgerId = ? AND e.entryDate <= ? AND e.entryDate >= ? AND ${COUNTED}`;
    if (q.accountPrefix) ((where += ' AND l.accountNumber LIKE ?'), params.push(`${q.accountPrefix}%`));
    where += this.lineFilters(q, params);
    const amt = q.byCurrency ? ['l.currencyDebit', 'l.currencyCredit'] : ['l.debit', 'l.credit'];
    const rows: any[] = await this.dataSource.query(
      `SELECT ${key} AS accountKey${cur},
              SUM(CASE WHEN e.entryDate < ? OR e.sourceType = 'OPENING' THEN ${amt[0]} ELSE 0 END) od,
              SUM(CASE WHEN e.entryDate < ? OR e.sourceType = 'OPENING' THEN ${amt[1]} ELSE 0 END) oc,
              SUM(CASE WHEN e.entryDate BETWEEN ? AND ? AND (e.sourceType IS NULL OR e.sourceType <> 'OPENING') THEN ${amt[0]} ELSE 0 END) md,
              SUM(CASE WHEN e.entryDate BETWEEN ? AND ? AND (e.sourceType IS NULL OR e.sourceType <> 'OPENING') THEN ${amt[1]} ELSE 0 END) mc
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE ${where}
        GROUP BY accountKey${cur}
        ORDER BY accountKey${cur}`,
      params,
    );
    const keys = [...new Set(rows.map((r) => r.accountKey))];
    const labels = new Map<string, string>();
    if (keys.length) {
      const ls: Array<{ number: string; label: string }> = await this.dataSource.query(
        `SELECT number, label FROM acc_accounts WHERE ledgerId = ? AND number IN (${keys.map(() => '?').join(',')})`,
        [ledger.id, ...keys],
      );
      ls.forEach((l) => labels.set(l.number, l.label));
    }
    const classLabels: Record<string, string> = {
      '1': 'Comptes de ressources durables',
      '2': "Comptes d'actif immobilisé",
      '3': 'Comptes de stocks',
      '4': 'Comptes de tiers',
      '5': 'Comptes de trésorerie',
      '6': 'Comptes de charges des activités ordinaires',
      '7': 'Comptes de produits des activités ordinaires',
      '8': 'Comptes des autres charges et des autres produits',
      '9': 'Comptes des engagements hors bilan et comptabilité analytique',
    };
    const data = rows.map((r) => {
      const ob = round2(Number(r.od) - Number(r.oc));
      const md = round2(Number(r.md));
      const mc = round2(Number(r.mc));
      const cb = round2(ob + md - mc);
      return {
        accountNumber: r.accountKey,
        accountLabel: labels.get(r.accountKey) ?? classLabels[r.accountKey] ?? null,
        ...(q.byCurrency && { currency: r.currency }),
        openingDebit: ob > 0 ? ob : 0,
        openingCredit: ob < 0 ? -ob : 0,
        movementDebit: md,
        movementCredit: mc,
        closingDebit: cb > 0 ? cb : 0,
        closingCredit: cb < 0 ? -cb : 0,
      };
    });
    const sum = (k: string) => round2(data.reduce((s: number, r: any) => s + r[k], 0));
    const totals = q.byCurrency
      ? null
      : {
          openingDebit: sum('openingDebit'),
          openingCredit: sum('openingCredit'),
          movementDebit: sum('movementDebit'),
          movementCredit: sum('movementCredit'),
          closingDebit: sum('closingDebit'),
          closingCredit: sum('closingCredit'),
        };
    const filtered = !!(q.accountPrefix || q.branchId || q.countryId || q.activity || (q as any).cityId);
    // 💱 Par devise : un total par devise, sans mélanger (chaque devise dans ses propres montants)
    const currencies = q.byCurrency
      ? [...new Set(data.map((r: any) => String(r.currency)))].sort().map((c) => {
          const rows = data.filter((r: any) => String(r.currency) === c);
          const s2 = (k: string) => round2(rows.reduce((t: number, r: any) => t + r[k], 0));
          const tt = {
            openingDebit: s2('openingDebit'),
            openingCredit: s2('openingCredit'),
            movementDebit: s2('movementDebit'),
            movementCredit: s2('movementCredit'),
            closingDebit: s2('closingDebit'),
            closingCredit: s2('closingCredit'),
          };
          return { currency: c, accounts: rows.length, totals: tt, balanced: filtered ? null : tt.movementDebit === tt.movementCredit };
        })
      : undefined;
    return {
      from,
      to,
      baseCurrency: q.byCurrency ? null : ledger.baseCurrency,
      level,
      data,
      totals,
      ...(currencies && { currencies }),
      balanced: totals && !filtered ? totals.movementDebit === totals.movementCredit && totals.closingDebit === totals.closingCredit : null,
    };
  }

  /** Soldes des tiers (ce qu'on leur doit / ce qu'ils nous doivent) */
  async thirdPartyBalance(q: ThirdPartyBalanceQueryDto) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const to = q.to || accToday();
    const params: any[] = [to, await this.core.cumulativeStart(ledger.id, to), ledger.id];
    let where = 't.ledgerId = ?';
    if (q.type) ((where += ' AND t.type = ?'), params.push(q.type));
    if (q.search) ((where += ' AND (t.name LIKE ? OR t.code LIKE ?)'), params.push(`%${q.search}%`, `%${q.search}%`));
    const rows: any[] = await this.dataSource.query(
      `SELECT t.id, t.code, t.name, t.type, t.accountNumber, t.phone,
              COALESCE(SUM(x.debit), 0) d, COALESCE(SUM(x.credit), 0) c, DATE_FORMAT(MAX(x.entryDate), '%Y-%m-%d') lastMovement
         FROM acc_third_parties t
         LEFT JOIN (SELECT l.thirdPartyId, l.debit, l.credit, e.entryDate FROM acc_entry_lines l
                      JOIN acc_entries e ON e.id = l.entryId WHERE e.entryDate <= ? AND e.entryDate >= ? AND ${COUNTED}) x ON x.thirdPartyId = t.id
        WHERE ${where}
        GROUP BY t.id, t.code, t.name, t.type, t.accountNumber, t.phone
        ORDER BY t.name`,
      params,
    );
    const data = rows
      .map((r) => {
        const bal = round2(Number(r.d) - Number(r.c));
        return {
          id: r.id,
          code: r.code,
          name: r.name,
          type: r.type,
          accountNumber: r.accountNumber,
          phone: r.phone,
          totalDebit: round2(Number(r.d)),
          totalCredit: round2(Number(r.c)),
          balance: bal,
          /** DUE_TO = on lui doit ; DUE_FROM = il nous doit */
          position: bal < 0 ? 'DUE_TO' : bal > 0 ? 'DUE_FROM' : 'SETTLED',
          lastMovement: r.lastMovement,
        };
      })
      .filter((r) => !q.nonZero || r.balance !== 0);
    return {
      to,
      baseCurrency: ledger.baseCurrency,
      data,
      totals: {
        dueTo: round2(data.filter((r) => r.balance < 0).reduce((s, r) => s - r.balance, 0)),
        dueFrom: round2(data.filter((r) => r.balance > 0).reduce((s, r) => s + r.balance, 0)),
      },
    };
  }
}
