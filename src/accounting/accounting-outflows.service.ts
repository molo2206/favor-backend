import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { FilesService } from 'src/files/files.service';
import { AccountingCoreService, accToday, AccUserRef, round2 } from './accounting-core.service';
import { AccEntryEntity, AccEntryLineEntity } from './entities/acc-entry.entity';
import { AccEntryOrigin, AccEntryStatus, AccThirdPartyType } from './accounting.enums';
import { AccOutflowCategory, AccOutflowEntity, AccOutflowFunding, AccOutflowStatus, AccOutflowTreasury, OUTFLOW_FUNDING } from './entities/acc-outflow.entity';
import { CancelOutflowDto, CreateOutflowDto, OutflowsQueryDto, UpdateOutflowDto } from './dto/accounting.dto';

type U = AccUserRef & { role?: string };

/** Chaque catégorie : libellé, compte débité, et bénéficiaire attendu */
export const OUTFLOW_CATEGORIES: Record<AccOutflowCategory, { label: string; account: string | null; beneficiary: 'COMPANY' | 'OPTIONAL' }> = {
  VENDOR_PAYMENT: { label: 'Versement à un vendeur', account: null, beneficiary: 'COMPANY' },
  TRANSPORT_PAYMENT: { label: "Paiement d'une entreprise de transport", account: null, beneficiary: 'COMPANY' },
  SALARIES: { label: 'Salaires', account: '661', beneficiary: 'OPTIONAL' },
  RENT: { label: 'Loyer', account: '622', beneficiary: 'OPTIONAL' },
  FUEL_TRANSPORT: { label: 'Carburant et transport', account: '6053', beneficiary: 'OPTIONAL' },
  TELECOM: { label: 'Communication et internet', account: '628', beneficiary: 'OPTIONAL' },
  SUPPLIES: { label: 'Fournitures', account: '6055', beneficiary: 'OPTIONAL' },
  OTHER: { label: 'Autres dépenses', account: '658', beneficiary: 'OPTIONAL' },
};

const TREASURY_LABEL: Record<AccOutflowTreasury, string> = { CASH: 'Caisse', BANK: 'Banque', MOBILE_MONEY: 'Mobile Money' };

/**
 * 💸 SORTIES MANUELLES (back-office Favor Group).
 * Saisie (brouillon) → validation (écriture : Débit compte de la catégorie ou du bénéficiaire ; Crédit caisse / banque / Mobile Money)
 * → annulation éventuelle avec motif (écriture inverse). Une sortie validée ne se modifie plus.
 */
@Injectable()
export class AccountingOutflowsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
    private readonly files: FilesService,
  ) {}

  private get m() {
    return this.dataSource.manager;
  }

  categories() {
    return {
      data: Object.entries(OUTFLOW_CATEGORIES).map(([code, c]) => ({ code, label: c.label, beneficiaryRequired: c.beneficiary === 'COMPANY' })),
      fundingSources: Object.entries(OUTFLOW_FUNDING).map(([code, f]) => ({ code, label: f.label, accounts: f.accounts })),
      treasuries: Object.entries(TREASURY_LABEL).map(([code, label]) => ({ code, label })),
    };
  }

  /**
   * 💰 Reste disponible d'une entrée, dans une devise : ce qu'elle a rapporté (gains validés)
   * moins ce qui en est déjà sorti (sorties manuelles validées, et versements aux chauffeurs pour les courses taxi).
   */
  async available(ledgerId: string, fundingSource: AccOutflowFunding, currency: string, excludeOutflowId?: string | null) {
    const f = OUTFLOW_FUNDING[fundingSource];
    if (!f) throw new BadRequestException("Précisez d'où sort l'argent.");
    const cur = String(currency).toUpperCase();
    const [r]: any[] = await this.m.query(
      `SELECT
         SUM(CASE WHEN LEFT(l.accountNumber,1) = '7' THEN l.currencyCredit - l.currencyDebit ELSE 0 END) rev,
         SUM(CASE WHEN e.sourceType = 'DRIVER_CASHOUT' AND LEFT(l.accountNumber,4) = '4671' THEN l.currencyDebit - l.currencyCredit ELSE 0 END) drv,
         SUM(CASE WHEN e.sourceType IN ('OUTFLOW','OUTFLOW_CANCEL') AND LEFT(l.accountNumber,1) = '5'
                   AND (? IS NULL OR e.sourceId <> ?) THEN l.currencyCredit - l.currencyDebit ELSE 0 END) outv
         FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND l.activity = ? AND l.currency = ? AND e.status IN ('VALIDATED','REVERSED')
          AND (e.sourceType IS NULL OR e.sourceType NOT IN ('YEAR_RESULT','OPENING'))`,
      [excludeOutflowId ?? null, excludeOutflowId ?? '', ledgerId, f.activity, cur],
    );
    const revenue = round2(Number(r?.rev || 0));
    const outflows = round2(Number(r?.drv || 0) + Number(r?.outv || 0));
    return { fundingSource, label: f.label, currency: cur, revenue, outflows, remaining: round2(revenue - outflows) };
  }

  async ledgerFor(ledgerId?: string | null) {
    return this.core.getLedger(ledgerId);
  }

  /** Devises dans lesquelles une entrée a rapporté de l'argent */
  async currenciesOf(ledgerId: string, fundingSource: AccOutflowFunding): Promise<string[]> {
    const f = OUTFLOW_FUNDING[fundingSource];
    const rows: any[] = await this.m.query(
      `SELECT DISTINCT l.currency FROM acc_entry_lines l JOIN acc_entries e ON e.id = l.entryId
        WHERE l.ledgerId = ? AND l.activity = ? AND LEFT(l.accountNumber,1) = '7' AND e.status IN ('VALIDATED','REVERSED')`,
      [ledgerId, f.activity],
    );
    return rows.map((r) => String(r.currency));
  }

  /** 🚫 On ne sort pas plus que ce que la caisse, la banque ou le Mobile Money contient */
  private async assertTreasury(o: Partial<AccOutflowEntity>) {
    const tc = await this.treasuryCurrencies(o, this.m);
    const cur = String(o.currency).toUpperCase();
    if (tc.currencies.length && !tc.currencies.includes(cur)) {
      throw new BadRequestException(`Impossible de sortir des ${cur} de ${tc.label} : elle ne contient que ${tc.currencies.join(', ')}. Changez la devise ou la caisse.`);
    }
    const balance = tc.balances[cur] ?? 0;
    if (Number(o.amount) > balance) {
      throw new BadRequestException(`Sortie refusée : ${round2(Number(o.amount))} ${cur} est plus que le solde de ${tc.label} (${balance} ${cur}).`);
    }
    return { label: tc.label, currency: cur, balance };
  }

  /**
   * 🧭 Guide pour la personne qui saisit une sortie : reste de l'entrée choisie, solde de la caisse choisie,
   * et montant maximum possible (le plus petit des deux ; l'entrée doit garder plus que 0).
   */
  async guide(q: { ledgerId?: string; fundingSource?: AccOutflowFunding; currency?: string; treasuryType?: AccOutflowTreasury; provider?: string; branchId?: string; countryId?: string }) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const currency = (q.currency || ledger.baseCurrency).toUpperCase();
    let countryId = q.countryId ?? null;
    if (!countryId && q.branchId) countryId = (await this.m.query('SELECT countryId FROM branches WHERE id = ? LIMIT 1', [q.branchId]))[0]?.countryId ?? null;
    const source = q.fundingSource ? await this.available(ledger.id, q.fundingSource, currency) : null;
    let treasury: { label: string; currency: string; balance: number; currencies: Record<string, number> } | null = null;
    if (q.treasuryType) {
      const tc = await this.treasuryCurrencies({ ledgerId: ledger.id, treasuryType: q.treasuryType, provider: q.provider ?? null, branchId: q.branchId ?? null, countryId }, this.m);
      treasury = { label: tc.label, currency, balance: tc.balances[currency] ?? 0, currencies: tc.balances };
    }
    // Entrée : strictement moins que le reste (on garde au moins 0,01) ; caisse : au plus son solde
    const limits = [source ? round2(source.remaining - 0.01) : null, treasury ? treasury.balance : null].filter((x) => x !== null) as number[];
    const max = limits.length ? Math.max(0, Math.min(...limits)) : null;
    const messages: string[] = [];
    if (source && source.remaining <= 0) messages.push(`« ${source.label} » n'a plus rien de disponible en ${currency}.`);
    if (treasury && treasury.balance <= 0) messages.push(`${treasury.label[0].toUpperCase()}${treasury.label.slice(1)} est vide en ${currency}.`);
    return { data: { currency, source, treasury, max, canSpend: max !== null ? max > 0 : true, messages } };
  }

  /** 🚫 La sortie doit être strictement inférieure au reste de l'entrée choisie */
  private async assertAvailable(o: Partial<AccOutflowEntity>) {
    const a = await this.available(o.ledgerId!, o.fundingSource as AccOutflowFunding, String(o.currency), o.id ?? null);
    if (Number(o.amount) >= a.remaining) {
      throw new BadRequestException(
        `Sortie refusée : ${round2(Number(o.amount))} ${a.currency} est supérieur ou égal à ce qui reste dans « ${a.label} » (${a.remaining} ${a.currency} : gagné ${a.revenue}, déjà sorti ${a.outflows}).`,
      );
    }
    return a;
  }

  private async load(id: string) {
    const o = await this.m.findOne(AccOutflowEntity, { where: { id } });
    if (!o) throw new NotFoundException('Sortie introuvable.');
    return o;
  }

  private async view(o: AccOutflowEntity) {
    const ids = [o.createdById, o.validatedById, o.cancelledById, o.beneficiaryUserId].filter(Boolean) as string[];
    const users: any[] = ids.length ? await this.m.query('SELECT id, fullName FROM users WHERE id IN (?)', [ids]) : [];
    const name = (id?: string | null) => (id ? users.find((u) => u.id === id)?.fullName ?? null : null);
    const [company] = o.beneficiaryCompanyId ? await this.m.query('SELECT companyName FROM company WHERE id = ? LIMIT 1', [o.beneficiaryCompanyId]) : [];
    const [branch] = o.branchId ? await this.m.query('SELECT name FROM branches WHERE id = ? LIMIT 1', [o.branchId]) : [];
    return {
      ...o,
      amount: round2(Number(o.amount)),
      categoryLabel: OUTFLOW_CATEGORIES[o.category]?.label ?? o.category,
      fundingSourceLabel: o.fundingSource ? OUTFLOW_FUNDING[o.fundingSource]?.label ?? o.fundingSource : null,
      treasuryLabel: TREASURY_LABEL[o.treasuryType] ?? o.treasuryType,
      branchName: branch?.name ?? null,
      beneficiary: o.beneficiaryCompanyId
        ? { type: 'COMPANY', id: o.beneficiaryCompanyId, name: company?.companyName ?? null }
        : o.beneficiaryUserId
          ? { type: 'USER', id: o.beneficiaryUserId, name: name(o.beneficiaryUserId) }
          : o.beneficiaryName
            ? { type: 'NAME', id: null, name: o.beneficiaryName }
            : null,
      createdBy: o.createdById ? { id: o.createdById, fullName: name(o.createdById) } : null,
      validatedBy: o.validatedById ? { id: o.validatedById, fullName: name(o.validatedById) } : null,
      cancelledBy: o.cancelledById ? { id: o.cancelledById, fullName: name(o.cancelledById) } : null,
    };
  }

  private async nextNumber(m: EntityManager) {
    const [r]: any[] = await m.query(`SELECT MAX(CAST(SUBSTRING(number, 5) AS UNSIGNED)) n FROM acc_outflows WHERE number LIKE 'SOR-%'`);
    return `SOR-${String(Number(r?.n || 0) + 1).padStart(6, '0')}`;
  }

  /** Contrôles communs à la saisie et à la modification */
  private async check(o: Partial<AccOutflowEntity>) {
    const cat = OUTFLOW_CATEGORIES[o.category as AccOutflowCategory];
    if (!cat) throw new BadRequestException('Catégorie inconnue.');
    if (!o.fundingSource || !OUTFLOW_FUNDING[o.fundingSource as AccOutflowFunding]) {
      throw new BadRequestException("Précisez d'où sort l'argent : commandes, shipments, courses taxi, contrôles techniques, publicités ou abonnements.");
    }
    if (!(Number(o.amount) > 0)) throw new BadRequestException('Le montant doit être supérieur à 0.');
    if (cat.beneficiary === 'COMPANY' && !o.beneficiaryCompanyId) throw new BadRequestException(`Choisissez l'entreprise bénéficiaire (${cat.label}).`);
    if (o.beneficiaryCompanyId) {
      const [c] = await this.m.query('SELECT id FROM company WHERE id = ? LIMIT 1', [o.beneficiaryCompanyId]);
      if (!c) throw new NotFoundException('Entreprise bénéficiaire introuvable.');
    }
    if (o.beneficiaryUserId) {
      const [u] = await this.m.query('SELECT id FROM users WHERE id = ? LIMIT 1', [o.beneficiaryUserId]);
      if (!u) throw new NotFoundException('Utilisateur bénéficiaire introuvable.');
    }
    if (o.branchId) {
      const [b] = await this.m.query('SELECT id, countryId FROM branches WHERE id = ? AND deleted = 0 LIMIT 1', [o.branchId]);
      if (!b) throw new NotFoundException('Branche introuvable.');
      if (!o.countryId && b.countryId) o.countryId = b.countryId;
    }
  }

  async list(q: OutflowsQueryDto) {
    const ledger = await this.core.getLedger(q.ledgerId);
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
    const qb = this.m.createQueryBuilder(AccOutflowEntity, 'o').where('o.ledgerId = :l', { l: ledger.id });
    if (q.status) qb.andWhere('o.status = :s', { s: q.status });
    if (q.category) qb.andWhere('o.category = :c', { c: q.category });
    if (q.fundingSource) qb.andWhere('o.fundingSource = :fs', { fs: q.fundingSource });
    if (q.branchId) qb.andWhere('o.branchId = :b', { b: q.branchId });
    if (q.from) qb.andWhere('o.outflowDate >= :f', { f: q.from });
    if (q.to) qb.andWhere('o.outflowDate <= :t', { t: q.to });
    if (q.search?.trim()) qb.andWhere('(o.label LIKE :q OR o.number LIKE :q OR o.beneficiaryName LIKE :q)', { q: `%${q.search.trim()}%` });
    const [rows, total] = await qb.orderBy('o.outflowDate', 'DESC').addOrderBy('o.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    const totals: any[] = await this.m.query(
      `SELECT status, currency, COUNT(*) n, SUM(amount) amount FROM acc_outflows WHERE ledgerId = ? GROUP BY status, currency`,
      [ledger.id],
    );
    return {
      data: await Promise.all(rows.map((o) => this.view(o))),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      totals: totals.map((t) => ({ status: t.status, currency: t.currency, count: Number(t.n), amount: round2(Number(t.amount)) })),
    };
  }

  async detail(id: string) {
    return { data: await this.view(await this.load(id)) };
  }

  async create(dto: CreateOutflowDto, user: U) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    const o: Partial<AccOutflowEntity> = {
      ledgerId: ledger.id,
      outflowDate: dto.date || accToday(),
      category: dto.category,
      fundingSource: dto.fundingSource,
      label: dto.label.trim(),
      amount: round2(Number(dto.amount)),
      currency: (dto.currency || ledger.baseCurrency).toUpperCase(),
      treasuryType: dto.treasuryType,
      provider: dto.provider?.trim() || null,
      branchId: dto.branchId ?? null,
      countryId: dto.countryId ?? null,
      beneficiaryCompanyId: dto.beneficiaryCompanyId ?? null,
      beneficiaryUserId: dto.beneficiaryUserId ?? null,
      beneficiaryName: dto.beneficiaryName?.trim() || null,
      attachments: [],
      status: AccOutflowStatus.DRAFT,
      createdById: user.id ?? null,
    };
    await this.check(o);
    await this.assertAvailable(o);
    await this.assertTreasury(o);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const saved = await this.dataSource.transaction(async (m) => m.save(AccOutflowEntity, m.create(AccOutflowEntity, { ...o, number: await this.nextNumber(m) })));
        await this.core.audit(ledger.id, 'CREATE', 'OUTFLOW', saved.id, user, { number: saved.number, amount: saved.amount, currency: saved.currency });
        return { message: 'Sortie enregistrée en brouillon. Elle comptera après validation.', data: await this.view(saved) };
      } catch (e) {
        if (!String(e?.code ?? e?.message).includes('DUP')) throw e;
      }
    }
    throw new BadRequestException('Enregistrement impossible, réessayez.');
  }

  async update(id: string, dto: UpdateOutflowDto, user: U) {
    const o = await this.load(id);
    if (o.status !== AccOutflowStatus.DRAFT) throw new BadRequestException('Seule une sortie en brouillon se modifie. Annulez-la si elle est déjà validée.');
    const next: Partial<AccOutflowEntity> = { ...o };
    if (dto.date !== undefined) next.outflowDate = dto.date;
    if (dto.category !== undefined) next.category = dto.category;
    if (dto.fundingSource !== undefined) next.fundingSource = dto.fundingSource;
    if (dto.label !== undefined) next.label = dto.label.trim();
    if (dto.amount !== undefined) next.amount = round2(Number(dto.amount));
    if (dto.currency !== undefined) next.currency = dto.currency.toUpperCase();
    if (dto.treasuryType !== undefined) next.treasuryType = dto.treasuryType;
    if (dto.provider !== undefined) next.provider = dto.provider?.trim() || null;
    if (dto.branchId !== undefined) next.branchId = dto.branchId || null;
    if (dto.countryId !== undefined) next.countryId = dto.countryId || null;
    if (dto.beneficiaryCompanyId !== undefined) next.beneficiaryCompanyId = dto.beneficiaryCompanyId || null;
    if (dto.beneficiaryUserId !== undefined) next.beneficiaryUserId = dto.beneficiaryUserId || null;
    if (dto.beneficiaryName !== undefined) next.beneficiaryName = dto.beneficiaryName?.trim() || null;
    await this.check(next);
    await this.assertAvailable(next);
    await this.assertTreasury(next);
    const saved = await this.m.save(AccOutflowEntity, next);
    await this.core.audit(o.ledgerId, 'UPDATE', 'OUTFLOW', o.id, user, dto);
    return { message: 'Sortie modifiée.', data: await this.view(saved) };
  }

  async remove(id: string, user: U) {
    const o = await this.load(id);
    if (o.status !== AccOutflowStatus.DRAFT) throw new BadRequestException('Seule une sortie en brouillon se supprime. Annulez-la si elle est déjà validée.');
    await this.m.delete(AccOutflowEntity, o.id);
    await this.core.audit(o.ledgerId, 'DELETE', 'OUTFLOW', o.id, user, { number: o.number });
    return { message: 'Brouillon supprimé.' };
  }

  async addAttachment(id: string, file: Express.Multer.File, user: U) {
    if (!file) throw new BadRequestException('Envoyez la pièce dans le champ « file ».');
    const o = await this.load(id);
    if (o.status === AccOutflowStatus.CANCELLED) throw new BadRequestException('Cette sortie est annulée.');
    const up = await this.files.uploadFileDetailed(file, 'accounting', { maxSize: 15 * 1024 * 1024, imageThumbnail: false });
    o.attachments = [...(o.attachments || []), { url: up.url, name: up.originalName, mimeType: up.mimeType }];
    await this.m.save(AccOutflowEntity, o);
    await this.core.audit(o.ledgerId, 'ATTACH', 'OUTFLOW', o.id, user, { name: up.originalName });
    return { message: 'Pièce justificative ajoutée.', data: await this.view(o) };
  }

  /**
   * 💱 Devises déjà présentes dans la caisse, la banque ou le Mobile Money choisi.
   * Une sortie ne peut pas se faire dans une devise que ce compte n'a jamais reçue (ex. CDF depuis une caisse qui n'a que des USD).
   */
  async treasuryCurrencies(o: Partial<AccOutflowEntity>, m: EntityManager): Promise<{ label: string; currencies: string[]; balances: Record<string, number> }> {
    let parent: string;
    let refType: string;
    let key: string;
    let label: string;
    if (o.treasuryType === AccOutflowTreasury.CASH) {
      parent = '571';
      refType = 'BRANCH';
      // Sans branche : la caisse principale (la même que pour les encaissements sans branche)
      key = o.branchId || 'MAIN';
      const [b] = o.branchId ? await m.query('SELECT name FROM branches WHERE id = ? LIMIT 1', [o.branchId]) : [];
      label = o.branchId ? `la caisse ${b?.name ?? ''}`.trim() : 'la caisse principale';
    } else {
      const bank = o.treasuryType === AccOutflowTreasury.BANK;
      const provider = (o.provider || (bank ? 'PRINCIPALE' : 'PAWAPAY')).toUpperCase();
      const code = !bank && o.countryId ? (await m.query('SELECT code FROM countries WHERE id = ? LIMIT 1', [o.countryId]))[0]?.code : null;
      parent = bank ? '5211' : '5216';
      refType = 'PROVIDER';
      key = `${bank ? 'BANK' : 'MOBILE_MONEY'}:${provider}${code ? ':' + String(code).toUpperCase() : ''}`.slice(0, 64);
      label = `${bank ? 'la banque' : 'le Mobile Money'} ${provider}`;
    }
    // 💰 Solde de ce compte dans chaque devise (écritures validées)
    const rows: any[] = await m.query(
      `SELECT l.currency, SUM(CASE WHEN e.status IN ('VALIDATED','REVERSED') THEN l.currencyDebit - l.currencyCredit ELSE 0 END) bal
         FROM acc_entry_lines l JOIN acc_accounts a ON a.id = l.accountId JOIN acc_entries e ON e.id = l.entryId
        WHERE a.ledgerId = ? AND a.parentNumber = ? AND a.refType = ? AND (a.refId = ? OR a.refId LIKE ?)
        GROUP BY l.currency`,
      [o.ledgerId, parent, refType, key, `${key.slice(0, 50)}%@%`],
    );
    const balances: Record<string, number> = {};
    rows.forEach((r) => (balances[String(r.currency).toUpperCase()] = round2(Number(r.bal || 0))));
    return { label, currencies: Object.keys(balances), balances };
  }

  /** Compte d'où sort l'argent, et son journal */
  async treasuryAccount(o: Partial<AccOutflowEntity>, m: EntityManager) {
    if (o.treasuryType === AccOutflowTreasury.CASH) {
      const a = o.branchId
        ? await this.core.branchCashAccount(o.ledgerId!, o.branchId, m, o.currency)
        : await this.core.ensureSubAccount(o.ledgerId!, '571', 'BRANCH', 'MAIN', 'Caisse principale', m, o.currency);
      return { accountNumber: a.number, journalCode: 'CA' };
    }
    if (o.treasuryType === AccOutflowTreasury.BANK) {
      const a = await this.core.providerAccount(o.ledgerId!, 'BANK', o.provider || 'PRINCIPALE', null, m, o.currency);
      return { accountNumber: a.number, journalCode: 'BQ' };
    }
    const code = o.countryId ? (await m.query('SELECT code FROM countries WHERE id = ? LIMIT 1', [o.countryId]))[0]?.code : null;
    const a = await this.core.providerAccount(o.ledgerId!, 'MOBILE_MONEY', o.provider || 'PAWAPAY', code, m, o.currency);
    return { accountNumber: a.number, journalCode: 'MM' };
  }

  /** Compte débité : celui de la catégorie, ou le compte du bénéficiaire (vendeur, transporteur) pour réduire ce que Favor lui doit */
  private async debitAccount(o: AccOutflowEntity, m: EntityManager): Promise<{ accountNumber: string; thirdPartyId?: string | null }> {
    const cat = OUTFLOW_CATEGORIES[o.category];
    if (cat.beneficiary === 'COMPANY') {
      const [c] = await m.query('SELECT companyName AS name, countryId FROM company WHERE id = ? LIMIT 1', [o.beneficiaryCompanyId]);
      const tp = await this.core.ensureThirdParty(
        o.ledgerId,
        { type: AccThirdPartyType.PARTNER, refType: 'COMPANY', refId: o.beneficiaryCompanyId!, name: c?.name || `Entreprise ${o.beneficiaryCompanyId!.slice(0, 8)}`, countryId: c?.countryId ?? null },
        m,
      );
      return { accountNumber: tp.accountNumber, thirdPartyId: tp.id };
    }
    return { accountNumber: cat.account! };
  }

  async validate(id: string, user: U) {
    const o = await this.load(id);
    if (o.status !== AccOutflowStatus.DRAFT) throw new BadRequestException('Cette sortie est déjà validée ou annulée.');
    await this.check({ ...o });
    // Contrôlé à nouveau à la validation : d'autres sorties ont pu être validées entre-temps
    await this.assertAvailable(o);
    await this.assertTreasury(o);
    // Les comptes de charges récents (ex. 6053) sont ajoutés au plan s'ils manquent
    await this.core.seedChart(o.ledgerId);
    return this.dataSource.transaction(async (m) => {
      const t = await this.treasuryAccount(o, m);
      const d = await this.debitAccount(o, m);
      // L'activité de l'entrée qui finance la sortie : gains et sorties se comparent par entrée
      const dims = { branchId: o.branchId ?? null, countryId: o.countryId ?? null, activity: OUTFLOW_FUNDING[o.fundingSource!].activity };
      const label = `${o.number} · ${OUTFLOW_CATEGORIES[o.category].label} · ${o.label}`.slice(0, 255);
      const { entry } = await this.core.postEntry(
        {
          ledgerId: o.ledgerId,
          journalCode: t.journalCode,
          entryDate: o.outflowDate,
          label,
          reference: o.number,
          origin: AccEntryOrigin.MANUAL,
          sourceType: 'OUTFLOW',
          sourceId: o.id,
          sourceKey: `OUTFLOW:${o.id}`,
          lines: [
            { accountNumber: d.accountNumber, thirdPartyId: d.thirdPartyId ?? null, debit: Number(o.amount), currency: o.currency, label: o.label, ...dims },
            { accountNumber: t.accountNumber, credit: Number(o.amount), currency: o.currency, label: TREASURY_LABEL[o.treasuryType], ...dims },
          ],
        },
        user,
        { validate: true, manager: m },
      );
      if (entry.status !== AccEntryStatus.VALIDATED) {
        throw new BadRequestException(entry.pendingReason ? `Validation impossible : ${entry.pendingReason}` : 'Validation impossible.');
      }
      o.status = AccOutflowStatus.VALIDATED;
      o.entryId = entry.id;
      o.validatedById = user.id ?? null;
      o.validatedAt = new Date();
      await m.save(AccOutflowEntity, o);
      await this.core.audit(o.ledgerId, 'VALIDATE', 'OUTFLOW', o.id, user, { entryId: entry.id }, m);
      return { message: 'Sortie validée et comptabilisée.', data: await this.view(o) };
    });
  }

  async cancel(id: string, dto: CancelOutflowDto, user: U) {
    const o = await this.load(id);
    if (o.status !== AccOutflowStatus.VALIDATED || !o.entryId) throw new BadRequestException('Seule une sortie validée peut être annulée. Un brouillon se supprime.');
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException("Indiquez le motif de l'annulation.");
    return this.dataSource.transaction(async (m) => {
      const original = await m.findOneOrFail(AccEntryEntity, { where: { id: o.entryId! } });
      const lines = await m.find(AccEntryLineEntity, { where: { entryId: original.id }, order: { lineNo: 'ASC' } });
      // 📅 L'annulation porte la date de la sortie : les deux s'effacent sur la même période.
      //    Si cette période est clôturée, l'annulation est datée d'aujourd'hui.
      const od: any = original.entryDate;
      let cancelDate =
        od instanceof Date
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lubumbashi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(od)
          : String(od).slice(0, 10);
      try {
        await this.core.openPeriodFor(o.ledgerId, cancelDate, m);
      } catch {
        cancelDate = accToday();
      }
      const { entry } = await this.core.postEntry(
        {
          ledgerId: o.ledgerId,
          journalCode: original.journalCode,
          entryDate: cancelDate,
          label: `Annulation ${o.number} : ${reason}`.slice(0, 255),
          reference: o.number,
          origin: AccEntryOrigin.REVERSAL,
          sourceType: 'OUTFLOW_CANCEL',
          sourceId: o.id,
          sourceKey: `OUTFLOW_CANCEL:${o.id}`,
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
      o.status = AccOutflowStatus.CANCELLED;
      o.cancelEntryId = entry.id;
      o.cancelledById = user.id ?? null;
      o.cancelledAt = new Date();
      o.cancelReason = reason.slice(0, 500);
      await m.save(AccOutflowEntity, o);
      await this.core.audit(o.ledgerId, 'CANCEL', 'OUTFLOW', o.id, user, { reason, entryId: entry.id }, m);
      return { message: 'Sortie annulée : une écriture inverse a été passée.', data: await this.view(o) };
    });
  }

  /** Pour le tableau de bord : sorties validées par catégorie (annulations déduites) */
  async byCategory(ledgerId: string, from: string, to: string, filters: { branchId?: string; countryId?: string; currency?: string | null }) {
    const where: string[] = ['o.ledgerId = ?', "o.status IN ('VALIDATED','CANCELLED')", 'o.outflowDate BETWEEN ? AND ?'];
    const p: any[] = [ledgerId, from, to];
    if (filters.branchId) (where.push('o.branchId = ?'), p.push(filters.branchId));
    if (filters.countryId) (where.push('o.countryId = ?'), p.push(filters.countryId));
    if (filters.currency) (where.push('o.currency = ?'), p.push(filters.currency));
    const rows: any[] = await this.m.query(
      `SELECT o.category, o.currency, SUM(CASE WHEN o.status = 'VALIDATED' THEN o.amount ELSE 0 END) amount, SUM(o.status = 'VALIDATED') n
         FROM acc_outflows o WHERE ${where.join(' AND ')} GROUP BY o.category, o.currency ORDER BY amount DESC`,
      p,
    );
    return rows
      .filter((r) => Number(r.amount) > 0)
      .map((r) => ({ category: r.category, label: OUTFLOW_CATEGORIES[r.category as AccOutflowCategory]?.label ?? r.category, currency: r.currency, count: Number(r.n), amount: round2(Number(r.amount)) }));
  }
}

