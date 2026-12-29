import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  AccAuditLogEntity,
  AccCountrySettingEntity,
  AccExchangeRateEntity,
  AccLedgerEntity,
  AccTaxRateEntity,
} from './entities/acc-settings.entity';
import {
  AccAccountEntity,
  AccFiscalYearEntity,
  AccJournalEntity,
  AccPeriodEntity,
  AccThirdPartyEntity,
} from './entities/acc-structure.entity';
import { AccEntryEntity, AccEntryLineEntity } from './entities/acc-entry.entity';
import { AccEntryOrigin, AccEntryStatus, AccPeriodStatus, AccThirdPartyType } from './accounting.enums';
import {
  AUTO_PARENTS,
  DEFAULT_JOURNALS,
  SYSCOHADA_CHART,
  THIRD_PARTY_ACCOUNT,
  THIRD_PARTY_PREFIX,
  accountTypeOf,
} from './accounting-chart';

export const ACC_TZ = 'Africa/Lubumbashi';

/** Date du jour à Goma (YYYY-MM-DD) */
export function accToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ACC_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const cents = (n: number) => Math.round(Number(n) * 100);
/** 💱 Écart de change maximal accepté dans une écriture à plusieurs devises (au-delà : erreur de saisie probable) */
export const MAX_FX_GAP_PCT = 1;

export interface AccUserRef {
  id?: string;
  fullName?: string;
}

export interface PostLineInput {
  accountNumber: string;
  thirdPartyId?: string | null;
  label?: string | null;
  /** Montant dans la devise de la ligne */
  debit?: number | null;
  credit?: number | null;
  currency?: string | null;
  /** 1 devise = taux × devise de tenue ; sinon pris dans les taux du jour */
  exchangeRate?: number | null;
  countryId?: string | null;
  branchId?: string | null;
  /** 📍 Ville (commandes : ville de livraison du client) */
  cityId?: string | null;
  activity?: string | null;
}

export interface PostEntryInput {
  ledgerId?: string | null;
  journalCode: string;
  entryDate?: string | null;
  label: string;
  reference?: string | null;
  origin?: AccEntryOrigin;
  sourceType?: string | null;
  sourceId?: string | null;
  sourceKey?: string | null;
  reversalOfId?: string | null;
  lines: PostLineInput[];
}

export interface PostOptions {
  /** Valider tout de suite (sinon brouillon) */
  validate?: boolean;
  /** Écritures automatiques : taux manquant → en attente au lieu d'une erreur */
  allowPending?: boolean;
  /** Mettre l'écriture en attente avec ce motif (paramétrage manquant) */
  forcePendingReason?: string | null;
  /** Clôture d'exercice : écrire sur une période déjà clôturée */
  skipPeriodCheck?: boolean;
  manager?: EntityManager;
}

/**
 * 📒 Cœur de la comptabilité : dossiers, plan, périodes, taux, sous-comptes et tiers automatiques,
 * moteur de comptabilisation (écritures équilibrées, multi-devises, numérotation, anti-doublon).
 */
@Injectable()
export class AccountingCoreService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AccountingCoreService.name);

  constructor(private readonly dataSource: DataSource) {}

  async onApplicationBootstrap() {
    // Paramétrage automatique au démarrage (sans bloquer si les tables n'existent pas encore)
    setTimeout(() => {
      this.ensureSetup().catch((e) => this.logger.warn(`Comptabilité non initialisée : ${e?.message}`));
    }, 5000);
  }

  // ───────────────────────── Audit ─────────────────────────
  async audit(ledgerId: string | null, action: string, objectType: string, objectId: string | null, user?: AccUserRef | null, details?: any, manager?: EntityManager) {
    try {
      const m = manager ?? this.dataSource.manager;
      await m.insert(AccAuditLogEntity, {
        ledgerId,
        action,
        objectType,
        objectId,
        userId: user?.id ?? null,
        userName: user?.fullName ?? (user ? null : 'Système'),
        details: details ?? null,
      });
    } catch (e) {
      this.logger.warn(`audit: ${e?.message}`);
    }
  }

  // ───────────────────────── Paramétrage dynamique ─────────────────────────
  /** Crée ce qui manque : dossier par défaut, plan, journaux, pays, exercice en cours. Idempotent. */
  async ensureSetup(): Promise<{ ledgerId: string; accountsAdded: number; journalsAdded: number; countries: any; fiscalYear: string }> {
    let ledger = await this.dataSource.manager.findOne(AccLedgerEntity, { where: { isDefault: true } });
    if (!ledger) {
      ledger = await this.dataSource.manager.findOne(AccLedgerEntity, { where: { code: 'PRINCIPAL' } });
      if (!ledger) {
        try {
          await this.dataSource.manager.insert(AccLedgerEntity, {
            code: 'PRINCIPAL',
            name: 'Comptabilité',
            baseCurrency: (process.env.ACC_BASE_CURRENCY || 'USD').toUpperCase(),
            isDefault: true,
            active: true,
          });
        } catch {}
        ledger = await this.dataSource.manager.findOneOrFail(AccLedgerEntity, { where: { code: 'PRINCIPAL' } });
      }
      if (!ledger.isDefault) await this.dataSource.manager.update(AccLedgerEntity, ledger.id, { isDefault: true });
      await this.audit(ledger.id, 'SETUP', 'LEDGER', ledger.id, null, { name: ledger.name });
    }
    const accountsAdded = await this.seedChart(ledger.id);
    const journalsAdded = await this.seedJournals(ledger.id);
    const countries = await this.syncCountries();
    const year = Number(accToday().slice(0, 4));
    await this.ensureFiscalYear(ledger.id, year);
    return { ledgerId: ledger.id, accountsAdded, journalsAdded, countries, fiscalYear: String(year) };
  }

  /** Ajoute les comptes du plan qui manquent dans un dossier */
  async seedChart(ledgerId: string, manager?: EntityManager): Promise<number> {
    const m = manager ?? this.dataSource.manager;
    const existing = new Set((await m.find(AccAccountEntity, { where: { ledgerId }, select: ['number'] })).map((a) => a.number));
    const numbers = SYSCOHADA_CHART.map((c) => c[0]);
    const rows = SYSCOHADA_CHART.filter(([n]) => !existing.has(n)).map(([number, label, flag]) => ({
      ledgerId,
      number,
      label,
      accountClass: Number(number[0]),
      type: accountTypeOf(number),
      parentNumber: this.parentOf(number, numbers),
      requiresThirdParty: flag === 'T',
      isSystem: true,
      active: true,
    }));
    if (rows.length) await m.createQueryBuilder().insert().into(AccAccountEntity).values(rows).orIgnore().execute();
    return rows.length;
  }

  private parentOf(number: string, known: string[]): string | null {
    for (let len = number.length - 1; len >= 2; len--) {
      const p = number.slice(0, len);
      if (known.includes(p)) return p;
    }
    return null;
  }

  async seedJournals(ledgerId: string, manager?: EntityManager): Promise<number> {
    const m = manager ?? this.dataSource.manager;
    const existing = new Set((await m.find(AccJournalEntity, { where: { ledgerId }, select: ['code'] })).map((j) => j.code));
    const rows = DEFAULT_JOURNALS.filter(([c]) => !existing.has(c)).map(([code, label, type]) => ({ ledgerId, code, label, type, isSystem: true, active: true }));
    if (rows.length) await m.createQueryBuilder().insert().into(AccJournalEntity).values(rows).orIgnore().execute();
    return rows.length;
  }

  /** Chaque pays du système reçoit ses réglages comptables (rattaché au dossier par défaut). */
  async syncCountries(): Promise<{ total: number; added: number }> {
    const ledger = await this.getDefaultLedger();
    const countries: Array<{ id: string; name: string }> = await this.dataSource.query('SELECT id, name FROM countries');
    const settings = await this.dataSource.manager.find(AccCountrySettingEntity);
    const byCountry = new Map(settings.map((s) => [s.countryId, s]));
    let added = 0;
    for (const c of countries) {
      const s = byCountry.get(c.id);
      if (!s) {
        await this.dataSource.manager
          .createQueryBuilder()
          .insert()
          .into(AccCountrySettingEntity)
          .values({ countryId: c.id, countryName: c.name, ledgerId: ledger.id, active: true })
          .orIgnore()
          .execute();
        added++;
      } else if (s.countryName !== c.name) {
        await this.dataSource.manager.update(AccCountrySettingEntity, s.id, { countryName: c.name });
      }
    }
    return { total: countries.length, added };
  }

  async getDefaultLedger(): Promise<AccLedgerEntity> {
    const l = await this.dataSource.manager.findOne(AccLedgerEntity, { where: { isDefault: true } });
    if (l) return l;
    await this.ensureSetup();
    return this.dataSource.manager.findOneOrFail(AccLedgerEntity, { where: { isDefault: true } });
  }

  async getLedger(id?: string | null, manager?: EntityManager): Promise<AccLedgerEntity> {
    if (!id) return this.getDefaultLedger();
    const l = await (manager ?? this.dataSource.manager).findOne(AccLedgerEntity, { where: { id } });
    if (!l) throw new NotFoundException('Dossier comptable introuvable.');
    return l;
  }

  /** Dossier d'un pays (un pays nouveau est ajouté automatiquement au dossier par défaut) */
  async ledgerIdForCountry(countryId?: string | null): Promise<string> {
    if (!countryId) return (await this.getDefaultLedger()).id;
    let s = await this.dataSource.manager.findOne(AccCountrySettingEntity, { where: { countryId } });
    if (!s) {
      await this.syncCountries();
      s = await this.dataSource.manager.findOne(AccCountrySettingEntity, { where: { countryId } });
    }
    return s?.ledgerId ?? (await this.getDefaultLedger()).id;
  }

  // ───────────────────────── Exercices et périodes ─────────────────────────
  async ensureFiscalYear(ledgerId: string, year: number, manager?: EntityManager): Promise<AccFiscalYearEntity> {
    const m = manager ?? this.dataSource.manager;
    const code = String(year);
    let fy = await m.findOne(AccFiscalYearEntity, { where: { ledgerId, code } });
    if (!fy) {
      await m
        .createQueryBuilder()
        .insert()
        .into(AccFiscalYearEntity)
        .values({ ledgerId, code, startDate: `${year}-01-01`, endDate: `${year}-12-31`, status: AccPeriodStatus.OPEN })
        .orIgnore()
        .execute();
      fy = await m.findOneOrFail(AccFiscalYearEntity, { where: { ledgerId, code } });
    }
    const periods = await m.find(AccPeriodEntity, { where: { ledgerId, year }, select: ['month'] });
    const have = new Set(periods.map((p) => p.month));
    const rows: any[] = [];
    for (let month = 1; month <= 12; month++) {
      if (have.has(month)) continue;
      const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const mm = String(month).padStart(2, '0');
      rows.push({ ledgerId, fiscalYearId: fy.id, year, month, startDate: `${year}-${mm}-01`, endDate: `${year}-${mm}-${last}`, status: AccPeriodStatus.OPEN });
    }
    if (rows.length) await m.createQueryBuilder().insert().into(AccPeriodEntity).values(rows).orIgnore().execute();
    return fy;
  }

  /** Période ouverte qui contient la date (créée si l'exercice n'existe pas encore) */
  async openPeriodFor(ledgerId: string, date: string, manager?: EntityManager): Promise<AccPeriodEntity> {
    const m = manager ?? this.dataSource.manager;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Date invalide (format AAAA-MM-JJ).');
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7));
    let p = await m.findOne(AccPeriodEntity, { where: { ledgerId, year, month } });
    if (!p) {
      const fy = await this.ensureFiscalYear(ledgerId, year, m);
      if (fy.status === AccPeriodStatus.CLOSED) throw new BadRequestException(`L'exercice ${year} est clôturé.`);
      p = await m.findOneOrFail(AccPeriodEntity, { where: { ledgerId, year, month } });
    }
    if (p.status === AccPeriodStatus.CLOSED) throw new BadRequestException(`La période ${String(month).padStart(2, '0')}/${year} est clôturée : passez l'écriture sur une période ouverte.`);
    const fy = await m.findOne(AccFiscalYearEntity, { where: { id: p.fiscalYearId } });
    if (fy?.status === AccPeriodStatus.CLOSED) throw new BadRequestException(`L'exercice ${year} est clôturé.`);
    return p;
  }

  /** Période d'une date, même clôturée (usage interne : clôture d'exercice) */
  async anyPeriodFor(ledgerId: string, date: string, manager?: EntityManager): Promise<AccPeriodEntity> {
    const m = manager ?? this.dataSource.manager;
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7));
    let p = await m.findOne(AccPeriodEntity, { where: { ledgerId, year, month } });
    if (!p) {
      await this.ensureFiscalYear(ledgerId, year, m);
      p = await m.findOneOrFail(AccPeriodEntity, { where: { ledgerId, year, month } });
    }
    return p;
  }

  /**
   * Début des cumuls à une date : les à-nouveaux du dernier exercice clôturé reprennent déjà
   * les soldes antérieurs, on ne remonte donc pas avant eux.
   */
  async cumulativeStart(ledgerId: string, date: string, manager?: EntityManager): Promise<string> {
    const [r] = await (manager ?? this.dataSource.manager).query(
      `SELECT DATE_FORMAT(MAX(entryDate), '%Y-%m-%d') d FROM acc_entries WHERE ledgerId = ? AND sourceType = 'OPENING' AND status IN ('VALIDATED','REVERSED') AND entryDate <= ?`,
      [ledgerId, date],
    );
    return r?.d ? String(r.d) : '1900-01-01';
  }

  // ───────────────────────── Taux ─────────────────────────
  /** Taux : 1 currency = rate × base. Taux comptable daté, sinon taux du système (exchange_rates). */
  async getRate(currency: string, base: string, date: string, manager?: EntityManager): Promise<{ rate: number; source: string } | null> {
    const cur = currency.toUpperCase();
    const b = base.toUpperCase();
    if (cur === b) return { rate: 1, source: 'SAME' };
    const m = manager ?? this.dataSource.manager;
    const direct = await m
      .createQueryBuilder(AccExchangeRateEntity, 'r')
      .where('r.currency = :cur AND r.baseCurrency = :b AND r.rateDate <= :d', { cur, b, d: date })
      .orderBy('r.rateDate', 'DESC')
      .getOne();
    if (direct && Number(direct.rate) > 0) return { rate: Number(direct.rate), source: `ACC:${direct.rateDate}` };
    const inverse = await m
      .createQueryBuilder(AccExchangeRateEntity, 'r')
      .where('r.currency = :b AND r.baseCurrency = :cur AND r.rateDate <= :d', { cur, b, d: date })
      .orderBy('r.rateDate', 'DESC')
      .getOne();
    if (inverse && Number(inverse.rate) > 0) return { rate: 1 / Number(inverse.rate), source: `ACC:${inverse.rateDate}` };
    // Taux du système (1 baseCurrency = value currency)
    try {
      const rows: Array<{ baseCurrency: string; currency: string; value: string }> = await m.query(
        `SELECT baseCurrency, currency, value FROM exchange_rates
          WHERE (deleted = 0 OR deleted IS NULL) AND (status = 1 OR status IS NULL)
            AND ((baseCurrency = ? AND currency = ?) OR (baseCurrency = ? AND currency = ?))
          ORDER BY updatedAt DESC LIMIT 2`,
        [b, cur, cur, b],
      );
      for (const r of rows) {
        const v = Number(r.value);
        if (!(v > 0)) continue;
        if (r.baseCurrency === b && r.currency === cur) return { rate: 1 / v, source: 'SYSTEM' };
        if (r.baseCurrency === cur && r.currency === b) return { rate: v, source: 'SYSTEM' };
      }
    } catch {}
    return null;
  }

  /** Taux de TVA d'un pays à une date (null si non paramétré) */
  async vatRate(countryId: string, date: string, code = 'TVA', manager?: EntityManager): Promise<number | null> {
    const r = await (manager ?? this.dataSource.manager)
      .createQueryBuilder(AccTaxRateEntity, 't')
      .where('t.countryId = :countryId AND t.code = :code AND t.active = 1 AND t.validFrom <= :d', { countryId, code, d: date })
      .andWhere('(t.validTo IS NULL OR t.validTo >= :d)', { d: date })
      .orderBy('t.validFrom', 'DESC')
      .getOne();
    return r ? Number(r.rate) : null;
  }

  // ───────────────────────── Comptes et tiers automatiques ─────────────────────────
  async findAccount(ledgerId: string, number: string, manager?: EntityManager) {
    return (manager ?? this.dataSource.manager).findOne(AccAccountEntity, { where: { ledgerId, number } });
  }

  /**
   * Sous-compte rattaché à un objet du système (caisse d'une branche, TVA d'un pays, opérateur…).
   * Créé automatiquement : parent + numéro à 3 chiffres (571001, 4431001…).
   */
  async ensureSubAccount(ledgerId: string, parentNumber: string, refType: string, refId: string, label: string, manager?: EntityManager, currency?: string | null): Promise<AccAccountEntity> {
    const m = manager ?? this.dataSource.manager;
    // 💱 Un sous-compte par devise : la clé et le libellé portent la devise (ex. « Caisse Goma CDF »)
    const cur = currency ? String(currency).toUpperCase().slice(0, 10) : null;
    if (cur) {
      refId = `${refId.slice(0, 64 - cur.length - 1)}@${cur}`;
      label = `${label} ${cur}`;
    }
    const found = await m.findOne(AccAccountEntity, { where: { ledgerId, parentNumber, refType, refId } });
    if (found) return found;
    const parent = await this.findAccount(ledgerId, parentNumber, m);
    if (!parent) throw new BadRequestException(`Compte ${parentNumber} absent du plan comptable.`);
    for (let attempt = 0; attempt < 5; attempt++) {
      const last = await m
        .createQueryBuilder(AccAccountEntity, 'a')
        .where('a.ledgerId = :ledgerId AND a.parentNumber = :p AND LENGTH(a.number) = :len AND a.number LIKE :like', {
          ledgerId,
          p: parentNumber,
          len: parentNumber.length + 3,
          like: `${parentNumber}%`,
        })
        .orderBy('a.number', 'DESC')
        .getOne();
      const seq = (last ? Number(last.number.slice(parentNumber.length)) : 0) + 1 + attempt;
      if (seq > 999) throw new BadRequestException(`Plus de sous-comptes disponibles sous ${parentNumber}.`);
      const number = parentNumber + String(seq).padStart(3, '0');
      try {
        await m.insert(AccAccountEntity, {
          ledgerId,
          number,
          label: label.slice(0, 200),
          accountClass: parent.accountClass,
          type: parent.type,
          parentNumber,
          requiresThirdParty: parent.requiresThirdParty,
          refType,
          refId,
          currency: cur,
          isSystem: false,
          active: true,
        });
        await this.audit(ledgerId, 'AUTO_CREATE', 'ACCOUNT', null, null, { number, label, refType, refId }, m);
        return m.findOneOrFail(AccAccountEntity, { where: { ledgerId, number } });
      } catch (e) {
        const again = await m.findOne(AccAccountEntity, { where: { ledgerId, parentNumber, refType, refId } });
        if (again) return again;
        if (!String(e?.code ?? e?.message).includes('DUP')) throw e;
      }
    }
    throw new BadRequestException('Création du sous-compte impossible, réessayez.');
  }

  /** Caisse d'une branche (571xxx) */
  async branchCashAccount(ledgerId: string, branchId: string, manager?: EntityManager, currency?: string | null) {
    const m = manager ?? this.dataSource.manager;
    const [b] = await m.query(
      `SELECT b.name AS name, c.name AS city FROM branches b LEFT JOIN cities c ON c.id = b.cityId WHERE b.id = ? LIMIT 1`,
      [branchId],
    );
    if (!b) throw new NotFoundException('Branche introuvable.');
    return this.ensureSubAccount(ledgerId, AUTO_PARENTS.BRANCH_CASH, 'BRANCH', branchId, `Caisse ${b.name}${b.city && !String(b.name).includes(b.city) ? ' (' + b.city + ')' : ''}`, m, currency);
  }

  /** Sous-compte TVA d'un pays (4431xxx collectée, 4452xxx récupérable) */
  async countryVatAccount(ledgerId: string, countryId: string, kind: 'COLLECTED' | 'DEDUCTIBLE', manager?: EntityManager) {
    const m = manager ?? this.dataSource.manager;
    const [c] = await m.query('SELECT name FROM countries WHERE id = ? LIMIT 1', [countryId]);
    if (!c) throw new NotFoundException('Pays introuvable.');
    const parent = kind === 'COLLECTED' ? AUTO_PARENTS.VAT_COLLECTED : AUTO_PARENTS.VAT_DEDUCTIBLE;
    const label = kind === 'COLLECTED' ? `TVA facturée ${c.name}` : `TVA récupérable ${c.name}`;
    return this.ensureSubAccount(ledgerId, parent, 'COUNTRY', countryId, label, m);
  }

  /** Sous-compte d'un opérateur Mobile Money, d'une banque ou du portefeuille FPay */
  async providerAccount(ledgerId: string, kind: 'MOBILE_MONEY' | 'BANK' | 'FPAY' | 'CARD' | 'TO_CHECK', provider: string, countryCode?: string | null, manager?: EntityManager, currency?: string | null) {
    const parent = { MOBILE_MONEY: AUTO_PARENTS.MOBILE_MONEY, BANK: AUTO_PARENTS.BANK, FPAY: AUTO_PARENTS.FPAY, CARD: AUTO_PARENTS.CARD, TO_CHECK: AUTO_PARENTS.TO_CHECK }[kind];
    const key = `${kind}:${(provider || 'DEFAULT').toUpperCase()}${countryCode ? ':' + countryCode.toUpperCase() : ''}`.slice(0, 64);
    const name = { MOBILE_MONEY: 'Mobile Money', BANK: 'Banque', FPAY: 'FPay', CARD: 'Paiements par carte', TO_CHECK: 'Encaissements à vérifier' }[kind];
    const label = `${name} ${kind === 'CARD' || kind === 'TO_CHECK' ? '' : provider || ''}${countryCode ? ' ' + countryCode.toUpperCase() : ''}`.replace(/\s+/g, ' ').trim();
    return this.ensureSubAccount(ledgerId, parent, 'PROVIDER', key, label, manager, currency);
  }

  /**
   * 💱 Sépare les anciens comptes de trésorerie qui mélangent plusieurs devises :
   * chaque ligne passe sur le sous-compte de sa devise (ex. Caisse Goma → Caisse Goma USD et Caisse Goma CDF).
   * L'ancien compte, vide, est désactivé. Sans effet une fois fait.
   */
  async splitTreasuryByCurrency(ledgerId: string): Promise<{ accounts: number; lines: number }> {
    const olds = await this.dataSource.manager
      .createQueryBuilder(AccAccountEntity, 'a')
      .where("a.ledgerId = :l AND a.accountClass = 5 AND a.refType IS NOT NULL AND a.currency IS NULL AND a.active = 1 AND a.refId NOT LIKE '%@%'", { l: ledgerId })
      .getMany();
    let accounts = 0;
    let lines = 0;
    for (const old of olds) {
      await this.dataSource.transaction(async (m) => {
        const curs: Array<{ currency: string }> = await m.query('SELECT DISTINCT currency FROM acc_entry_lines WHERE accountId = ?', [old.id]);
        for (const { currency } of curs) {
          const sub = await this.ensureSubAccount(ledgerId, old.parentNumber!, old.refType!, old.refId!, old.label, m, currency);
          const r: any = await m.query('UPDATE acc_entry_lines SET accountId = ?, accountNumber = ? WHERE accountId = ? AND currency = ?', [sub.id, sub.number, old.id, currency]);
          lines += Number(r?.affectedRows ?? 0);
        }
        const [{ n }] = await m.query('SELECT COUNT(*) n FROM acc_entry_lines WHERE accountId = ?', [old.id]);
        if (Number(n) === 0) {
          await m.update(AccAccountEntity, old.id, { active: false, label: `${old.label} (ancien, séparé par devise)`.slice(0, 200) });
          accounts++;
          await this.audit(ledgerId, 'SPLIT_CURRENCY', 'ACCOUNT', old.id, null, { number: old.number, currencies: curs.map((c) => c.currency) }, m);
        }
      });
    }
    return { accounts, lines };
  }

  /** Tiers lié au système (créé à sa première opération) */
  async ensureThirdParty(
    ledgerId: string,
    input: { type: AccThirdPartyType; refType?: string | null; refId?: string | null; name: string; phone?: string | null; email?: string | null; countryId?: string | null; accountNumber?: string | null },
    manager?: EntityManager,
  ): Promise<AccThirdPartyEntity> {
    const m = manager ?? this.dataSource.manager;
    if (input.refType && input.refId) {
      const f = await m.findOne(AccThirdPartyEntity, { where: { ledgerId, type: input.type, refType: input.refType, refId: input.refId } });
      if (f) return f;
    }
    const accountNumber = input.accountNumber || THIRD_PARTY_ACCOUNT[input.type] || '4678';
    if (!(await this.findAccount(ledgerId, accountNumber, m))) throw new BadRequestException(`Compte ${accountNumber} absent du plan comptable.`);
    const prefix = THIRD_PARTY_PREFIX[input.type] || 'DIV';
    for (let attempt = 0; attempt < 5; attempt++) {
      const last = await m
        .createQueryBuilder(AccThirdPartyEntity, 't')
        .where('t.ledgerId = :ledgerId AND t.code LIKE :like', { ledgerId, like: `${prefix}-%` })
        .orderBy('LENGTH(t.code)', 'DESC')
        .addOrderBy('t.code', 'DESC')
        .getOne();
      const seq = (last ? Number(last.code.split('-')[1]) || 0 : 0) + 1 + attempt;
      const code = `${prefix}-${String(seq).padStart(6, '0')}`;
      try {
        await m.insert(AccThirdPartyEntity, {
          ledgerId,
          code,
          type: input.type,
          name: (input.name || code).slice(0, 200),
          accountNumber,
          refType: input.refType ?? null,
          refId: input.refId ?? null,
          phone: input.phone ?? null,
          email: input.email ?? null,
          countryId: input.countryId ?? null,
          active: true,
        });
        return m.findOneOrFail(AccThirdPartyEntity, { where: { ledgerId, code } });
      } catch (e) {
        if (input.refType && input.refId) {
          const again = await m.findOne(AccThirdPartyEntity, { where: { ledgerId, type: input.type, refType: input.refType, refId: input.refId } });
          if (again) return again;
        }
        if (!String(e?.code ?? e?.message).includes('DUP')) throw e;
      }
    }
    throw new BadRequestException('Création du tiers impossible, réessayez.');
  }

  // ───────────────────────── Moteur de comptabilisation ─────────────────────────
  /**
   * Enregistre une écriture équilibrée.
   * - Chaque ligne garde sa devise, son montant et le taux ; le montant est converti dans la devise de tenue.
   * - Une même devise : débit = crédit obligatoire. Devises différentes : l'écart va en 676 / 776.
   * - sourceKey : une même opération du système n'est comptabilisée qu'une fois.
   */
  async postEntry(input: PostEntryInput, user: AccUserRef | null, opts: PostOptions = {}): Promise<{ entry: AccEntryEntity; lines: AccEntryLineEntity[]; duplicate: boolean }> {
    const run = async (m: EntityManager) => {
      if (input.sourceKey) {
        const dup = await m.findOne(AccEntryEntity, { where: { sourceKey: input.sourceKey } });
        if (dup) return { entry: dup, lines: await m.find(AccEntryLineEntity, { where: { entryId: dup.id }, order: { lineNo: 'ASC' } }), duplicate: true };
      }
      const ledger = await this.getLedger(input.ledgerId, m);
      if (!ledger.active) throw new BadRequestException('Ce dossier comptable est désactivé.');
      const journal = await m.findOne(AccJournalEntity, { where: { ledgerId: ledger.id, code: (input.journalCode || '').toUpperCase() } });
      if (!journal || !journal.active) throw new BadRequestException(`Journal ${input.journalCode} introuvable ou désactivé.`);
      const entryDate = input.entryDate || accToday();
      const period = opts.skipPeriodCheck ? await this.anyPeriodFor(ledger.id, entryDate, m) : await this.openPeriodFor(ledger.id, entryDate, m);
      if (!input.label?.trim()) throw new BadRequestException("Indiquez le libellé de l'écriture.");

      const prepared = await this.prepareLines(ledger, entryDate, input.lines, !!opts.allowPending, m, !!opts.skipPeriodCheck);
      if (opts.forcePendingReason) prepared.pendingReason = opts.forcePendingReason.slice(0, 255);
      const status = prepared.pendingReason
        ? AccEntryStatus.PENDING
        : opts.validate
          ? AccEntryStatus.VALIDATED
          : AccEntryStatus.DRAFT;

      const entry = m.create(AccEntryEntity, {
        ledgerId: ledger.id,
        journalId: journal.id,
        journalCode: journal.code,
        periodId: period.id,
        entryDate,
        label: input.label.trim().slice(0, 255),
        reference: input.reference?.slice(0, 120) ?? null,
        status: AccEntryStatus.DRAFT,
        origin: input.origin ?? AccEntryOrigin.MANUAL,
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        sourceKey: input.sourceKey ?? null,
        pendingReason: prepared.pendingReason,
        reversalOfId: input.reversalOfId ?? null,
        totalDebit: prepared.totalDebit,
        totalCredit: prepared.totalCredit,
        baseCurrency: ledger.baseCurrency,
        createdById: user?.id ?? null,
      });
      const saved = await m.save(AccEntryEntity, entry);
      const lines = prepared.lines.map((l, i) => m.create(AccEntryLineEntity, { ...l, entryId: saved.id, ledgerId: ledger.id, lineNo: i + 1 }));
      await m.save(AccEntryLineEntity, lines);
      if (status === AccEntryStatus.VALIDATED) await this.assignNumberAndValidate(saved, user, m);
      else if (status === AccEntryStatus.PENDING) await m.update(AccEntryEntity, saved.id, { status: AccEntryStatus.PENDING });
      await this.audit(ledger.id, 'CREATE', 'ENTRY', saved.id, user, { journal: journal.code, label: saved.label, total: prepared.totalDebit, status, origin: saved.origin }, m);
      const fresh = await m.findOneOrFail(AccEntryEntity, { where: { id: saved.id } });
      return { entry: fresh, lines: await m.find(AccEntryLineEntity, { where: { entryId: saved.id }, order: { lineNo: 'ASC' } }), duplicate: false };
    };
    if (opts.manager) return run(opts.manager);
    return this.dataSource.transaction(run);
  }

  /** Contrôle et conversion des lignes */
  async prepareLines(ledger: AccLedgerEntity, entryDate: string, input: PostLineInput[], allowPending: boolean, m: EntityManager, relaxed = false) {
    if (!Array.isArray(input) || input.length < 2) throw new BadRequestException('Une écriture a au moins deux lignes.');
    if (input.length > 500 && !relaxed) throw new BadRequestException('Trop de lignes (500 au maximum).');
    const base = ledger.baseCurrency.toUpperCase();
    const numbers = [...new Set(input.map((l) => String(l.accountNumber || '').trim()))];
    const accounts = await m.find(AccAccountEntity, { where: { ledgerId: ledger.id, number: In(numbers) } });
    const accByNumber = new Map(accounts.map((a) => [a.number, a]));
    const parents = await m.find(AccAccountEntity, { where: { ledgerId: ledger.id, parentNumber: In(numbers), active: true }, select: ['parentNumber', 'number'] });
    const hasChildren = new Set(parents.map((p) => p.parentNumber));
    const tpIds = [...new Set(input.map((l) => l.thirdPartyId).filter(Boolean))] as string[];
    const tps = tpIds.length ? await m.find(AccThirdPartyEntity, { where: { id: In(tpIds), ledgerId: ledger.id } }) : [];
    const tpById = new Map(tps.map((t) => [t.id, t]));
    const branchIds = [...new Set(input.map((l) => l.branchId).filter(Boolean))] as string[];
    const branchCountry = new Map<string, string | null>();
    if (branchIds.length) {
      const rows: Array<{ id: string; countryId: string | null }> = await m.query(
        `SELECT id, countryId FROM branches WHERE id IN (${branchIds.map(() => '?').join(',')})`,
        branchIds,
      );
      rows.forEach((r) => branchCountry.set(r.id, r.countryId));
      for (const id of branchIds) if (!branchCountry.has(id)) throw new BadRequestException(`Branche ${id} introuvable.`);
    }
    const countryLedger = new Map<string, string>();
    const settings = await m.find(AccCountrySettingEntity);
    settings.forEach((s) => countryLedger.set(s.countryId, s.ledgerId));

    const rateCache = new Map<string, number | null>();
    let pendingReason: string | null = null;
    const out: Array<Partial<AccEntryLineEntity>> = [];
    const currencies = new Set<string>();
    const curSum = new Map<string, number>(); // cents par devise (débit - crédit)

    for (const [i, l] of input.entries()) {
      const n = i + 1;
      const number = String(l.accountNumber || '').trim();
      const acc = accByNumber.get(number);
      if (!acc) throw new BadRequestException(`Ligne ${n} : compte ${number} introuvable.`);
      if (!acc.active && !relaxed) throw new BadRequestException(`Ligne ${n} : le compte ${number} est désactivé.`);
      if (number.length < 3) throw new BadRequestException(`Ligne ${n} : ${number} est un compte principal, utilisez un compte à 3 chiffres ou plus.`);
      if (hasChildren.has(number) && !relaxed) throw new BadRequestException(`Ligne ${n} : le compte ${number} a des sous-comptes, utilisez un sous-compte.`);
      let tp: AccThirdPartyEntity | undefined;
      if (l.thirdPartyId) {
        tp = tpById.get(l.thirdPartyId);
        if (!tp) throw new BadRequestException(`Ligne ${n} : tiers introuvable dans ce dossier.`);
      }
      if (acc.requiresThirdParty && !tp && !relaxed) throw new BadRequestException(`Ligne ${n} : le compte ${number} demande un tiers.`);
      const debit = Number(l.debit || 0);
      const credit = Number(l.credit || 0);
      if (!(debit >= 0) || !(credit >= 0) || (debit > 0) === (credit > 0)) throw new BadRequestException(`Ligne ${n} : indiquez soit un débit, soit un crédit (positif).`);
      const currency = String(l.currency || base).toUpperCase().slice(0, 10);
      currencies.add(currency);
      let rate: number | null = l.exchangeRate && Number(l.exchangeRate) > 0 ? Number(l.exchangeRate) : null;
      if (rate === null) {
        if (!rateCache.has(currency)) rateCache.set(currency, (await this.getRate(currency, base, entryDate, m))?.rate ?? null);
        rate = rateCache.get(currency) ?? null;
      }
      if (rate === null) {
        if (!allowPending) throw new BadRequestException(`Ligne ${n} : aucun taux de change ${currency} → ${base} au ${entryDate}. Ajoutez le taux.`);
        pendingReason = `Taux de change ${currency} → ${base} manquant au ${entryDate}`;
      }
      const countryId = l.countryId || (l.branchId ? branchCountry.get(l.branchId) : null) || tp?.countryId || null;
      if (countryId && countryLedger.has(countryId) && countryLedger.get(countryId) !== ledger.id) {
        throw new BadRequestException(`Ligne ${n} : ce pays est rattaché à un autre dossier comptable.`);
      }
      curSum.set(currency, (curSum.get(currency) || 0) + cents(debit) - cents(credit));
      out.push({
        accountId: acc.id,
        accountNumber: acc.number,
        thirdPartyId: tp?.id ?? null,
        label: l.label?.slice(0, 255) ?? null,
        currency,
        currencyDebit: round2(debit),
        currencyCredit: round2(credit),
        exchangeRate: rate ?? 0,
        debit: rate === null ? 0 : round2(debit * rate),
        credit: rate === null ? 0 : round2(credit * rate),
        countryId,
        branchId: l.branchId ?? null,
        cityId: l.cityId ?? null,
        activity: l.activity?.slice(0, 40) ?? null,
      });
    }

    if (currencies.size === 1) {
      const [cur] = [...currencies];
      if (curSum.get(cur) !== 0) {
        const d = (curSum.get(cur) || 0) / 100;
        throw new BadRequestException(`Écriture déséquilibrée : écart de ${Math.abs(d).toFixed(2)} ${cur} entre le débit et le crédit.`);
      }
    }

    if (!pendingReason) {
      let diff = cents(out.reduce((s, l) => s + Number(l.debit), 0)) - cents(out.reduce((s, l) => s + Number(l.credit), 0));
      if (diff !== 0) {
        if (currencies.size === 1) {
          // Arrondi de conversion : corrige la plus grande ligne du côté le plus faible
          const side = diff > 0 ? 'credit' : 'debit';
          const target = out.filter((l) => Number(l[side]) > 0).sort((a, b) => Number(b[side]) - Number(a[side]))[0];
          (target as any)[side] = round2(Number(target[side]) + Math.abs(diff) / 100);
        } else {
          // Devises différentes : écart de change, limité à MAX_FX_GAP_PCT % du montant de l'écriture
          const totalD = cents(out.reduce((s, l) => s + Number(l.debit), 0));
          const totalC = cents(out.reduce((s, l) => s + Number(l.credit), 0));
          const ref = Math.max(totalD, totalC);
          if (!relaxed && ref > 0 && (Math.abs(diff) * 100) / ref > MAX_FX_GAP_PCT) {
            throw new BadRequestException(
              `Écart de change trop grand : ${(Math.abs(diff) / 100).toFixed(2)} ${base} (${((Math.abs(diff) * 100) / ref).toFixed(2)} %, maximum ${MAX_FX_GAP_PCT} %). Vérifiez les devises et les montants des lignes.`,
            );
          }
          const fx = await this.findAccount(ledger.id, diff > 0 ? AUTO_PARENTS.FX_GAIN : AUTO_PARENTS.FX_LOSS, m);
          if (!fx) throw new BadRequestException('Comptes 676 / 776 absents du plan.');
          out.push({
            accountId: fx.id,
            accountNumber: fx.number,
            thirdPartyId: null,
            label: diff > 0 ? 'Gain de change' : 'Perte de change',
            currency: base,
            currencyDebit: diff < 0 ? Math.abs(diff) / 100 : 0,
            currencyCredit: diff > 0 ? diff / 100 : 0,
            exchangeRate: 1,
            debit: diff < 0 ? Math.abs(diff) / 100 : 0,
            credit: diff > 0 ? diff / 100 : 0,
            countryId: out[0].countryId ?? null,
            branchId: out[0].branchId ?? null,
            activity: out[0].activity ?? null,
          });
        }
        diff = 0;
      }
    }
    const totalDebit = round2(out.reduce((s, l) => s + Number(l.debit), 0));
    const totalCredit = round2(out.reduce((s, l) => s + Number(l.credit), 0));
    return { lines: out, totalDebit, totalCredit, pendingReason };
  }

  /** Numéro définitif (JOURNAL-AAAAMM-00001) et validation */
  async assignNumberAndValidate(entry: AccEntryEntity, user: AccUserRef | null, m: EntityManager) {
    await m.query('SELECT id FROM acc_journals WHERE id = ? FOR UPDATE', [entry.journalId]);
    const prefix = `${entry.journalCode}-${entry.entryDate.slice(0, 4)}${entry.entryDate.slice(5, 7)}-`;
    const [last] = await m.query(
      `SELECT number FROM acc_entries WHERE ledgerId = ? AND number LIKE ? ORDER BY number DESC LIMIT 1`,
      [entry.ledgerId, `${prefix}%`],
    );
    const seq = (last?.number ? Number(String(last.number).slice(prefix.length)) : 0) + 1;
    const number = prefix + String(seq).padStart(5, '0');
    await m.update(AccEntryEntity, entry.id, {
      number,
      status: AccEntryStatus.VALIDATED,
      pendingReason: null,
      validatedById: user?.id ?? null,
      validatedAt: new Date(),
    });
    return number;
  }
}
