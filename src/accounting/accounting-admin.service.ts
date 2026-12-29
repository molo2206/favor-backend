import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { FilesService } from 'src/files/files.service';
import { UserRole } from 'src/users/enum/user-role-enum';
import { AccountingCoreService, accToday, AccUserRef, round2 } from './accounting-core.service';
import {
  AccAuditLogEntity,
  AccCountrySettingEntity,
  AccExchangeRateEntity,
  AccLedgerEntity,
  AccTaxRateEntity,
} from './entities/acc-settings.entity';
import { AccAccountEntity, AccFiscalYearEntity, AccJournalEntity, AccPeriodEntity, AccThirdPartyEntity } from './entities/acc-structure.entity';
import { AccAttachmentEntity, AccEntryEntity, AccEntryLineEntity } from './entities/acc-entry.entity';
import { AccEntryOrigin, AccEntryStatus, AccPeriodStatus } from './accounting.enums';
import { accountTypeOf } from './accounting-chart';
import {
  CreateAccountDto,
  CreateEntryDto,
  CreateExchangeRateDto,
  CreateJournalDto,
  CreateLedgerDto,
  CreateTaxRateDto,
  CreateThirdPartyDto,
  EntriesQueryDto,
  OpenFiscalYearDto,
  ReverseEntryDto,
  UpdateAccountDto,
  UpdateCountrySettingDto,
  UpdateEntryDto,
  UpdateJournalDto,
  UpdateLedgerDto,
  UpdateTaxRateDto,
  UpdateThirdPartyDto,
} from './dto/accounting.dto';

type U = AccUserRef & { role?: string };

const EDITABLE = [AccEntryStatus.DRAFT, AccEntryStatus.PENDING];

/** 📒 Gestion de la comptabilité par Help : paramétrage, saisie, validation, annulation */
@Injectable()
export class AccountingAdminService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
    private readonly files: FilesService,
  ) {}

  private get m() {
    return this.dataSource.manager;
  }

  // ═════════════════════ Paramétrage ═════════════════════
  async setup(user: U) {
    const r = await this.core.ensureSetup();
    await this.core.audit(r.ledgerId, 'SYNC', 'SETUP', null, user, r);
    return { message: 'Comptabilité à jour.', data: r };
  }

  async listLedgers() {
    const ledgers = await this.m.find(AccLedgerEntity, { order: { isDefault: 'DESC', createdAt: 'ASC' } });
    const counts: Array<{ ledgerId: string; n: string }> = await this.m.query('SELECT ledgerId, COUNT(*) n FROM acc_country_settings GROUP BY ledgerId');
    return { data: ledgers.map((l) => ({ ...l, countries: Number(counts.find((c) => c.ledgerId === l.id)?.n || 0) })) };
  }

  async createLedger(dto: CreateLedgerDto, user: U) {
    const code = dto.code.toUpperCase();
    if (await this.m.findOne(AccLedgerEntity, { where: { code } })) throw new BadRequestException('Ce code de dossier existe déjà.');
    await this.m.insert(AccLedgerEntity, {
      code,
      name: dto.name,
      baseCurrency: (dto.baseCurrency || 'USD').toUpperCase(),
      startDate: dto.startDate ?? null,
      isDefault: false,
      active: true,
    });
    const l = await this.m.findOneOrFail(AccLedgerEntity, { where: { code } });
    await this.core.seedChart(l.id);
    await this.core.seedJournals(l.id);
    await this.core.ensureFiscalYear(l.id, Number(accToday().slice(0, 4)));
    await this.core.audit(l.id, 'CREATE', 'LEDGER', l.id, user, dto);
    return { message: 'Dossier créé avec son plan comptable et ses journaux.', data: l };
  }

  async updateLedger(id: string, dto: UpdateLedgerDto, user: U) {
    const l = await this.core.getLedger(id);
    const patch: Partial<AccLedgerEntity> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.startDate !== undefined) patch.startDate = dto.startDate;
    if (dto.active !== undefined) {
      if (!dto.active && l.isDefault) throw new BadRequestException('Le dossier par défaut ne peut pas être désactivé.');
      patch.active = dto.active;
    }
    if (dto.defaultCountryId !== undefined) {
      const [c] = await this.m.query('SELECT id FROM countries WHERE id = ? LIMIT 1', [dto.defaultCountryId]);
      if (!c) throw new NotFoundException('Pays introuvable.');
      patch.defaultCountryId = dto.defaultCountryId;
    }
    if (dto.platformCompanyIds !== undefined) {
      if (dto.platformCompanyIds.length) {
        const rows = await this.m.query(`SELECT id FROM company WHERE id IN (${dto.platformCompanyIds.map(() => '?').join(',')})`, dto.platformCompanyIds);
        if (rows.length !== new Set(dto.platformCompanyIds).size) throw new NotFoundException('Une entreprise est introuvable.');
      }
      patch.platformCompanyIds = dto.platformCompanyIds;
    }
    if (dto.autoPosting !== undefined) {
      if (dto.autoPosting && !(dto.startDate || l.startDate)) throw new BadRequestException('Indiquez la date de départ (startDate) : les paiements antérieurs ne seront pas comptabilisés automatiquement.');
      patch.autoPosting = dto.autoPosting;
    }
    if (dto.baseCurrency && dto.baseCurrency.toUpperCase() !== l.baseCurrency) {
      const n = await this.m.count(AccEntryEntity, { where: { ledgerId: id } });
      if (n > 0) throw new BadRequestException('La devise de tenue ne peut plus changer : le dossier a déjà des écritures.');
      patch.baseCurrency = dto.baseCurrency.toUpperCase();
    }
    await this.dataSource.transaction(async (m) => {
      if (dto.isDefault === true && !l.isDefault) {
        await m.update(AccLedgerEntity, { isDefault: true }, { isDefault: false });
        patch.isDefault = true;
        patch.active = true;
      }
      if (Object.keys(patch).length) await m.update(AccLedgerEntity, id, patch);
    });
    await this.core.audit(id, 'UPDATE', 'LEDGER', id, user, dto);
    return { message: 'Dossier mis à jour.', data: await this.m.findOneOrFail(AccLedgerEntity, { where: { id } }) };
  }

  async listCountries() {
    await this.core.syncCountries();
    const today = accToday();
    const rows = await this.m.query(
      `SELECT s.id, s.countryId, COALESCE(c.name COLLATE utf8mb4_unicode_ci, s.countryName) AS countryName, c.code COLLATE utf8mb4_unicode_ci AS countryCode, s.ledgerId, l.name AS ledgerName,
              s.localCurrency, s.active,
              (SELECT t.rate FROM acc_tax_rates t WHERE t.countryId = s.countryId AND t.code = 'TVA' AND t.active = 1
                  AND t.validFrom <= ? AND (t.validTo IS NULL OR t.validTo >= ?) ORDER BY t.validFrom DESC LIMIT 1) AS vatRate,
              (SELECT COUNT(*) FROM branches b WHERE b.countryId COLLATE utf8mb4_unicode_ci = s.countryId COLLATE utf8mb4_unicode_ci AND (b.deleted = 0 OR b.deleted IS NULL)) AS branches
         FROM acc_country_settings s
         LEFT JOIN countries c ON c.id COLLATE utf8mb4_unicode_ci = s.countryId COLLATE utf8mb4_unicode_ci
         LEFT JOIN acc_ledgers l ON l.id = s.ledgerId
        ORDER BY countryName`,
      [today, today],
    );
    return {
      data: rows.map((r: any) => ({
        ...r,
        active: !!Number(r.active),
        vatRate: r.vatRate === null ? null : Number(r.vatRate),
        branches: Number(r.branches),
        warning: r.vatRate === null ? 'Taux de TVA non paramétré' : null,
      })),
    };
  }

  async updateCountry(countryId: string, dto: UpdateCountrySettingDto, user: U) {
    await this.core.syncCountries();
    const s = await this.m.findOne(AccCountrySettingEntity, { where: { countryId } });
    if (!s) throw new NotFoundException('Pays introuvable.');
    const patch: Partial<AccCountrySettingEntity> = {};
    if (dto.ledgerId && dto.ledgerId !== s.ledgerId) {
      const l = await this.core.getLedger(dto.ledgerId);
      if (!l.active) throw new BadRequestException('Ce dossier est désactivé.');
      patch.ledgerId = l.id;
    }
    if (dto.localCurrency !== undefined) patch.localCurrency = dto.localCurrency.toUpperCase();
    if (dto.active !== undefined) patch.active = dto.active;
    if (Object.keys(patch).length) await this.m.update(AccCountrySettingEntity, s.id, patch);
    await this.core.audit(patch.ledgerId ?? s.ledgerId, 'UPDATE', 'COUNTRY', countryId, user, { ...dto, previousLedgerId: s.ledgerId });
    return { message: patch.ledgerId ? 'Pays rattaché au nouveau dossier pour les prochaines écritures.' : 'Pays mis à jour.', data: await this.m.findOne(AccCountrySettingEntity, { where: { id: s.id } }) };
  }

  // ═════════════════════ Plan comptable ═════════════════════
  async listAccounts(q: { ledgerId?: string; search?: string; accountClass?: number; prefix?: string; active?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const qb = this.m.createQueryBuilder(AccAccountEntity, 'a').where('a.ledgerId = :l', { l: ledger.id });
    if (q.accountClass) qb.andWhere('a.accountClass = :c', { c: Number(q.accountClass) });
    if (q.prefix) qb.andWhere('a.number LIKE :p', { p: `${q.prefix}%` });
    if (q.active === 'true' || q.active === 'false') qb.andWhere('a.active = :ac', { ac: q.active === 'true' });
    if (q.search) qb.andWhere('(a.number LIKE :s OR a.label LIKE :s)', { s: `%${q.search}%` });
    const rows = await qb.orderBy('a.number', 'ASC').getMany();
    const parents = new Set(rows.map((r) => r.parentNumber).filter(Boolean));
    // 💱 Solde de chaque compte dans chaque devise (écritures validées), et converti dans la devise de tenue
    const bal: Array<{ accountId: string; currency: string; s: string; b: string }> = rows.length
      ? await this.m.query(
          `SELECT l.accountId, l.currency, SUM(l.currencyDebit - l.currencyCredit) s, SUM(l.debit - l.credit) b
             FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
            WHERE l.ledgerId = ? AND e.status IN ('VALIDATED','REVERSED')
            GROUP BY l.accountId, l.currency`,
          [ledger.id],
        )
      : [];
    const byAcc = new Map<string, Array<{ currency: string; balance: number; balanceBase: number }>>();
    for (const r of bal) {
      const list = byAcc.get(r.accountId) ?? [];
      list.push({ currency: r.currency, balance: Math.round(Number(r.s) * 100) / 100, balanceBase: Math.round(Number(r.b) * 100) / 100 });
      byAcc.set(r.accountId, list);
    }
    return {
      baseCurrency: ledger.baseCurrency,
      data: rows.map((r) => {
        const balances = (byAcc.get(r.id) ?? []).filter((x) => x.balance !== 0 || x.balanceBase !== 0);
        return {
          ...r,
          currency: r.currency ?? null,
          currencyLabel: r.currency ?? 'Toutes les devises',
          balances,
          balanceBase: Math.round(balances.reduce((t, x) => t + x.balanceBase, 0) * 100) / 100,
          hasChildren: parents.has(r.number),
          postable: r.number.length >= 3 && !parents.has(r.number),
        };
      }),
    };
  }

  async createAccount(dto: CreateAccountDto, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    if (await this.core.findAccount(ledger.id, dto.number)) throw new BadRequestException('Ce numéro de compte existe déjà.');
    let parent: AccAccountEntity | null = null;
    for (let len = dto.number.length - 1; len >= 1 && !parent; len--) parent = await this.core.findAccount(ledger.id, dto.number.slice(0, len));
    if (!parent) throw new BadRequestException('Le numéro doit commencer par un compte du plan (ex. 6053 → 6053001).');
    await this.m.insert(AccAccountEntity, {
      ledgerId: ledger.id,
      number: dto.number,
      label: dto.label,
      accountClass: Number(dto.number[0]),
      type: accountTypeOf(dto.number),
      parentNumber: parent.number,
      requiresThirdParty: dto.requiresThirdParty ?? parent.requiresThirdParty,
      isSystem: false,
      active: true,
    });
    const used = await this.m.count(AccEntryLineEntity, { where: { ledgerId: ledger.id, accountNumber: parent.number } });
    await this.core.audit(ledger.id, 'CREATE', 'ACCOUNT', null, user, dto);
    return {
      message: used
        ? `Compte créé. Le compte ${parent.number} a déjà des écritures : les prochaines devront utiliser ses sous-comptes.`
        : 'Compte créé.',
      data: await this.core.findAccount(ledger.id, dto.number),
    };
  }

  async updateAccount(id: string, dto: UpdateAccountDto, user: U) {
    const a = await this.m.findOne(AccAccountEntity, { where: { id } });
    if (!a) throw new NotFoundException('Compte introuvable.');
    if (dto.active === false && a.isSystem) throw new BadRequestException('Un compte du plan livré ne peut pas être désactivé.');
    const patch: Partial<AccAccountEntity> = {};
    if (dto.label !== undefined) patch.label = dto.label;
    if (dto.requiresThirdParty !== undefined) patch.requiresThirdParty = dto.requiresThirdParty;
    if (dto.active !== undefined) patch.active = dto.active;
    if (Object.keys(patch).length) await this.m.update(AccAccountEntity, id, patch);
    await this.core.audit(a.ledgerId, 'UPDATE', 'ACCOUNT', id, user, { number: a.number, ...dto });
    return { message: 'Compte mis à jour.', data: await this.m.findOne(AccAccountEntity, { where: { id } }) };
  }

  // ═════════════════════ Journaux ═════════════════════
  async listJournals(ledgerId?: string) {
    const ledger = await this.core.getLedger(ledgerId);
    return { data: await this.m.find(AccJournalEntity, { where: { ledgerId: ledger.id }, order: { code: 'ASC' } }) };
  }

  async createJournal(dto: CreateJournalDto, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    const code = dto.code.toUpperCase();
    if (await this.m.findOne(AccJournalEntity, { where: { ledgerId: ledger.id, code } })) throw new BadRequestException('Ce code de journal existe déjà.');
    await this.m.insert(AccJournalEntity, { ledgerId: ledger.id, code, label: dto.label, type: dto.type, isSystem: false, active: true });
    await this.core.audit(ledger.id, 'CREATE', 'JOURNAL', null, user, dto);
    return { message: 'Journal créé.', data: await this.m.findOne(AccJournalEntity, { where: { ledgerId: ledger.id, code } }) };
  }

  async updateJournal(id: string, dto: UpdateJournalDto, user: U) {
    const j = await this.m.findOne(AccJournalEntity, { where: { id } });
    if (!j) throw new NotFoundException('Journal introuvable.');
    if (dto.active === false && j.isSystem) throw new BadRequestException('Un journal livré ne peut pas être désactivé.');
    await this.m.update(AccJournalEntity, id, { ...(dto.label !== undefined && { label: dto.label }), ...(dto.active !== undefined && { active: dto.active }) });
    await this.core.audit(j.ledgerId, 'UPDATE', 'JOURNAL', id, user, dto);
    return { message: 'Journal mis à jour.', data: await this.m.findOne(AccJournalEntity, { where: { id } }) };
  }

  // ═════════════════════ Tiers ═════════════════════
  async listThirdParties(q: { ledgerId?: string; type?: string; search?: string; page?: number; limit?: number }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
    const qb = this.m.createQueryBuilder(AccThirdPartyEntity, 't').where('t.ledgerId = :l', { l: ledger.id });
    if (q.type) qb.andWhere('t.type = :type', { type: q.type });
    if (q.search) qb.andWhere('(t.name LIKE :s OR t.code LIKE :s OR t.phone LIKE :s)', { s: `%${q.search}%` });
    const [items, total] = await qb.orderBy('t.name', 'ASC').skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data: items, total, page, limit };
  }

  async createThirdParty(dto: CreateThirdPartyDto, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    if (dto.refType && dto.refId) {
      const table = dto.refType === 'USER' ? 'users' : 'companies';
      const [row] = await this.m.query(`SELECT id FROM ${table} WHERE id = ? LIMIT 1`, [dto.refId]);
      if (!row) throw new NotFoundException(dto.refType === 'USER' ? 'Utilisateur introuvable.' : 'Entreprise introuvable.');
    } else if (dto.refType || dto.refId) throw new BadRequestException('Indiquez refType et refId ensemble.');
    if (dto.accountNumber) {
      const a = await this.core.findAccount(ledger.id, dto.accountNumber);
      if (!a || a.accountClass !== 4) throw new BadRequestException('Le compte collectif doit être un compte de tiers (classe 4).');
    }
    const t = await this.core.ensureThirdParty(ledger.id, {
      type: dto.type,
      refType: dto.refType,
      refId: dto.refId,
      name: dto.name,
      phone: dto.phone,
      email: dto.email,
      countryId: dto.countryId,
      accountNumber: dto.accountNumber,
    });
    if (dto.taxNumber) await this.m.update(AccThirdPartyEntity, t.id, { taxNumber: dto.taxNumber });
    await this.core.audit(ledger.id, 'CREATE', 'THIRD_PARTY', t.id, user, dto);
    return { message: 'Tiers enregistré.', data: await this.m.findOne(AccThirdPartyEntity, { where: { id: t.id } }) };
  }

  async updateThirdParty(id: string, dto: UpdateThirdPartyDto, user: U) {
    const t = await this.m.findOne(AccThirdPartyEntity, { where: { id } });
    if (!t) throw new NotFoundException('Tiers introuvable.');
    const patch: any = {};
    for (const k of ['name', 'phone', 'email', 'countryId', 'taxNumber', 'active'] as const) if (dto[k] !== undefined) patch[k] = dto[k];
    if (Object.keys(patch).length) await this.m.update(AccThirdPartyEntity, id, patch);
    await this.core.audit(t.ledgerId, 'UPDATE', 'THIRD_PARTY', id, user, dto);
    return { message: 'Tiers mis à jour.', data: await this.m.findOne(AccThirdPartyEntity, { where: { id } }) };
  }

  // ═════════════════════ TVA ═════════════════════
  async listTaxRates(countryId?: string) {
    const qb = this.m.createQueryBuilder(AccTaxRateEntity, 't');
    if (countryId) qb.where('t.countryId = :c', { c: countryId });
    const rows = await qb.orderBy('t.countryId').addOrderBy('t.code').addOrderBy('t.validFrom', 'DESC').getMany();
    const names = new Map((await this.m.find(AccCountrySettingEntity)).map((s) => [s.countryId, s.countryName]));
    return { data: rows.map((r) => ({ ...r, countryName: names.get(r.countryId) ?? null })) };
  }

  async createTaxRate(dto: CreateTaxRateDto, user: U) {
    const [c] = await this.m.query('SELECT id, name FROM countries WHERE id = ? LIMIT 1', [dto.countryId]);
    if (!c) throw new NotFoundException('Pays introuvable.');
    const code = (dto.code || 'TVA').toUpperCase();
    if (dto.validTo && dto.validTo < dto.validFrom) throw new BadRequestException('La date de fin est avant la date de début.');
    if (await this.m.findOne(AccTaxRateEntity, { where: { countryId: dto.countryId, code, validFrom: dto.validFrom } })) {
      throw new BadRequestException('Un taux existe déjà pour ce pays à cette date.');
    }
    await this.dataSource.transaction(async (m) => {
      // Le taux précédent sans fin s'arrête la veille du nouveau
      const prev = await m
        .createQueryBuilder(AccTaxRateEntity, 't')
        .where('t.countryId = :c AND t.code = :code AND t.validFrom < :d AND t.validTo IS NULL', { c: dto.countryId, code, d: dto.validFrom })
        .getMany();
      const d = new Date(`${dto.validFrom}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      for (const p of prev) await m.update(AccTaxRateEntity, p.id, { validTo: d.toISOString().slice(0, 10) });
      await m.insert(AccTaxRateEntity, {
        countryId: dto.countryId,
        code,
        label: dto.label ?? `${code} ${c.name}`,
        rate: dto.rate,
        validFrom: dto.validFrom,
        validTo: dto.validTo ?? null,
        active: true,
      });
    });
    await this.core.audit(null, 'CREATE', 'TAX_RATE', dto.countryId, user, dto);
    return { message: `Taux de ${code} de ${dto.rate} % enregistré pour ${c.name} à partir du ${dto.validFrom}.`, data: await this.m.findOne(AccTaxRateEntity, { where: { countryId: dto.countryId, code, validFrom: dto.validFrom } }) };
  }

  async updateTaxRate(id: string, dto: UpdateTaxRateDto, user: U) {
    const t = await this.m.findOne(AccTaxRateEntity, { where: { id } });
    if (!t) throw new NotFoundException('Taux introuvable.');
    if (dto.validTo && dto.validTo < t.validFrom) throw new BadRequestException('La date de fin est avant la date de début.');
    const patch: any = {};
    for (const k of ['label', 'validTo', 'active'] as const) if (dto[k] !== undefined) patch[k] = dto[k];
    if (Object.keys(patch).length) await this.m.update(AccTaxRateEntity, id, patch);
    await this.core.audit(null, 'UPDATE', 'TAX_RATE', id, user, dto);
    return { message: 'Taux mis à jour.', data: await this.m.findOne(AccTaxRateEntity, { where: { id } }) };
  }

  // ═════════════════════ Taux de change ═════════════════════
  async listExchangeRates(q: { currency?: string; from?: string; to?: string }) {
    const ledger = await this.core.getDefaultLedger();
    const qb = this.m.createQueryBuilder(AccExchangeRateEntity, 'r');
    if (q.currency) qb.andWhere('r.currency = :c', { c: q.currency.toUpperCase() });
    if (q.from) qb.andWhere('r.rateDate >= :f', { f: q.from });
    if (q.to) qb.andWhere('r.rateDate <= :t', { t: q.to });
    const rows = await qb.orderBy('r.rateDate', 'DESC').addOrderBy('r.currency').take(500).getMany();
    const currencies: Array<{ currency: string }> = await this.m.query(
      `SELECT DISTINCT currency FROM acc_entry_lines WHERE currency <> ? UNION SELECT DISTINCT currency FROM acc_exchange_rates`,
      [ledger.baseCurrency],
    );
    const today = accToday();
    const current: any[] = [];
    for (const { currency } of currencies) {
      if (currency === ledger.baseCurrency) continue;
      const r = await this.core.getRate(currency, ledger.baseCurrency, today);
      current.push({ currency, baseCurrency: ledger.baseCurrency, rate: r?.rate ?? null, source: r?.source ?? null, missing: !r });
    }
    return { data: rows, current, baseCurrency: ledger.baseCurrency };
  }

  async createExchangeRate(dto: CreateExchangeRateDto, user: U) {
    const ledger = await this.core.getDefaultLedger();
    const currency = dto.currency.toUpperCase();
    const baseCurrency = (dto.baseCurrency || ledger.baseCurrency).toUpperCase();
    if (currency === baseCurrency) throw new BadRequestException('Les deux devises sont identiques.');
    const rateDate = dto.rateDate || accToday();
    const existing = await this.m.findOne(AccExchangeRateEntity, { where: { currency, baseCurrency, rateDate } });
    if (existing) await this.m.update(AccExchangeRateEntity, existing.id, { rate: dto.rate, createdById: user.id ?? null, source: 'MANUAL' });
    else await this.m.insert(AccExchangeRateEntity, { currency, baseCurrency, rate: dto.rate, rateDate, source: 'MANUAL', createdById: user.id ?? null });
    await this.core.audit(null, existing ? 'UPDATE' : 'CREATE', 'EXCHANGE_RATE', null, user, { currency, baseCurrency, rate: dto.rate, rateDate });
    const pending = await this.m.count(AccEntryEntity, { where: { status: AccEntryStatus.PENDING } });
    return {
      message: `Taux enregistré : 1 ${currency} = ${dto.rate} ${baseCurrency} au ${rateDate}.${pending ? ` ${pending} écriture(s) en attente peuvent maintenant être validées.` : ''}`,
      data: await this.m.findOne(AccExchangeRateEntity, { where: { currency, baseCurrency, rateDate } }),
    };
  }

  async deleteExchangeRate(id: string, user: U) {
    const r = await this.m.findOne(AccExchangeRateEntity, { where: { id } });
    if (!r) throw new NotFoundException('Taux introuvable.');
    await this.m.delete(AccExchangeRateEntity, id);
    await this.core.audit(null, 'DELETE', 'EXCHANGE_RATE', id, user, r);
    return { message: 'Taux supprimé. Les écritures déjà passées gardent leur taux.' };
  }

  // ═════════════════════ Exercices et périodes ═════════════════════
  async listFiscalYears(ledgerId?: string) {
    const ledger = await this.core.getLedger(ledgerId);
    const years = await this.m.find(AccFiscalYearEntity, { where: { ledgerId: ledger.id }, order: { code: 'DESC' } });
    const periods = await this.m.find(AccPeriodEntity, { where: { ledgerId: ledger.id }, order: { year: 'DESC', month: 'ASC' } });
    const counts: Array<{ periodId: string; status: string; n: string }> = await this.m.query(
      'SELECT periodId, status, COUNT(*) n FROM acc_entries WHERE ledgerId = ? GROUP BY periodId, status',
      [ledger.id],
    );
    return {
      data: years.map((y) => ({
        ...y,
        periods: periods
          .filter((p) => p.fiscalYearId === y.id)
          .map((p) => {
            const c = counts.filter((x) => x.periodId === p.id);
            const n = (s: string) => Number(c.find((x) => x.status === s)?.n || 0);
            return { ...p, validated: n('VALIDATED') + n('REVERSED'), drafts: n('DRAFT'), pending: n('PENDING') };
          }),
      })),
    };
  }

  async openFiscalYear(dto: OpenFiscalYearDto, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    const fy = await this.core.ensureFiscalYear(ledger.id, dto.year);
    await this.core.audit(ledger.id, 'OPEN', 'FISCAL_YEAR', fy.id, user, dto);
    return { message: `Exercice ${dto.year} ouvert avec ses 12 périodes.`, data: fy };
  }

  async closePeriod(id: string, user: U) {
    const p = await this.m.findOne(AccPeriodEntity, { where: { id } });
    if (!p) throw new NotFoundException('Période introuvable.');
    if (p.status === AccPeriodStatus.CLOSED) throw new BadRequestException('Période déjà clôturée.');
    const open = await this.m.count(AccEntryEntity, { where: { periodId: id, status: In(EDITABLE) } });
    if (open) throw new BadRequestException(`${open} écriture(s) en brouillon ou en attente sur cette période : validez-les ou supprimez-les avant la clôture.`);
    await this.m.update(AccPeriodEntity, id, { status: AccPeriodStatus.CLOSED, closedAt: new Date(), closedById: user.id ?? null });
    await this.core.audit(p.ledgerId, 'CLOSE', 'PERIOD', id, user, { year: p.year, month: p.month });
    return { message: `Période ${String(p.month).padStart(2, '0')}/${p.year} clôturée : plus aucune écriture n'y sera acceptée.` };
  }

  async reopenPeriod(id: string, user: U) {
    if (user.role !== UserRole.SUPER_ADMIN) throw new ForbiddenException('Seul un super administrateur peut rouvrir une période.');
    const p = await this.m.findOne(AccPeriodEntity, { where: { id } });
    if (!p) throw new NotFoundException('Période introuvable.');
    const fy = await this.m.findOne(AccFiscalYearEntity, { where: { id: p.fiscalYearId } });
    if (fy?.status === AccPeriodStatus.CLOSED) throw new BadRequestException("L'exercice est clôturé : la période ne peut pas être rouverte.");
    if (p.status === AccPeriodStatus.OPEN) throw new BadRequestException('Période déjà ouverte.');
    await this.m.update(AccPeriodEntity, id, { status: AccPeriodStatus.OPEN, closedAt: null, closedById: null });
    await this.core.audit(p.ledgerId, 'REOPEN', 'PERIOD', id, user, { year: p.year, month: p.month });
    return { message: `Période ${String(p.month).padStart(2, '0')}/${p.year} rouverte.` };
  }

  // ═════════════════════ Écritures ═════════════════════
  async createEntry(dto: CreateEntryDto, user: U) {
    const r = await this.core.postEntry(
      {
        ledgerId: dto.ledgerId,
        journalCode: dto.journalCode,
        entryDate: dto.entryDate,
        label: dto.label,
        reference: dto.reference,
        origin: AccEntryOrigin.MANUAL,
        lines: dto.lines,
      },
      user,
      { validate: !!dto.validate },
    );
    return { message: dto.validate ? `Écriture ${r.entry.number} validée.` : 'Écriture enregistrée en brouillon.', data: await this.getEntryDetail(r.entry.id) };
  }

  async listEntries(q: EntriesQueryDto) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
    const qb = this.m.createQueryBuilder(AccEntryEntity, 'e').where('e.ledgerId = :l', { l: ledger.id });
    if (q.journalCode) qb.andWhere('e.journalCode = :j', { j: q.journalCode.toUpperCase() });
    if (q.status) qb.andWhere('e.status = :st', { st: q.status });
    if (q.origin) qb.andWhere('e.origin = :o', { o: q.origin });
    if (q.from) qb.andWhere('e.entryDate >= :f', { f: q.from });
    if (q.to) qb.andWhere('e.entryDate <= :t', { t: q.to });
    if (q.search) qb.andWhere('(e.label LIKE :s OR e.reference LIKE :s OR e.number LIKE :s)', { s: `%${q.search}%` });
    const lineConds: string[] = [];
    const params: any = {};
    if (q.accountNumber) (lineConds.push('l.accountNumber LIKE :an'), (params.an = `${q.accountNumber}%`));
    if (q.thirdPartyId) (lineConds.push('l.thirdPartyId = :tp'), (params.tp = q.thirdPartyId));
    if (q.branchId) (lineConds.push('l.branchId = :br'), (params.br = q.branchId));
    if (q.countryId) (lineConds.push('l.countryId = :co'), (params.co = q.countryId));
    if (lineConds.length) qb.andWhere(`EXISTS (SELECT 1 FROM acc_entry_lines l WHERE l.entryId = e.id AND ${lineConds.join(' AND ')})`, params);
    const [items, total] = await qb.orderBy('e.entryDate', 'DESC').addOrderBy('e.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    const counts: Array<{ status: string; n: string }> = await this.m.query('SELECT status, COUNT(*) n FROM acc_entries WHERE ledgerId = ? GROUP BY status', [ledger.id]);
    return {
      data: items,
      total,
      page,
      limit,
      baseCurrency: ledger.baseCurrency,
      counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
    };
  }

  async getEntryDetail(id: string) {
    const e = await this.m.findOne(AccEntryEntity, { where: { id } });
    if (!e) throw new NotFoundException('Écriture introuvable.');
    const lines = await this.m.query(
      `SELECT l.*, a.label AS accountLabel, t.name AS thirdPartyName, t.code AS thirdPartyCode, b.name AS branchName, c.name AS countryName
         FROM acc_entry_lines l
         LEFT JOIN acc_accounts a ON a.id = l.accountId
         LEFT JOIN acc_third_parties t ON t.id = l.thirdPartyId
         LEFT JOIN branches b ON b.id COLLATE utf8mb4_unicode_ci = l.branchId COLLATE utf8mb4_unicode_ci
         LEFT JOIN countries c ON c.id COLLATE utf8mb4_unicode_ci = l.countryId COLLATE utf8mb4_unicode_ci
        WHERE l.entryId = ? ORDER BY l.lineNo`,
      [id],
    );
    const num = ['debit', 'credit', 'currencyDebit', 'currencyCredit', 'exchangeRate'];
    const attachments = await this.m.find(AccAttachmentEntity, { where: { entryId: id }, order: { createdAt: 'ASC' } });
    const names = await this.userNames([e.createdById, e.validatedById]);
    return {
      ...e,
      createdByName: e.createdById ? names.get(e.createdById) ?? null : 'Système',
      validatedByName: e.validatedById ? names.get(e.validatedById) ?? null : null,
      lines: lines.map((l: any) => ({ ...l, ...Object.fromEntries(num.map((k) => [k, Number(l[k])])) })),
      attachments,
      editable: EDITABLE.includes(e.status),
      reversible: e.status === AccEntryStatus.VALIDATED && !e.reversedById && e.origin !== AccEntryOrigin.REVERSAL,
    };
  }

  private async userNames(ids: Array<string | null | undefined>) {
    const list = [...new Set(ids.filter(Boolean))] as string[];
    const map = new Map<string, string>();
    if (!list.length) return map;
    const rows: Array<{ id: string; fullName: string }> = await this.m.query(`SELECT id, fullName FROM users WHERE id IN (${list.map(() => '?').join(',')})`, list);
    rows.forEach((r) => map.set(r.id, r.fullName));
    return map;
  }

  async updateEntry(id: string, dto: UpdateEntryDto, user: U) {
    await this.dataSource.transaction(async (m) => {
      const e = await this.lockEntry(id, m);
      if (!EDITABLE.includes(e.status)) throw new BadRequestException('Seule une écriture en brouillon ou en attente peut être modifiée. Une écriture validée se corrige par une annulation.');
      if (e.origin === AccEntryOrigin.AUTO && dto.lines) throw new BadRequestException("Les lignes d'une écriture automatique ne se modifient pas : ajoutez le taux manquant puis validez-la.");
      const ledger = await this.core.getLedger(e.ledgerId, m);
      const patch: Partial<AccEntryEntity> = {};
      if (dto.journalCode) {
        const j = await m.findOne(AccJournalEntity, { where: { ledgerId: e.ledgerId, code: dto.journalCode.toUpperCase() } });
        if (!j || !j.active) throw new BadRequestException('Journal introuvable ou désactivé.');
        patch.journalId = j.id;
        patch.journalCode = j.code;
      }
      const entryDate = dto.entryDate ?? e.entryDate;
      if (dto.entryDate) {
        const p = await this.core.openPeriodFor(e.ledgerId, dto.entryDate, m);
        patch.entryDate = dto.entryDate;
        patch.periodId = p.id;
      } else await this.core.openPeriodFor(e.ledgerId, e.entryDate, m);
      if (dto.label !== undefined) patch.label = dto.label;
      if (dto.reference !== undefined) patch.reference = dto.reference;
      if (dto.lines) {
        const prepared = await this.core.prepareLines(ledger, entryDate, dto.lines, false, m);
        await m.delete(AccEntryLineEntity, { entryId: id });
        await m.save(AccEntryLineEntity, prepared.lines.map((l, i) => m.create(AccEntryLineEntity, { ...l, entryId: id, ledgerId: e.ledgerId, lineNo: i + 1 })));
        patch.totalDebit = prepared.totalDebit;
        patch.totalCredit = prepared.totalCredit;
        patch.status = AccEntryStatus.DRAFT;
        patch.pendingReason = null;
      }
      if (Object.keys(patch).length) await m.update(AccEntryEntity, id, patch);
      await this.core.audit(e.ledgerId, 'UPDATE', 'ENTRY', id, user, { ...dto, lines: dto.lines?.length }, m);
    });
    return { message: 'Écriture modifiée.', data: await this.getEntryDetail(id) };
  }

  private async lockEntry(id: string, m: EntityManager) {
    const e = await m.createQueryBuilder(AccEntryEntity, 'e').setLock('pessimistic_write').where('e.id = :id', { id }).getOne();
    if (!e) throw new NotFoundException('Écriture introuvable.');
    return e;
  }

  async validateEntry(id: string, user: U) {
    let number = '';
    await this.dataSource.transaction(async (m) => {
      const e = await this.lockEntry(id, m);
      if (!EDITABLE.includes(e.status)) throw new BadRequestException('Cette écriture est déjà validée ou annulée.');
      await this.core.openPeriodFor(e.ledgerId, e.entryDate, m);
      if (e.status === AccEntryStatus.PENDING) {
        // Recalcule avec les taux maintenant disponibles
        const ledger = await this.core.getLedger(e.ledgerId, m);
        const old = await m.find(AccEntryLineEntity, { where: { entryId: id }, order: { lineNo: 'ASC' } });
        const prepared = await this.core.prepareLines(
          ledger,
          e.entryDate,
          old.map((l) => ({
            accountNumber: l.accountNumber,
            thirdPartyId: l.thirdPartyId,
            label: l.label,
            debit: Number(l.currencyDebit),
            credit: Number(l.currencyCredit),
            currency: l.currency,
            exchangeRate: Number(l.exchangeRate) > 0 ? Number(l.exchangeRate) : null,
            countryId: l.countryId,
            branchId: l.branchId,
            activity: l.activity,
          })),
          false,
          m,
        );
        await m.delete(AccEntryLineEntity, { entryId: id });
        await m.save(AccEntryLineEntity, prepared.lines.map((l, i) => m.create(AccEntryLineEntity, { ...l, entryId: id, ledgerId: e.ledgerId, lineNo: i + 1 })));
        await m.update(AccEntryEntity, id, { totalDebit: prepared.totalDebit, totalCredit: prepared.totalCredit });
      } else if (round2(e.totalDebit) !== round2(e.totalCredit)) {
        throw new BadRequestException('Écriture déséquilibrée.');
      }
      number = await this.core.assignNumberAndValidate(e, user, m);
      await this.core.audit(e.ledgerId, 'VALIDATE', 'ENTRY', id, user, { number }, m);
    });
    return { message: `Écriture ${number} validée.`, data: await this.getEntryDetail(id) };
  }

  async deleteEntry(id: string, user: U) {
    await this.dataSource.transaction(async (m) => {
      const e = await this.lockEntry(id, m);
      if (!EDITABLE.includes(e.status)) throw new BadRequestException('Une écriture validée ne se supprime pas : annulez-la par une écriture inverse.');
      if (e.origin === AccEntryOrigin.AUTO) throw new BadRequestException("Une écriture automatique en attente ne se supprime pas : ajoutez le taux manquant puis validez-la.");
      await m.delete(AccEntryLineEntity, { entryId: id });
      await m.delete(AccAttachmentEntity, { entryId: id });
      await m.delete(AccEntryEntity, id);
      await this.core.audit(e.ledgerId, 'DELETE', 'ENTRY', id, user, { label: e.label, total: e.totalDebit }, m);
    });
    return { message: 'Brouillon supprimé.' };
  }

  /** Annulation par écriture inverse (jamais de suppression d'une écriture validée) */
  async reverseEntry(id: string, dto: ReverseEntryDto, user: U) {
    return this.dataSource.transaction((m) => this.reverseInTx(id, dto, user, m));
  }

  async reverseInTx(id: string, dto: ReverseEntryDto, user: U | null, m: EntityManager) {
    const e = await this.lockEntry(id, m);
    if (e.status !== AccEntryStatus.VALIDATED || e.reversedById) throw new BadRequestException('Seule une écriture validée et non annulée peut être annulée.');
    if (e.origin === AccEntryOrigin.REVERSAL) throw new BadRequestException("Une écriture d'annulation ne s'annule pas : passez une nouvelle écriture.");
    const date = dto.date || accToday();
    if (date < e.entryDate) throw new BadRequestException("L'annulation ne peut pas être datée avant l'écriture d'origine.");
    const period = await this.core.openPeriodFor(e.ledgerId, date, m);
    const lines = await m.find(AccEntryLineEntity, { where: { entryId: id }, order: { lineNo: 'ASC' } });
    const rev = await m.save(
      AccEntryEntity,
      m.create(AccEntryEntity, {
        ledgerId: e.ledgerId,
        journalId: e.journalId,
        journalCode: e.journalCode,
        periodId: period.id,
        entryDate: date,
        label: `Annulation ${e.number} : ${dto.reason}`.slice(0, 255),
        reference: e.reference,
        status: AccEntryStatus.DRAFT,
        origin: AccEntryOrigin.REVERSAL,
        sourceType: e.sourceType,
        sourceId: e.sourceId,
        sourceKey: e.sourceKey ? `${e.sourceKey}:REV`.slice(0, 160) : null,
        reversalOfId: e.id,
        totalDebit: e.totalCredit,
        totalCredit: e.totalDebit,
        baseCurrency: e.baseCurrency,
        createdById: user?.id ?? null,
      }),
    );
    await m.save(
      AccEntryLineEntity,
      lines.map((l) =>
        m.create(AccEntryLineEntity, {
          entryId: rev.id,
          ledgerId: l.ledgerId,
          lineNo: l.lineNo,
          accountId: l.accountId,
          accountNumber: l.accountNumber,
          thirdPartyId: l.thirdPartyId,
          label: l.label,
          debit: l.credit,
          credit: l.debit,
          currency: l.currency,
          currencyDebit: l.currencyCredit,
          currencyCredit: l.currencyDebit,
          exchangeRate: l.exchangeRate,
          countryId: l.countryId,
          branchId: l.branchId,
          activity: l.activity,
        }),
      ),
    );
    const number = await this.core.assignNumberAndValidate(rev, user, m);
    await m.update(AccEntryEntity, e.id, { status: AccEntryStatus.REVERSED, reversedById: rev.id });
    await this.core.audit(e.ledgerId, 'REVERSE', 'ENTRY', e.id, user, { reason: dto.reason, reversalNumber: number }, m);
    return { message: `Écriture ${e.number} annulée par l'écriture ${number}.`, data: { reversalId: rev.id, reversalNumber: number } };
  }

  async addAttachment(id: string, file: Express.Multer.File, user: U) {
    if (!file) throw new BadRequestException('Envoyez la pièce dans le champ « file ».');
    const e = await this.m.findOne(AccEntryEntity, { where: { id } });
    if (!e) throw new NotFoundException('Écriture introuvable.');
    const up = await this.files.uploadFileDetailed(file, 'accounting', { maxSize: 15 * 1024 * 1024, imageThumbnail: false });
    await this.m.insert(AccAttachmentEntity, { entryId: id, url: up.url, name: up.originalName, mimeType: up.mimeType, uploadedById: user.id ?? null });
    await this.core.audit(e.ledgerId, 'ATTACH', 'ENTRY', id, user, { name: up.originalName });
    return { message: 'Pièce justificative ajoutée.', data: await this.m.find(AccAttachmentEntity, { where: { entryId: id }, order: { createdAt: 'ASC' } }) };
  }

  async deleteAttachment(entryId: string, attachmentId: string, user: U) {
    const a = await this.m.findOne(AccAttachmentEntity, { where: { id: attachmentId, entryId } });
    if (!a) throw new NotFoundException('Pièce introuvable.');
    const e = await this.m.findOneOrFail(AccEntryEntity, { where: { id: entryId } });
    if (!EDITABLE.includes(e.status)) throw new BadRequestException("La pièce d'une écriture validée ne se retire pas.");
    await this.m.delete(AccAttachmentEntity, attachmentId);
    await this.core.audit(e.ledgerId, 'DETACH', 'ENTRY', entryId, user, { name: a.name });
    return { message: 'Pièce retirée.' };
  }

  // ═════════════════════ Audit ═════════════════════
  async listAudit(q: { ledgerId?: string; objectType?: string; objectId?: string; userId?: string; from?: string; to?: string; page?: number; limit?: number }) {
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
    const qb = this.m.createQueryBuilder(AccAuditLogEntity, 'a');
    if (q.ledgerId) qb.andWhere('(a.ledgerId = :l OR a.ledgerId IS NULL)', { l: q.ledgerId });
    if (q.objectType) qb.andWhere('a.objectType = :ot', { ot: q.objectType });
    if (q.objectId) qb.andWhere('a.objectId = :oi', { oi: q.objectId });
    if (q.userId) qb.andWhere('a.userId = :u', { u: q.userId });
    if (q.from) qb.andWhere('a.createdAt >= :f', { f: `${q.from} 00:00:00` });
    if (q.to) qb.andWhere('a.createdAt <= :t', { t: `${q.to} 23:59:59` });
    const [items, total] = await qb.orderBy('a.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data: items, total, page, limit };
  }
}
