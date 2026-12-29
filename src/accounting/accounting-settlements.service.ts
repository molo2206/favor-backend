import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { AccountingCoreService, accToday, AccUserRef, round2 } from './accounting-core.service';
import { AccountingClosingService } from './accounting-closing.service';
import { AccountingOutflowsService } from './accounting-outflows.service';
import { AccEntryEntity, AccEntryLineEntity } from './entities/acc-entry.entity';
import { AccEntryOrigin, AccEntryStatus } from './accounting.enums';
import { AccOutflowTreasury } from './entities/acc-outflow.entity';
import { CreateSettlementsDto, SettlementCandidatesQueryDto, SettlementsQueryDto } from './dto/accounting.dto';

type U = AccUserRef & { role?: string };

const COUNTED = `e.status IN ('VALIDATED','REVERSED')`;
const SOURCE = 'MANUAL_SETTLEMENT';
const SOURCE_CANCEL = 'MANUAL_SETTLEMENT_CANCEL';
const TREASURY_LABEL: Record<AccOutflowTreasury, string> = { CASH: 'Caisse', BANK: 'Banque', MOBILE_MONEY: 'Mobile Money' };
const cents = (n: number) => Math.round(Number(n || 0) * 100);
/** Comptes concernés : vendeurs et partenaires (4672), chauffeurs (4671) */
export const SETTLEMENT_KINDS: Record<string, string[]> = { VENDORS: ['4672'], DRIVERS: ['4671'] };
type Position = 'DUE_TO' | 'DUE_FROM';

/**
 * 🧾 RÉGULARISATION DES PAIEMENTS DÉJÀ FAITS HORS SYSTÈME (vendeurs et entreprises partenaires, compte 4672).
 * Pour les anciennes opérations : l'argent est déjà sorti à la main, sans écriture.
 * Une écriture par vendeur et par devise : Débit 4672 du vendeur (Favor lui doit moins) · Crédit caisse / banque / Mobile Money.
 * - Seules les sommes dues jusqu'à la date limite peuvent être régularisées.
 * - Pas de source d'entrée : c'est l'argent du vendeur, pas un gain de Favor.
 * - Caisse insuffisante : on prévient, on ne bloque pas (opérations anciennes).
 * - Annulable : écriture inverse, le lettrage est retiré et la dette revient.
 */
@Injectable()
export class AccountingSettlementsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
    private readonly closing: AccountingClosingService,
    private readonly outflows: AccountingOutflowsService,
  ) {}

  private get m() {
    return this.dataSource.manager;
  }

  /**
   * Soldes des vendeurs, partenaires (4672) et chauffeurs (4671) jusqu'à une date, par devise (montants dans la devise).
   * DUE_TO : Favor lui doit · DUE_FROM : il doit à Favor. `due` est toujours positif.
   */
  private async dues(
    ledgerId: string,
    to: string,
    opts: { thirdPartyIds?: string[]; search?: string; currency?: string; accounts?: string[]; position?: Position } = {},
    m: EntityManager = this.m,
  ) {
    const accounts = opts.accounts?.length ? opts.accounts : [...SETTLEMENT_KINDS.VENDORS, ...SETTLEMENT_KINDS.DRIVERS];
    const params: any[] = [to, await this.core.cumulativeStart(ledgerId, to, m), ledgerId, ...accounts];
    let where = `t.ledgerId = ? AND t.accountNumber IN (${accounts.map(() => '?').join(',')})`;
    if (opts.thirdPartyIds?.length) ((where += ` AND t.id IN (${opts.thirdPartyIds.map(() => '?').join(',')})`), params.push(...opts.thirdPartyIds));
    if (opts.search) ((where += ' AND (t.name LIKE ? OR t.code LIKE ?)'), params.push(`%${opts.search}%`, `%${opts.search}%`));
    let having = opts.position === 'DUE_TO' ? 'due > 0.004' : opts.position === 'DUE_FROM' ? 'due < -0.004' : 'ABS(due) > 0.004';
    if (opts.currency) ((having += ' AND x.currency = ?'), params.push(String(opts.currency).toUpperCase()));
    const rows: any[] = await m.query(
      `SELECT t.id, t.code, t.name, t.type, t.accountNumber, t.countryId, x.currency,
              SUM(x.currencyCredit - x.currencyDebit) due, SUM(x.credit - x.debit) dueBase, DATE_FORMAT(MAX(x.entryDate), '%Y-%m-%d') lastMovement
         FROM acc_third_parties t
         JOIN (SELECT l.thirdPartyId, l.accountNumber, l.currency, l.currencyDebit, l.currencyCredit, l.debit, l.credit, e.entryDate
                 FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
                WHERE e.entryDate <= ? AND e.entryDate >= ? AND ${COUNTED}) x
           ON x.thirdPartyId = t.id AND x.accountNumber = t.accountNumber
        WHERE ${where}
        GROUP BY t.id, t.code, t.name, t.type, t.accountNumber, t.countryId, x.currency
       HAVING ${having}
        ORDER BY t.name, x.currency`,
      params,
    );
    return rows.map((r) => ({
      thirdPartyId: r.id as string,
      code: r.code as string,
      name: r.name as string,
      type: r.type as string,
      accountNumber: r.accountNumber as string,
      countryId: (r.countryId ?? null) as string | null,
      currency: String(r.currency).toUpperCase(),
      position: (Number(r.due) > 0 ? 'DUE_TO' : 'DUE_FROM') as Position,
      due: round2(Math.abs(Number(r.due))),
      dueBase: round2(Math.abs(Number(r.dueBase))),
      lastMovement: r.lastMovement as string,
    }));
  }

  /** Détail de ce qui est dû à un vendeur dans une devise : par branche, pays, ville et activité (montants devise et devise de tenue) */
  private async details(ledgerId: string, thirdPartyId: string, accountNumber: string, currency: string, to: string, m: EntityManager) {
    const rows: any[] = await m.query(
      `SELECT l.branchId, l.countryId, l.cityId, l.activity,
              ROUND(SUM(l.currencyCredit - l.currencyDebit), 2) cur, ROUND(SUM(l.credit - l.debit), 2) base
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND l.thirdPartyId = ? AND l.accountNumber = ? AND l.currency = ?
          AND e.entryDate <= ? AND e.entryDate >= ? AND ${COUNTED}
        GROUP BY l.branchId, l.countryId, l.cityId, l.activity
       HAVING ABS(cur) >= 0.01
        ORDER BY l.branchId, l.countryId, l.cityId, l.activity`,
      [ledgerId, thirdPartyId, accountNumber, currency, to, await this.core.cumulativeStart(ledgerId, to, m)],
    );
    return rows.map((r) => ({ branchId: r.branchId ?? null, countryId: r.countryId ?? null, cityId: r.cityId ?? null, activity: r.activity ?? null, cur: Number(r.cur), base: Number(r.base) }));
  }

  /** Caisse d'un détail : celle de sa branche (dans la devise), sinon la caisse principale */
  private async cashFor(ledgerId: string, branchId: string | null, currency: string, m: EntityManager) {
    if (branchId) {
      try {
        return (await this.core.branchCashAccount(ledgerId, branchId, m, currency)).number;
      } catch {
        /* branche supprimée : caisse principale */
      }
    }
    return (await this.core.ensureSubAccount(ledgerId, '571', 'BRANCH', 'MAIN', 'Caisse principale', m, currency)).number;
  }

  /** 📋 Tiers à régulariser jusqu'à la date limite, par devise : ?kind=VENDORS|DRIVERS &position=DUE_TO|DUE_FROM */
  async candidates(q: SettlementCandidatesQueryDto) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const to = q.to || accToday();
    if (to > accToday()) throw new BadRequestException('La date limite ne peut pas être dans le futur.');
    const data = await this.dues(ledger.id, to, { search: q.search, currency: q.currency, accounts: q.kind ? SETTLEMENT_KINDS[q.kind] : undefined, position: q.position });
    const totals = new Map<string, { position: Position; currency: string; due: number }>();
    data.forEach((r) => {
      const k = `${r.position}|${r.currency}`;
      const t = totals.get(k) ?? { position: r.position, currency: r.currency, due: 0 };
      t.due = round2(t.due + r.due);
      totals.set(k, t);
    });
    return { to, baseCurrency: ledger.baseCurrency, data, totals: [...totals.values()] };
  }

  /** ✅ Marquer comme payé : une écriture par vendeur et par devise */
  async create(dto: CreateSettlementsDto, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    const today = accToday();
    const to = dto.to;
    const paymentDate = dto.paymentDate || to;
    if (to > today) throw new BadRequestException('La date limite ne peut pas être dans le futur.');
    if (paymentDate > today) throw new BadRequestException('La date du paiement ne peut pas être dans le futur.');
    const treasuryType = dto.treasuryType || AccOutflowTreasury.CASH;
    if (treasuryType !== AccOutflowTreasury.CASH && !dto.provider) throw new BadRequestException(treasuryType === AccOutflowTreasury.BANK ? 'Précisez la banque.' : "Précisez l'opérateur Mobile Money.");

    // Regroupe par vendeur + devise (deux lignes pour le même vendeur dans la même devise s'additionnent)
    const wanted = new Map<string, { thirdPartyId: string; currency: string; amountC: number }>();
    for (const it of dto.items) {
      const currency = String(it.currency).toUpperCase();
      const k = `${it.thirdPartyId}|${currency}`;
      const w = wanted.get(k) ?? { thirdPartyId: it.thirdPartyId, currency, amountC: 0 };
      w.amountC += cents(it.amount);
      wanted.set(k, w);
    }
    const dues = await this.dues(ledger.id, to, { thirdPartyIds: [...new Set([...wanted.values()].map((w) => w.thirdPartyId))] });
    const dueMap = new Map(dues.map((d) => [`${d.thirdPartyId}|${d.currency}`, d]));
    for (const [k, w] of wanted) {
      const d = dueMap.get(k);
      if (!d) throw new BadRequestException(`Rien à régulariser en ${w.currency} pour ce tiers jusqu'au ${to} (ou ce n'est pas un vendeur, un partenaire ou un chauffeur).`);
      if (w.amountC > cents(d.due))
        throw new BadRequestException(
          `${d.name} : ${round2(w.amountC / 100)} ${w.currency} dépasse ${d.position === 'DUE_TO' ? 'ce que Favor lui doit' : "ce qu'il doit à Favor"} jusqu'au ${to} (${d.due} ${w.currency}).`,
        );
    }

    // ⚠️ Caisse insuffisante : avertissement seulement
    const warnings: string[] = [];
    const tre = { ledgerId: ledger.id, treasuryType, provider: dto.provider ?? null, branchId: dto.branchId ?? null, countryId: dto.countryId ?? null };
    const tc = await this.outflows.treasuryCurrencies(tre, this.m);
    const perCur = new Map<string, number>();
    // Seuls les paiements (Favor lui doit) font sortir de l'argent ; un encaissement en fait entrer
    wanted.forEach((w, k) => perCur.set(w.currency, (perCur.get(w.currency) ?? 0) + (dueMap.get(k)!.position === 'DUE_TO' ? w.amountC : -w.amountC)));
    perCur.forEach((c, cur) => {
      const bal = tc.balances[cur] ?? 0;
      if (c > 0 && c > cents(bal)) warnings.push(`${tc.label} n'a que ${bal} ${cur} dans la comptabilité, pour ${round2(c / 100)} ${cur} régularisés : son solde deviendra négatif.`);
    });

    await this.core.seedChart(ledger.id);
    const batchId = randomUUID();
    const noteFor = (p: Position) => (dto.note || (p === 'DUE_TO' ? 'Paiement manuel hors système' : 'Encaissement manuel hors système')).trim();
    const created = await this.dataSource.transaction(async (m) => {
      const out: Array<{ entryId: string; number: string | null; thirdPartyId: string; name: string; position: Position; currency: string; amount: number }> = [];
      for (const [k, w] of wanted) {
        const d = dueMap.get(k)!;
        const amount = round2(w.amountC / 100);
        const id = randomUUID();
        const pay = d.position === 'DUE_TO';
        const note = noteFor(d.position);
        // 🧩 Paiement complet depuis la caisse, sans branche imposée : chaque détail du dû (branche, pays, ville, activité)
        //    est remis à zéro avec ses propres dimensions, et sort de la caisse de sa branche (sinon de la caisse principale).
        //    Montants repris à l'identique (devise et devise de tenue) : aucun écart de change.
        // Sinon (paiement partiel, banque, Mobile Money ou branche choisie) : une ligne vendeur et une ligne trésorerie.
        let lines: any[];
        let journalCode = 'OD';
        if (w.amountC === cents(d.due) && treasuryType === AccOutflowTreasury.CASH && !dto.branchId) {
          lines = [];
          for (const g of await this.details(ledger.id, d.thirdPartyId, d.accountNumber, w.currency, to, m)) {
            const cash = await this.cashFor(ledger.id, g.branchId, w.currency, m);
            const rate = g.cur ? Math.abs(g.base / g.cur) : 1;
            const dims = { branchId: g.branchId, countryId: g.countryId, cityId: g.cityId, activity: g.activity };
            const amt = Math.abs(g.cur);
            const pos = g.cur > 0;
            lines.push(
              { accountNumber: d.accountNumber, thirdPartyId: d.thirdPartyId, [pos ? 'debit' : 'credit']: amt, currency: w.currency, exchangeRate: rate, label: note.slice(0, 255), ...dims },
              { accountNumber: cash, [pos ? 'credit' : 'debit']: amt, currency: w.currency, exchangeRate: rate, label: `${TREASURY_LABEL[treasuryType]} · ${d.name}`.slice(0, 255), ...dims },
            );
          }
        } else {
          const t = await this.outflows.treasuryAccount({ ...tre, currency: w.currency } as any, m);
          const dims = { branchId: dto.branchId ?? null, countryId: d.countryId ?? dto.countryId ?? null };
          // Paiement : Débit tiers / Crédit trésorerie · Encaissement : Débit trésorerie / Crédit tiers
          lines = [
            { accountNumber: d.accountNumber, thirdPartyId: d.thirdPartyId, [pay ? 'debit' : 'credit']: amount, currency: w.currency, label: note.slice(0, 255), ...dims },
            { accountNumber: t.accountNumber, [pay ? 'credit' : 'debit']: amount, currency: w.currency, label: `${TREASURY_LABEL[treasuryType]} · ${d.name}`.slice(0, 255), ...dims },
          ];
        }
        const { entry } = await this.core.postEntry(
          {
            ledgerId: ledger.id,
            journalCode,
            entryDate: paymentDate,
            label: `Régularisation ${pay ? 'paiement' : 'encaissement'} manuel · ${d.name} · dû jusqu'au ${to}`.slice(0, 255),
            reference: `REG-${batchId.slice(0, 8).toUpperCase()}`,
            origin: AccEntryOrigin.MANUAL,
            sourceType: SOURCE,
            sourceId: id,
            sourceKey: `${SOURCE}:${id}`,
            lines,
          },
          user,
          { validate: true, manager: m },
        );
        if (entry.status !== AccEntryStatus.VALIDATED) {
          throw new BadRequestException(entry.pendingReason ? `${d.name} : ${entry.pendingReason}` : `${d.name} : écriture impossible.`);
        }
        out.push({ entryId: entry.id, number: (entry as any).number ?? null, thirdPartyId: d.thirdPartyId, name: d.name, position: d.position, currency: w.currency, amount });
      }
      await this.core.audit(ledger.id, 'SETTLE', 'THIRD_PARTY', null, user, { batchId, to, paymentDate, treasuryType, provider: dto.provider ?? null, branchId: dto.branchId ?? null, items: out }, m);
      return out;
    });

    // 🔗 Lettrage automatique de chaque vendeur (dans chaque devise) ; un paiement partiel reste non lettré
    for (const tpId of new Set(created.map((c) => c.thirdPartyId))) {
      try {
        await this.closing.autoLetter({ ledgerId: ledger.id, thirdPartyId: tpId }, user);
      } catch {
        /* le lettrage se refait à la main si besoin */
      }
    }
    const totals: Record<string, { position: Position; currency: string; amount: number }> = {};
    created.forEach((c) => {
      const k = `${c.position}|${c.currency}`;
      totals[k] = { position: c.position, currency: c.currency, amount: round2((totals[k]?.amount ?? 0) + c.amount) };
    });
    return {
      message: `${created.length} régularisation(s) enregistrée(s).`,
      warnings,
      data: created,
      totals: Object.values(totals),
    };
  }

  /** 📜 Régularisations enregistrées (avec leur annulation éventuelle) */
  async list(q: SettlementsQueryDto) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const page = q.page || 1;
    const limit = q.limit || 50;
    const params: any[] = [ledger.id, SOURCE];
    const w2: string[] = [];
    if (q.thirdPartyId) (w2.push('l.thirdPartyId = ?'), params.push(q.thirdPartyId));
    if (q.from) (w2.push('e.entryDate >= ?'), params.push(q.from));
    if (q.to) (w2.push('e.entryDate <= ?'), params.push(q.to));
    // Une ligne par écriture : le script SQL peut avoir plusieurs lignes 4672 (une par branche / pays / ville / activité)
    const sql = `FROM acc_entries e
                   JOIN acc_entry_lines l ON l.entryId = e.id AND l.thirdPartyId IS NOT NULL
                   JOIN acc_third_parties t ON t.id = l.thirdPartyId
                  WHERE e.ledgerId = ? AND e.sourceType = ?${w2.length ? ' AND ' + w2.join(' AND ') : ''}`;
    const [c] = await this.m.query(`SELECT COUNT(DISTINCT e.id) n ${sql}`, params);
    const rows: any[] = await this.m.query(
      `SELECT e.id entryId, e.number, e.reference, DATE_FORMAT(e.entryDate, '%Y-%m-%d') paymentDate, e.label, e.status, e.createdAt,
              l.thirdPartyId, t.name, t.code, l.currency, SUM(l.currencyDebit - l.currencyCredit) amount, COUNT(*) details
         ${sql}
        GROUP BY e.id, e.number, e.reference, e.entryDate, e.label, e.status, e.createdAt, l.thirdPartyId, t.name, t.code, l.currency
        ORDER BY e.entryDate DESC, e.createdAt DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, (page - 1) * limit],
    );
    return {
      data: rows.map((r) => ({
        entryId: r.entryId,
        number: r.number,
        reference: r.reference,
        paymentDate: r.paymentDate,
        label: r.label,
        thirdPartyId: r.thirdPartyId,
        name: r.name,
        code: r.code,
        currency: r.currency,
        amount: round2(Number(r.amount)),
        details: Number(r.details),
        cancelled: r.status === AccEntryStatus.REVERSED,
        createdAt: r.createdAt,
      })),
      total: Number(c?.n || 0),
      page,
      limit,
    };
  }

  /** ↩️ Annuler une régularisation : lettrage retiré, écriture inverse à la même date (ou aujourd'hui si la période est clôturée) */
  async cancel(entryId: string, reason: string, user: U) {
    const r = (reason || '').trim();
    if (!r) throw new BadRequestException("Indiquez le motif de l'annulation.");
    return this.dataSource.transaction(async (m) => {
      const original = await m.findOne(AccEntryEntity, { where: { id: entryId } });
      if (!original || original.sourceType !== SOURCE) throw new NotFoundException('Régularisation introuvable.');
      if (original.status !== AccEntryStatus.VALIDATED) throw new BadRequestException('Cette régularisation est déjà annulée.');
      const lines = await m.find(AccEntryLineEntity, { where: { entryId: original.id }, order: { lineNo: 'ASC' } });
      // Le lettrage qui inclut ce paiement est retiré : les montants dus redeviennent ouverts
      const codes = [...new Set(lines.map((l) => l.letteringCode).filter(Boolean))] as string[];
      if (codes.length) await m.update(AccEntryLineEntity, { ledgerId: original.ledgerId, letteringCode: In(codes) }, { letteringCode: null, letteredAt: null });
      const od: any = original.entryDate;
      let cancelDate =
        od instanceof Date
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lubumbashi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(od)
          : String(od).slice(0, 10);
      try {
        await this.core.openPeriodFor(original.ledgerId, cancelDate, m);
      } catch {
        cancelDate = accToday();
      }
      const { entry } = await this.core.postEntry(
        {
          ledgerId: original.ledgerId,
          journalCode: original.journalCode,
          entryDate: cancelDate,
          label: `Annulation régularisation : ${r}`.slice(0, 255),
          reference: original.reference ?? null,
          origin: AccEntryOrigin.REVERSAL,
          sourceType: SOURCE_CANCEL,
          sourceId: original.sourceId ?? original.id,
          sourceKey: `${SOURCE_CANCEL}:${original.id}`,
          reversalOfId: original.id,
          lines: lines.map((l) => ({
            accountNumber: l.accountNumber,
            thirdPartyId: l.thirdPartyId ?? null,
            debit: Number(l.currencyCredit) || null,
            credit: Number(l.currencyDebit) || null,
            currency: l.currency,
            exchangeRate: Number(l.exchangeRate) || null,
            label: l.label ?? null,
            branchId: l.branchId ?? null,
            countryId: l.countryId ?? null,
            activity: l.activity ?? null,
          })),
        },
        user,
        { validate: true, manager: m },
      );
      await m.update(AccEntryEntity, original.id, { status: AccEntryStatus.REVERSED, reversedById: entry.id });
      await this.core.audit(original.ledgerId, 'CANCEL', 'SETTLEMENT', original.id, user, { reason: r, entryId: entry.id, unlettered: codes }, m);
      return { message: 'Régularisation annulée : la somme est de nouveau due au vendeur.', data: { entryId: original.id, cancelEntryId: entry.id } };
    });
  }
}
