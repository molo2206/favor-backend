import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountingCoreService, accToday, round2 } from './accounting-core.service';

const COUNTED = `e.status IN ('VALIDATED','REVERSED')`;
const NO_CLOSING = `(e.sourceType IS NULL OR e.sourceType <> 'YEAR_RESULT')`;

type Bal = Map<string, number>; // compte → solde (débit - crédit)

const sumWhere = (bal: Bal, test: (n: string) => boolean, sign = 1) => round2([...bal.entries()].filter(([n]) => test(n)).reduce((s, [, v]) => s + v * sign, 0));
const starts = (...p: string[]) => (n: string) => p.some((x) => n.startsWith(x));
/** 💱 Montants d'une ligne : devise de tenue (converti) ou devise d'origine quand une devise est choisie */
const amounts = (currency?: string | null) => (currency ? { d: 'l.currencyDebit', c: 'l.currencyCredit' } : { d: 'l.debit', c: 'l.credit' });
const cur = (c?: string | null) => (c && String(c).trim() ? String(c).trim().toUpperCase().slice(0, 10) : null);

/** 📊 Étapes 3 et 4 : états financiers SYSCOHADA, TVA, flux de trésorerie, analytique, tableau de bord */
@Injectable()
export class AccountingStatementsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
  ) {}

  private async balances(ledgerId: string, from: string | null, to: string, opts: { excludeClosing?: boolean; prefix?: string[]; currency?: string | null } = {}): Promise<Bal> {
    const params: any[] = [ledgerId, to, from ?? (await this.core.cumulativeStart(ledgerId, to))];
    let where = `l.ledgerId = ? AND e.entryDate <= ? AND e.entryDate >= ? AND ${COUNTED}`;
    if (opts.excludeClosing) where += ` AND ${NO_CLOSING}`;
    if (opts.prefix?.length) where += ` AND LEFT(l.accountNumber, 1) IN (${opts.prefix.map(() => '?').join(',')})`, params.push(...opts.prefix);
    if (opts.currency) (where += ' AND l.currency = ?'), params.push(opts.currency);
    const a = amounts(opts.currency);
    const rows: Array<{ n: string; s: string }> = await this.dataSource.query(
      `SELECT l.accountNumber n, SUM(${a.d} - ${a.c}) s FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId WHERE ${where} GROUP BY l.accountNumber`,
      params,
    );
    return new Map(rows.map((r) => [r.n, round2(Number(r.s))]));
  }

  private range(q: { from?: string; to?: string }) {
    const to = q.to || accToday();
    const from = q.from || `${to.slice(0, 4)}-01-01`;
    if (from > to) throw new BadRequestException('La date de début est après la date de fin.');
    return { from, to };
  }

  // ═════════════════════ Bilan ═════════════════════
  async balanceSheet(q: { ledgerId?: string; to?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const to = q.to || accToday();
    const bal = await this.balances(ledger.id, null, to);
    const pos = (t: (n: string) => boolean) => round2([...bal.entries()].filter(([n]) => t(n)).reduce((s, [, v]) => s + (v > 0 ? v : 0), 0));
    const neg = (t: (n: string) => boolean) => round2([...bal.entries()].filter(([n]) => t(n)).reduce((s, [, v]) => s + (v < 0 ? -v : 0), 0));
    const third = starts('4');
    const result = -sumWhere(bal, starts('6', '7', '8'));
    const actif = [
      { code: 'AD', label: 'Immobilisations incorporelles', gross: sumWhere(bal, starts('21')), depreciation: -sumWhere(bal, starts('281', '291')) },
      { code: 'AI', label: 'Immobilisations corporelles', gross: sumWhere(bal, starts('22', '23', '24')), depreciation: -sumWhere(bal, starts('282', '283', '284', '292', '293', '294')) },
      { code: 'AQ', label: 'Immobilisations financières', gross: sumWhere(bal, starts('26', '27')), depreciation: -sumWhere(bal, starts('296', '297')) },
      { code: 'BB', label: 'Stocks et encours', gross: sumWhere(bal, (n) => n.startsWith('3') && !n.startsWith('39')), depreciation: -sumWhere(bal, starts('39')) },
      { code: 'BH', label: 'Fournisseurs, avances versées', gross: pos(starts('409')), depreciation: 0 },
      { code: 'BI', label: 'Clients', gross: pos(starts('41')), depreciation: -sumWhere(bal, starts('491')) },
      { code: 'BJ', label: 'Autres créances (partenaires, chauffeurs, État…)', gross: pos((n) => third(n) && !starts('409', '41', '49')(n)), depreciation: 0 },
      { code: 'BT', label: 'Trésorerie actif (caisses, banques, Mobile Money, FPay)', gross: pos(starts('5')), depreciation: 0 },
    ].map((x) => ({ ...x, net: round2(x.gross - x.depreciation) }));
    const passif = [
      { code: 'CA', label: 'Capital', amount: -sumWhere(bal, starts('10')) },
      { code: 'CD', label: 'Réserves', amount: -sumWhere(bal, starts('11')) },
      { code: 'CH', label: 'Report à nouveau', amount: -sumWhere(bal, starts('12')) },
      { code: 'CJ', label: "Résultat net de l'exercice", amount: round2(-sumWhere(bal, starts('13')) + result) },
      { code: 'CL', label: "Subventions d'investissement", amount: -sumWhere(bal, starts('14')) },
      { code: 'DA', label: 'Emprunts et dettes financières', amount: -sumWhere(bal, starts('16', '17', '18')) },
      { code: 'DC', label: 'Provisions pour risques et charges', amount: -sumWhere(bal, starts('19')) },
      { code: 'DJ', label: 'Fournisseurs', amount: neg(starts('40')) },
      { code: 'DK', label: 'Dettes fiscales et sociales', amount: neg(starts('42', '43', '44')) },
      { code: 'DM', label: 'Autres dettes (partenaires, vendeurs, chauffeurs, clients créditeurs…)', amount: neg((n) => third(n) && !starts('40', '42', '43', '44')(n)) },
      { code: 'DT', label: 'Trésorerie passif (découverts)', amount: neg(starts('5')) },
    ];
    const totalActif = round2(actif.reduce((s, x) => s + x.net, 0));
    const totalPassif = round2(passif.reduce((s, x) => s + x.amount, 0));
    return {
      to,
      baseCurrency: ledger.baseCurrency,
      actif,
      passif,
      totalActif,
      totalPassif,
      balanced: totalActif === totalPassif,
      result: round2(result),
      note: "Présentation SYSCOHADA simplifiée. Le résultat des exercices non clôturés est inclus dans les capitaux propres.",
    };
  }

  // ═════════════════════ Compte de résultat ═════════════════════
  async incomeStatement(q: { ledgerId?: string; from?: string; to?: string; branchId?: string; countryId?: string; activity?: string; currency?: string | null }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const { from, to } = this.range(q);
    const currency = cur(q.currency);
    const params: any[] = [ledger.id, from, to];
    let extra = '';
    if (q.branchId) ((extra += ' AND l.branchId = ?'), params.push(q.branchId));
    if ((q as any).cityId) ((extra += ' AND l.cityId = ?'), params.push((q as any).cityId));
    if (q.countryId) ((extra += ' AND l.countryId = ?'), params.push(q.countryId));
    if (q.activity) ((extra += ' AND l.activity = ?'), params.push(q.activity));
    if (currency) ((extra += ' AND l.currency = ?'), params.push(currency));
    const a = amounts(currency);
    const rows: Array<{ n: string; s: string }> = await this.dataSource.query(
      `SELECT l.accountNumber n, SUM(${a.c} - ${a.d}) s FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND e.entryDate BETWEEN ? AND ? AND ${COUNTED} AND ${NO_CLOSING} AND LEFT(l.accountNumber, 1) IN ('6','7','8')${extra}
        GROUP BY l.accountNumber`,
      params,
    );
    const bal: Bal = new Map(rows.map((r) => [r.n, round2(Number(r.s))])); // produit positif, charge négative
    const inc = (...p: string[]) => sumWhere(bal, starts(...p));
    const exp = (...p: string[]) => -sumWhere(bal, starts(...p));
    const lines = {
      ventesMarchandises: inc('701'),
      commissionsEtServices: inc('706'),
      autresVentes: round2(inc('70') - inc('701') - inc('706')),
      autresProduits: inc('71', '72', '73', '75'),
      reprisesExploitation: inc('78', '791'),
      achats: exp('60'),
      transports: exp('61'),
      servicesExterieurs: exp('62', '63'),
      impotsTaxes: exp('64'),
      autresCharges: exp('65'),
      personnel: exp('66'),
      dotationsExploitation: exp('68', '691'),
      produitsFinanciers: inc('77', '797'),
      chargesFinancieres: exp('67', '697'),
      produitsHAO: inc('82', '84', '86', '88'),
      chargesHAO: exp('81', '83', '85', '87'),
      impotResultat: exp('89'),
    };
    const chiffreAffaires = round2(lines.ventesMarchandises + lines.commissionsEtServices + lines.autresVentes);
    const resultatExploitation = round2(
      chiffreAffaires + lines.autresProduits + lines.reprisesExploitation - lines.achats - lines.transports - lines.servicesExterieurs - lines.impotsTaxes - lines.autresCharges - lines.personnel - lines.dotationsExploitation,
    );
    const resultatFinancier = round2(lines.produitsFinanciers - lines.chargesFinancieres);
    const resultatAO = round2(resultatExploitation + resultatFinancier);
    const resultatHAO = round2(lines.produitsHAO - lines.chargesHAO);
    const resultatNet = round2(resultatAO + resultatHAO - lines.impotResultat);
    const labels = await this.labels(ledger.id, [...bal.keys()]);
    return {
      from,
      to,
      baseCurrency: ledger.baseCurrency,
      currency: currency ?? ledger.baseCurrency,
      converted: !currency,
      lines,
      totals: { chiffreAffaires, resultatExploitation, resultatFinancier, resultatActivitesOrdinaires: resultatAO, resultatHAO, resultatNet },
      detail: [...bal.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([n, v]) => ({ accountNumber: n, accountLabel: labels.get(n) ?? null, amount: v })),
    };
  }

  private async labels(ledgerId: string, numbers: string[]) {
    const map = new Map<string, string>();
    if (!numbers.length) return map;
    const rows: Array<{ number: string; label: string }> = await this.dataSource.query(
      `SELECT number, label FROM acc_accounts WHERE ledgerId = ? AND number IN (${numbers.map(() => '?').join(',')})`,
      [ledgerId, ...numbers],
    );
    rows.forEach((r) => map.set(r.number, r.label));
    return map;
  }

  // ═════════════════════ Flux de trésorerie ═════════════════════
  async cashFlow(q: { ledgerId?: string; from?: string; to?: string; currency?: string | null }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const { from, to } = this.range(q);
    const currency = cur(q.currency);
    const a = amounts(currency);
    const before = new Date(`${from}T00:00:00Z`);
    before.setUTCDate(before.getUTCDate() - 1);
    const opening = sumWhere(await this.balances(ledger.id, null, before.toISOString().slice(0, 10), { prefix: ['5'], currency }), () => true);
    const closing = sumWhere(await this.balances(ledger.id, null, to, { prefix: ['5'], currency }), () => true);
    // Mouvement de trésorerie de chaque écriture, classé selon la contrepartie principale
    const rows: Array<{ entryId: string; t: string; cls: string; amt: string }> = await this.dataSource.query(
      `SELECT l.entryId,
              SUM(CASE WHEN LEFT(l.accountNumber,1) = '5' THEN ${a.d} - ${a.c} ELSE 0 END) t,
              SUBSTRING_INDEX(GROUP_CONCAT(CASE WHEN LEFT(l.accountNumber,1) <> '5' THEN LEFT(l.accountNumber,2) END ORDER BY (l.debit + l.credit) DESC), ',', 1) cls,
              0 amt
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND e.entryDate BETWEEN ? AND ? AND ${COUNTED} AND (e.sourceType IS NULL OR e.sourceType <> 'OPENING')${currency ? ' AND l.currency = ?' : ''}
        GROUP BY l.entryId HAVING ABS(t) >= 0.005`,
      currency ? [ledger.id, from, to, currency] : [ledger.id, from, to],
    );
    const cat = (c: string | null) => {
      if (!c) return 'internal';
      if (c.startsWith('2') || c === '48' || c.startsWith('81') || c.startsWith('82')) return 'investing';
      if (c.startsWith('1') || c === '46') return 'financing';
      return 'operating';
    };
    const flows = { operating: { in: 0, out: 0 }, investing: { in: 0, out: 0 }, financing: { in: 0, out: 0 }, internal: { in: 0, out: 0 } };
    for (const r of rows) {
      const t = Number(r.t);
      const f = flows[cat(r.cls)];
      if (t > 0) f.in += t;
      else f.out += -t;
    }
    const fmt = (f: { in: number; out: number }) => ({ inflows: round2(f.in), outflows: round2(f.out), net: round2(f.in - f.out) });
    return {
      from,
      to,
      baseCurrency: ledger.baseCurrency,
      currency: currency ?? ledger.baseCurrency,
      converted: !currency,
      openingTreasury: opening,
      operating: fmt(flows.operating),
      investing: fmt(flows.investing),
      financing: fmt(flows.financing),
      internalTransfers: fmt(flows.internal),
      closingTreasury: closing,
      check: round2(opening + fmt(flows.operating).net + fmt(flows.investing).net + fmt(flows.financing).net + fmt(flows.internal).net) === closing,
    };
  }

  // ═════════════════════ TVA par pays ═════════════════════
  async vatReturn(q: { ledgerId?: string; from?: string; to?: string; countryId?: string; currency?: string | null }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const today = accToday();
    const to = q.to || today;
    const from = q.from || `${to.slice(0, 7)}-01`;
    const currency = cur(q.currency);
    const am = amounts(currency);
    const params: any[] = [ledger.id, from, to];
    let extra = '';
    if (q.countryId) ((extra += ' AND a.refId = ?'), params.push(q.countryId));
    if (currency) ((extra += ' AND l.currency = ?'), params.push(currency));
    const rows: Array<{ countryId: string | null; kind: string; s: string }> = await this.dataSource.query(
      // Regroupement sur une sous-requête : compatible avec sql_mode=ONLY_FULL_GROUP_BY (MySQL 8)
      `SELECT x.countryId, x.kind, SUM(x.amount) s
         FROM (SELECT CASE WHEN a.refType = 'COUNTRY' THEN a.refId ELSE l.countryId END countryId,
                      CASE WHEN l.accountNumber LIKE '443%' THEN 'COLLECTED' ELSE 'DEDUCTIBLE' END kind,
                      ${am.c} - ${am.d} amount
                 FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId JOIN acc_accounts a ON a.id = l.accountId
                WHERE l.ledgerId = ? AND e.entryDate BETWEEN ? AND ? AND ${COUNTED} AND ${NO_CLOSING}
                  AND (l.accountNumber LIKE '443%' OR l.accountNumber LIKE '445%')${extra}) x
        GROUP BY x.countryId, x.kind`,
      params,
    );
    const countries = new Map<string, any>();
    for (const r of rows) {
      const k = r.countryId ?? 'NONE';
      if (!countries.has(k)) countries.set(k, { countryId: r.countryId, collected: 0, deductible: 0 });
      const c = countries.get(k);
      if (r.kind === 'COLLECTED') c.collected = round2(c.collected + Number(r.s));
      else c.deductible = round2(c.deductible - Number(r.s));
    }
    const ids = [...countries.values()].map((c) => c.countryId).filter(Boolean);
    const names = new Map<string, string>();
    if (ids.length) {
      const n: Array<{ id: string; name: string }> = await this.dataSource.query(`SELECT id, name FROM countries WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
      n.forEach((x) => names.set(x.id, x.name));
    }
    const data: any[] = [];
    for (const c of countries.values()) {
      const rate = c.countryId ? await this.core.vatRate(c.countryId, to) : null;
      const net = round2(c.collected - c.deductible);
      data.push({ ...c, countryName: c.countryId ? names.get(c.countryId) ?? null : 'Sans pays', currentRate: rate, net, position: net > 0 ? 'TO_PAY' : net < 0 ? 'CREDIT' : 'NONE' });
    }
    return { from, to, baseCurrency: ledger.baseCurrency, currency: currency ?? ledger.baseCurrency, converted: !currency, data };
  }

  /** 💱 Devises utilisées sur la période (ordre : la plus utilisée d'abord) */
  async currenciesUsed(ledgerId: string, from: string, to: string): Promise<string[]> {
    const rows: Array<{ currency: string }> = await this.dataSource.query(
      `SELECT l.currency, COUNT(*) n FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND e.entryDate BETWEEN ? AND ? AND ${COUNTED} GROUP BY l.currency ORDER BY n DESC`,
      [ledgerId, from, to],
    );
    return rows.map((r) => String(r.currency)).filter(Boolean);
  }

  /**
   * 💱 Un état en deux vues : « converted » (tout dans la devise de tenue) et « currencies » (chaque devise à part, sans conversion).
   */
  async withCurrencies<T>(q: { ledgerId?: string; from?: string; to?: string; byCurrency?: boolean; currency?: string | null }, build: (x: any) => Promise<T>) {
    if (q.currency || !q.byCurrency) return build(q);
    const ledger = await this.core.getLedger(q.ledgerId);
    const to = q.to || accToday();
    const from = q.from || `${to.slice(0, 4)}-01-01`;
    const list = await this.currenciesUsed(ledger.id, from, to);
    const [converted, ...each] = await Promise.all([build(q), ...list.map((c) => build({ ...q, currency: c }))]);
    return { converted, currencies: each.map((data, i) => ({ currency: list[i], data })) };
  }

  // ═════════════════════ Analytique ═════════════════════
  /** Résultat par branche, par pays ou par activité */
  async analytics(q: { ledgerId?: string; from?: string; to?: string; dimension?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const { from, to } = this.range(q);
    const dim = q.dimension === 'country' ? 'countryId' : q.dimension === 'city' ? 'cityId' : q.dimension === 'activity' ? 'activity' : 'branchId';
    const rows: Array<{ k: string | null; income: string; expense: string }> = await this.dataSource.query(
      `SELECT l.${dim} k,
              SUM(CASE WHEN LEFT(l.accountNumber,1) = '7' OR LEFT(l.accountNumber,2) IN ('82','84','86','88') THEN l.credit - l.debit ELSE 0 END) income,
              SUM(CASE WHEN LEFT(l.accountNumber,1) = '6' OR LEFT(l.accountNumber,2) IN ('81','83','85','87','89') THEN l.debit - l.credit ELSE 0 END) expense
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND e.entryDate BETWEEN ? AND ? AND ${COUNTED} AND ${NO_CLOSING} AND LEFT(l.accountNumber,1) IN ('6','7','8')
        GROUP BY l.${dim}`,
      [ledger.id, from, to],
    );
    const names = new Map<string, string>();
    const keys = rows.map((r) => r.k).filter(Boolean) as string[];
    if (keys.length && dim !== 'activity') {
      const table = dim === 'countryId' ? 'countries' : dim === 'cityId' ? 'cities' : 'branches';
      const n: Array<{ id: string; name: string }> = await this.dataSource.query(`SELECT id, name FROM ${table} WHERE id IN (${keys.map(() => '?').join(',')})`, keys);
      n.forEach((x) => names.set(x.id, x.name));
    }
    const data = rows
      .map((r) => {
        const income = round2(Number(r.income));
        const expense = round2(Number(r.expense));
        return { key: r.k, name: r.k ? (dim === 'activity' ? r.k : names.get(r.k) ?? r.k) : 'Non affecté', income, expense, result: round2(income - expense), margin: income ? round2(((income - expense) / income) * 100) : null };
      })
      .sort((a, b) => b.result - a.result);
    return {
      from,
      to,
      dimension: q.dimension || 'branch',
      baseCurrency: ledger.baseCurrency,
      data,
      totals: { income: round2(data.reduce((s, d) => s + d.income, 0)), expense: round2(data.reduce((s, d) => s + d.expense, 0)), result: round2(data.reduce((s, d) => s + d.result, 0)) },
    };
  }

  /** Évolution mois par mois (produits, charges, résultat) */
  async monthly(q: { ledgerId?: string; year?: number; branchId?: string; countryId?: string; activity?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const year = Number(q.year) || Number(accToday().slice(0, 4));
    const params: any[] = [ledger.id, `${year}-01-01`, `${year}-12-31`];
    let extra = '';
    if (q.branchId) ((extra += ' AND l.branchId = ?'), params.push(q.branchId));
    if ((q as any).cityId) ((extra += ' AND l.cityId = ?'), params.push((q as any).cityId));
    if (q.countryId) ((extra += ' AND l.countryId = ?'), params.push(q.countryId));
    if (q.activity) ((extra += ' AND l.activity = ?'), params.push(q.activity));
    const rows: Array<{ m: number; income: string; expense: string }> = await this.dataSource.query(
      `SELECT MONTH(e.entryDate) m,
              SUM(CASE WHEN LEFT(l.accountNumber,1) = '7' OR LEFT(l.accountNumber,2) IN ('82','84','86','88') THEN l.credit - l.debit ELSE 0 END) income,
              SUM(CASE WHEN LEFT(l.accountNumber,1) = '6' OR LEFT(l.accountNumber,2) IN ('81','83','85','87','89') THEN l.debit - l.credit ELSE 0 END) expense
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND e.entryDate BETWEEN ? AND ? AND ${COUNTED} AND ${NO_CLOSING}${extra}
        GROUP BY MONTH(e.entryDate)`,
      params,
    );
    const data = Array.from({ length: 12 }, (_, i) => {
      const r = rows.find((x) => Number(x.m) === i + 1);
      const income = round2(Number(r?.income || 0));
      const expense = round2(Number(r?.expense || 0));
      return { month: i + 1, income, expense, result: round2(income - expense) };
    });
    return { year, baseCurrency: ledger.baseCurrency, data };
  }

  // ═════════════════════ Tableau de bord ═════════════════════
  async dashboard(q: { ledgerId?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const today = accToday();
    const monthStart = `${today.slice(0, 7)}-01`;
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const all = await this.balances(ledger.id, null, today);
    const treasury = await this.dataSource.query(
      `SELECT l.accountNumber, a.label, SUM(l.debit - l.credit) balance
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId LEFT JOIN acc_accounts a ON a.id = l.accountId
        WHERE l.ledgerId = ? AND ${COUNTED} AND LEFT(l.accountNumber,1) = '5' AND e.entryDate >= ? AND e.entryDate <= ?
        GROUP BY l.accountNumber, a.label ORDER BY l.accountNumber`,
      [ledger.id, await this.core.cumulativeStart(ledger.id, today), today],
    );
    const month = await this.incomeStatement({ ledgerId: ledger.id, from: monthStart, to: today });
    const year = await this.incomeStatement({ ledgerId: ledger.id, from: yearStart, to: today });
    const pending = await this.dataSource.query(
      `SELECT pendingReason reason, COUNT(*) n, SUM(totalDebit) amount FROM acc_entries WHERE ledgerId = ? AND status = 'PENDING' GROUP BY pendingReason`,
      [ledger.id],
    );
    const [{ drafts }] = await this.dataSource.query(`SELECT COUNT(*) drafts FROM acc_entries WHERE ledgerId = ? AND status = 'DRAFT'`, [ledger.id]);
    const noVat = await this.dataSource.query(
      `SELECT s.countryId, s.countryName FROM acc_country_settings s
        WHERE s.ledgerId = ? AND s.active = 1 AND NOT EXISTS (SELECT 1 FROM acc_tax_rates t WHERE t.countryId = s.countryId AND t.active = 1 AND t.validFrom <= ? AND (t.validTo IS NULL OR t.validTo >= ?))`,
      [ledger.id, today, today],
    );
    const neg = (p: string) => round2(-sumWhere(all, starts(p)));
    return {
      today,
      baseCurrency: ledger.baseCurrency,
      treasury: {
        total: round2(treasury.reduce((s: number, t: any) => s + Number(t.balance), 0)),
        accounts: treasury.map((t: any) => ({ accountNumber: t.accountNumber, label: t.label, balance: round2(Number(t.balance)) })),
      },
      month: { revenue: month.totals.chiffreAffaires, result: month.totals.resultatNet },
      year: { revenue: year.totals.chiffreAffaires, result: year.totals.resultatNet },
      dueToPartners: neg('4672'),
      dueToDrivers: neg('4671'),
      dueFromClients: round2(sumWhere(all, starts('411'))),
      vatToPay: round2(-sumWhere(all, starts('443')) - sumWhere(all, starts('445'))),
      alerts: {
        pending: pending.map((p: any) => ({ reason: p.reason, count: Number(p.n), amount: round2(Number(p.amount)) })),
        drafts: Number(drafts),
        countriesWithoutVat: noVat,
        autoPosting: ledger.autoPosting,
        lastSyncAt: ledger.lastSyncAt,
      },
    };
  }
}
