import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountingCoreService, accToday, round2 } from './accounting-core.service';
import { AccountingOutflowsService } from './accounting-outflows.service';
import { OUTFLOW_FUNDING } from './entities/acc-outflow.entity';

const COUNTED = `e.status IN ('VALIDATED','REVERSED')`;
const NO_CLOSING = `(e.sourceType IS NULL OR e.sourceType NOT IN ('YEAR_RESULT','OPENING'))`;
const C = 'COLLATE utf8mb4_unicode_ci';

/** Ce que Favor gagne, par compte */
export const REVENUE_SOURCES: Record<string, string> = {
  '7066': 'Frais de livraison',
  '7067': "Frais d'expédition",
  '7069': 'Frais de ramassage',
  '7061': 'Commissions taxi',
  '7065': 'Contrôles techniques',
  '7062': 'Publicités',
  '7063': 'Abonnements',
  '7060': 'Annonces',
  '7068': 'Frais de transaction',
};

export interface ProDashboardQuery {
  ledgerId?: string;
  from?: string;
  to?: string;
  countryId?: string;
  branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  cityId?: string;
  /** Devise d'origine des lignes (ex. CDF) : montants dans cette devise. Sinon : devise de tenue */
  currency?: string;
}

const pct = (now: number, before: number) => (before ? round2(((now - before) / Math.abs(before)) * 100) : now ? 100 : 0);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;

/**
 * 📊 TABLEAU DE BORD PRO de la comptabilité (back-office Favor Group).
 * Seulement les opérations du système : entrées (frais de livraison, d'expédition, de ramassage, commissions taxi,
 * contrôles techniques, publicités, abonnements) et sorties (versements aux chauffeurs, sorties manuelles validées).
 */
@Injectable()
export class AccountingDashboardService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
    private readonly outflowsService: AccountingOutflowsService,
  ) {}

  async pro(q: ProDashboardQuery) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const today = accToday();
    const to = q.to || today;
    const from = q.from || `${to.slice(0, 7)}-01`;
    if (from > to) throw new BadRequestException('La date de début doit être avant la date de fin.');
    const span = days(from, to);
    const prevTo = addDays(from, -1);
    const prevFrom = addDays(prevTo, -(span - 1));
    const currency = q.currency?.trim().toUpperCase() || null;
    const cur = currency || ledger.baseCurrency;

    // Montant d'une ligne : devise de tenue, ou devise d'origine si une devise est choisie
    const credit = currency ? 'l.currencyCredit' : 'l.credit';
    const debit = currency ? 'l.currencyDebit' : 'l.debit';
    const filters: string[] = [];
    const fp: any[] = [];
    if (q.countryId) (filters.push('l.countryId = ?'), fp.push(q.countryId));
    if (q.branchId) (filters.push('l.branchId = ?'), fp.push(q.branchId));
    if (q.cityId) (filters.push('l.cityId = ?'), fp.push(q.cityId));
    if (currency) (filters.push('l.currency = ?'), fp.push(currency));
    const extra = filters.length ? ` AND ${filters.join(' AND ')}` : '';
    const base = `FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
                  WHERE l.ledgerId = ? AND ${COUNTED} AND ${NO_CLOSING}${extra}`;
    const args = (...p: any[]) => [ledger.id, ...fp, ...p];
    const REV = `LEFT(l.accountNumber,1) = '7'`;
    const revenueExpr = `SUM(CASE WHEN ${REV} THEN ${credit} - ${debit} ELSE 0 END)`;

    const revenueBetween = async (a: string, b: string) => {
      const [r]: any[] = await this.dataSource.query(`SELECT ${revenueExpr} v ${base} AND e.entryDate BETWEEN ? AND ?`, args(a, b));
      return round2(Number(r?.v || 0));
    };
    // Sorties : versements aux chauffeurs (débit des comptes chauffeurs) + sorties manuelles (argent sorti de la trésorerie, annulations déduites)
    const DRIVER_OUT = `CASE WHEN e.sourceType = 'DRIVER_CASHOUT' AND LEFT(l.accountNumber,4) = '4671' THEN ${debit} - ${credit} ELSE 0 END`;
    const MANUAL_OUT = `CASE WHEN e.sourceType IN ('OUTFLOW','OUTFLOW_CANCEL') AND LEFT(l.accountNumber,1) = '5' THEN ${credit} - ${debit} ELSE 0 END`;
    const outSplit = async (a: string, b: string) => {
      const [r]: any[] = await this.dataSource.query(
        `SELECT SUM(${DRIVER_OUT}) d, SUM(${MANUAL_OUT}) m ${base} AND e.sourceType IN ('DRIVER_CASHOUT','OUTFLOW','OUTFLOW_CANCEL') AND e.entryDate BETWEEN ? AND ?`,
        args(a, b),
      );
      const drivers = round2(Number(r?.d || 0));
      const manual = round2(Number(r?.m || 0));
      return { drivers, manual, total: round2(drivers + manual) };
    };

    const monthStart = `${today.slice(0, 7)}-01`;
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const [revenue, prevRevenue, outS, prevOutS, todayRev, monthRev, yearRev] = await Promise.all([
      revenueBetween(from, to),
      revenueBetween(prevFrom, prevTo),
      outSplit(from, to),
      outSplit(prevFrom, prevTo),
      revenueBetween(today, today),
      revenueBetween(monthStart, today),
      revenueBetween(yearStart, today),
    ]);
    const out = outS.total;
    const prevOut = prevOutS.total;
    const outflowsByCategory = await this.outflowsService.byCategory(ledger.id, from, to, { branchId: q.branchId, countryId: q.countryId, currency });

    // 💰 Par entrée : ce qu'elle a rapporté, ce qui en est sorti, et ce qui reste (par l'activité des écritures)
    const actRows: any[] = await this.dataSource.query(
      `SELECT l.activity act, ${revenueExpr} rev, SUM(${DRIVER_OUT}) + SUM(${MANUAL_OUT}) outv
         ${base} AND e.entryDate BETWEEN ? AND ?
        GROUP BY l.activity`,
      args(from, to),
    );
    const byFunding = Object.entries(OUTFLOW_FUNDING).map(([code, f]) => {
      const r = actRows.find((x) => String(x.act) === f.activity);
      const rev = round2(Number(r?.rev || 0));
      const o = round2(Number(r?.outv || 0));
      return { code, label: f.label, revenue: rev, outflows: o, remaining: round2(rev - o) };
    });

    // Gains par source
    const srcRows: any[] = await this.dataSource.query(
      `SELECT l.accountNumber n, MAX(a.label) label, SUM(${credit} - ${debit}) v
         ${base.replace('JOIN acc_entries e ON e.id = l.entryId', 'JOIN acc_entries e ON e.id = l.entryId LEFT JOIN acc_accounts a ON a.id = l.accountId')}
          AND ${REV} AND e.entryDate BETWEEN ? AND ?
        GROUP BY l.accountNumber ORDER BY v DESC`,
      args(from, to),
    );
    const bySource = srcRows
      .map((r) => ({ accountNumber: r.n, label: REVENUE_SOURCES[r.n] ?? r.label ?? r.n, amount: round2(Number(r.v)) }))
      .filter((r) => r.amount !== 0)
      .map((r) => ({ ...r, share: revenue ? round2((r.amount / revenue) * 100) : 0 }));

    // 💱 Par devise, côte à côte (montants d'origine, sans conversion)
    const curRows: any[] = await this.dataSource.query(
      `SELECT l.currency cur,
              SUM(CASE WHEN ${REV} THEN l.currencyCredit - l.currencyDebit ELSE 0 END) rev,
              SUM(CASE WHEN e.sourceType = 'DRIVER_CASHOUT' AND LEFT(l.accountNumber,4) = '4671' THEN l.currencyDebit - l.currencyCredit ELSE 0 END)
            + SUM(CASE WHEN e.sourceType IN ('OUTFLOW','OUTFLOW_CANCEL') AND LEFT(l.accountNumber,1) = '5' THEN l.currencyCredit - l.currencyDebit ELSE 0 END) outv,
              SUM(CASE WHEN ${REV} THEN l.credit - l.debit ELSE 0 END) revBase
         ${base} AND e.entryDate BETWEEN ? AND ?
        GROUP BY l.currency ORDER BY revBase DESC`,
      args(from, to),
    );
    const byCurrency = curRows
      .map((r) => {
        const rev = round2(Number(r.rev || 0));
        const o = round2(Number(r.outv || 0));
        return { currency: r.cur, revenue: rev, outflows: o, net: round2(rev - o), revenueConverted: round2(Number(r.revBase || 0)) };
      })
      .filter((r) => r.revenue !== 0 || r.outflows !== 0);

    // Par pays et par branche
    const byDim = async (col: 'countryId' | 'branchId' | 'cityId', table: string, nameCol: string) => {
      const rows: any[] = await this.dataSource.query(
        `SELECT l.${col} id, MAX(x.${nameCol}) name, ${revenueExpr} v
           ${base.replace('JOIN acc_entries e ON e.id = l.entryId', `JOIN acc_entries e ON e.id = l.entryId LEFT JOIN ${table} x ON x.id ${C} = l.${col} ${C}`)}
            AND e.entryDate BETWEEN ? AND ?
          GROUP BY l.${col} ORDER BY v DESC`,
        args(from, to),
      );
      return rows
        .map((r) => ({ id: r.id ?? null, name: r.name ?? (r.id ? r.id : 'Non précisé'), amount: round2(Number(r.v || 0)) }))
        .filter((r) => r.amount !== 0);
    };
    const [byCountry, byBranch, byCity] = await Promise.all([byDim('countryId', 'countries', 'name'), byDim('branchId', 'branches', 'name'), byDim('cityId', 'cities', 'name')]);

    // Évolution sur 12 mois (jusqu'au mois de la date de fin)
    const endMonth = `${to.slice(0, 7)}-01`;
    const d0 = new Date(`${endMonth}T00:00:00Z`);
    d0.setUTCMonth(d0.getUTCMonth() - 11);
    const trendFrom = iso(d0);
    const trendRows: any[] = await this.dataSource.query(
      `SELECT DATE_FORMAT(e.entryDate, '%Y-%m') ym,
              ${revenueExpr} rev,
              SUM(${DRIVER_OUT}) + SUM(${MANUAL_OUT}) outv
         ${base} AND e.entryDate BETWEEN ? AND ?
        GROUP BY DATE_FORMAT(e.entryDate, '%Y-%m')`,
      args(trendFrom, to),
    );
    const trend = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(d0);
      d.setUTCMonth(d0.getUTCMonth() + i);
      const ym = iso(d).slice(0, 7);
      const r = trendRows.find((x) => x.ym === ym);
      const rev = round2(Number(r?.rev || 0));
      const o = round2(Number(r?.outv || 0));
      return { month: ym, revenue: rev, outflows: o, net: round2(rev - o) };
    });

    // Trésorerie au jour de fin : chaque caisse, banque et Mobile Money, par devise
    const openFrom = await this.core.cumulativeStart(ledger.id, to);
    const treasRows: any[] = await this.dataSource.query(
      `SELECT l.accountNumber n, MAX(a.label) label, l.currency cur,
              SUM(l.currencyDebit - l.currencyCredit) vCur, SUM(l.debit - l.credit) vBase
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId LEFT JOIN acc_accounts a ON a.id = l.accountId
        WHERE l.ledgerId = ? AND ${COUNTED} AND LEFT(l.accountNumber,1) = '5' AND e.entryDate >= ? AND e.entryDate <= ?
              ${q.countryId ? 'AND l.countryId = ?' : ''} ${q.branchId ? 'AND l.branchId = ?' : ''} ${currency ? 'AND l.currency = ?' : ''}
        GROUP BY l.accountNumber, l.currency ORDER BY l.accountNumber`,
      [ledger.id, openFrom, to, ...(q.countryId ? [q.countryId] : []), ...(q.branchId ? [q.branchId] : []), ...(currency ? [currency] : [])],
    );
    const treasuryAccounts = treasRows
      .map((r) => ({ accountNumber: r.n, label: r.label ?? r.n, currency: r.cur, balance: round2(Number(r.vCur)), balanceBase: round2(Number(r.vBase)) }))
      .filter((r) => r.balance !== 0 || r.balanceBase !== 0);
    const treasuryByCurrency = Object.values(
      treasuryAccounts.reduce((acc: Record<string, { currency: string; balance: number }>, t) => {
        acc[t.currency] = acc[t.currency] || { currency: t.currency, balance: 0 };
        acc[t.currency].balance = round2(acc[t.currency].balance + t.balance);
        return acc;
      }, {}),
    );

    // Ce que Favor doit (solde créditeur des comptes tiers), au jour de fin
    const dueRows: any[] = await this.dataSource.query(
      `SELECT LEFT(l.accountNumber,4) p, SUM(${credit} - ${debit}) v
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND ${COUNTED} AND e.entryDate >= ? AND e.entryDate <= ?
              AND (LEFT(l.accountNumber,4) IN ('4671','4672') OR LEFT(l.accountNumber,3) = '401')${extra}
        GROUP BY LEFT(l.accountNumber,4)`,
      [ledger.id, openFrom, to, ...fp],
    );
    const due = (test: (p: string) => boolean) => round2(dueRows.filter((r) => test(String(r.p))).reduce((s, r) => s + Number(r.v || 0), 0));

    // Alertes
    const pending: any[] = await this.dataSource.query(
      `SELECT pendingReason reason, COUNT(*) n, SUM(totalDebit) amount FROM acc_entries WHERE ledgerId = ? AND status = 'PENDING' GROUP BY pendingReason ORDER BY n DESC`,
      [ledger.id],
    );
    const noVat: any[] = await this.dataSource.query(
      `SELECT s.countryId, s.countryName FROM acc_country_settings s
        WHERE s.ledgerId = ? AND s.active = 1 AND NOT EXISTS (SELECT 1 FROM acc_tax_rates t WHERE t.countryId = s.countryId AND t.active = 1 AND t.validFrom <= ? AND (t.validTo IS NULL OR t.validTo >= ?))`,
      [ledger.id, today, today],
    );

    return {
      filters: { from, to, previous: { from: prevFrom, to: prevTo }, countryId: q.countryId ?? null, branchId: q.branchId ?? null, cityId: q.cityId ?? null, currency: cur },
      kpis: {
        revenue: { amount: revenue, previous: prevRevenue, growth: pct(revenue, prevRevenue) },
        outflows: { amount: out, previous: prevOut, growth: pct(out, prevOut), drivers: outS.drivers, manual: outS.manual },
        net: { amount: round2(revenue - out), previous: round2(prevRevenue - prevOut), growth: pct(revenue - out, prevRevenue - prevOut) },
        today: todayRev,
        month: monthRev,
        year: yearRev,
      },
      byCurrency,
      bySource,
      byFunding,
      outflowsByCategory,
      byCountry,
      byCity,
      byBranch,
      top: { branches: byBranch.slice(0, 5), sources: bySource.slice(0, 5) },
      trend,
      treasury: { byCurrency: treasuryByCurrency, accounts: treasuryAccounts },
      due: {
        drivers: due((p) => p === '4671'),
        vendorsAndPartners: due((p) => p === '4672'),
        suppliers: due((p) => p.startsWith('401')),
        driverPayoutsInPeriod: outS.drivers,
        manualOutflowsInPeriod: outS.manual,
      },
      alerts: {
        pending: pending.map((p) => ({ reason: p.reason, count: Number(p.n), amount: round2(Number(p.amount || 0)) })),
        pendingCount: pending.reduce((s, p) => s + Number(p.n), 0),
        countriesWithoutVat: noVat,
        autoPosting: !!ledger.autoPosting,
        lastSyncAt: ledger.lastSyncAt ?? null,
      },
    };
  }
}
