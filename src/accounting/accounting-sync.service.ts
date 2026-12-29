import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AccountingCoreService, ACC_TZ, accToday, AccUserRef, PostLineInput, round2 } from './accounting-core.service';
import { AccLedgerEntity } from './entities/acc-settings.entity';
import { AccPostingRuleEntity } from './entities/acc-extra.entity';
import { AccEntryEntity, AccEntryLineEntity } from './entities/acc-entry.entity';
import { AccEntryOrigin, AccEntryStatus, AccThirdPartyType } from './accounting.enums';
import { AccountingAdminService } from './accounting-admin.service';

/** Opérations du système comptabilisées automatiquement */
export const SOURCES = {
  SHIPMENT_PAYMENT: { label: "Versements des shipments (frais d'expédition)", mode: 'FULL', revenue: '7067', activity: 'LOGISTIQUE' },
  ORDER: { label: 'Commandes marquées payées (frais de livraison)', mode: 'COMMISSION', revenue: '7066', activity: 'BOUTIQUE' },
  RIDE: { label: 'Courses (commission enregistrée sur la course)', mode: 'COMMISSION', revenue: '7061', activity: 'TAXI' },
  TECH_CONTROL_PAYMENT: { label: 'Contrôles techniques', mode: 'FULL', revenue: '7065', activity: 'CONTROLE_TECHNIQUE' },
  AD_PAYMENT: { label: 'Publicités', mode: 'FULL', revenue: '7062', activity: 'PUBLICITE' },
  CLASSIFIED_PAYMENT: { label: 'Annonces', mode: 'FULL', revenue: '7060', activity: 'ANNONCE' },
  SUBSCRIPTION_PAYMENT: { label: 'Abonnements', mode: 'FULL', revenue: '7063', activity: 'ABONNEMENT' },
  DRIVER_CASHOUT: { label: 'Versements aux chauffeurs', mode: 'PAYOUT', revenue: '4671', activity: 'TAXI' },
} as const;
export type SourceType = keyof typeof SOURCES;

const BATCH = 200;
const C = 'COLLATE utf8mb4_unicode_ci';
const active = (type: string, idExpr: string) =>
  `EXISTS (SELECT 1 FROM acc_entries e WHERE e.sourceType = '${type}' AND e.sourceId ${C} = ${idExpr} ${C} AND e.origin = 'AUTO' AND e.status IN ('DRAFT','PENDING','VALIDATED'))`;

interface Built {
  journalCode: string;
  entryDate: string;
  label: string;
  reference?: string | null;
  lines: PostLineInput[];
  pendingReason?: string | null;
}

export interface SyncStats {
  posted: number;
  pending: number;
  reversed: number;
  skipped: number;
  errors: Array<{ source: string; id: string; message: string }>;
}

/** Date (AAAA-MM-JJ) à Goma */
function gomaDate(d?: Date | string | null): string {
  if (!d) return accToday();
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt.getTime())) return accToday();
  return new Intl.DateTimeFormat('en-CA', { timeZone: ACC_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(dt);
}

const cents = (n: number) => Math.round(Number(n || 0) * 100);
const fromCents = (n: number) => n / 100;

/**
 * 🔄 Écritures automatiques (étape 2).
 * Lit les encaissements confirmés dans les tables du système et les comptabilise une seule fois.
 * Une opération annulée ensuite donne une écriture d'annulation. Rien n'est modifié dans les modules existants.
 */
@Injectable()
export class AccountingSyncService {
  private readonly logger = new Logger(AccountingSyncService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly core: AccountingCoreService,
    private readonly admin: AccountingAdminService,
  ) {}

  // ═════════════════════ Schémas d'écritures ═════════════════════
  async ensureRules(ledgerId: string) {
    const existing = await this.dataSource.manager.find(AccPostingRuleEntity, { where: { ledgerId } });
    const have = new Set(existing.filter((r) => !r.companyId).map((r) => r.sourceType));
    const rows = Object.entries(SOURCES)
      .filter(([t]) => !have.has(t))
      .map(([sourceType, d]) => ({
        ledgerId,
        sourceType,
        companyId: null,
        label: d.label,
        enabled: true,
        mode: d.mode,
        commissionRate: null,
        revenueAccount: d.revenue,
        feeAccount: '7068',
        vatApplicable: d.mode !== 'PAYOUT',
        vatIncluded: true,
        activity: d.activity,
      }));
    if (rows.length) await this.dataSource.manager.createQueryBuilder().insert().into(AccPostingRuleEntity).values(rows).orIgnore().execute();
  }

  private async rule(ledgerId: string, type: SourceType, companyId: string | null | undefined, m: EntityManager): Promise<AccPostingRuleEntity> {
    if (companyId) {
      const r = await m.findOne(AccPostingRuleEntity, { where: { ledgerId, sourceType: type, companyId } });
      if (r) return r;
    }
    let r = await m.findOne(AccPostingRuleEntity, { where: { ledgerId, sourceType: type, companyId: IsNull() } });
    if (!r) {
      await this.ensureRules(ledgerId);
      r = await m.findOneOrFail(AccPostingRuleEntity, { where: { ledgerId, sourceType: type, companyId: IsNull() } });
    }
    return r;
  }

  // ═════════════════════ Lancement ═════════════════════
  @Cron('0 */5 * * * *', { timeZone: ACC_TZ })
  async cronSync() {
    // 🧾 29/12/2026 : la comptabilité est saisie à la main par le comptable — plus aucune écriture automatique.
    //    ACCOUNTING_AUTO_POSTING=true la réactiverait (déconseillé).
    if (!AccountingSyncService.autoAllowed()) return;
    try {
      const ledgers = await this.dataSource.manager.find(AccLedgerEntity, { where: { autoPosting: true, active: true } });
      for (const l of ledgers) {
        try {
          await this.sync(l.id, null);
        } catch (e) {
          this.logger.warn(`sync ${l.code}: ${e?.message}`);
        }
      }
    } catch (e) {
      this.logger.debug(`sync: ${e?.message}`);
    }
  }

  /** Comptabilise ce qui est nouveau, annule ce qui a été annulé, recalcule ce qui était en attente */
  static autoAllowed(): boolean {
    return String(process.env.ACCOUNTING_AUTO_POSTING ?? 'false').trim().toLowerCase() === 'true';
  }

  async sync(ledgerId: string | null, user: AccUserRef | null, only?: SourceType[]) {
    if (!AccountingSyncService.autoAllowed()) {
      throw new BadRequestException("Écritures automatiques désactivées : les écritures sont saisies par le comptable (POST backoffice/accounting/entries).");
    }
    const ledger = await this.core.getLedger(ledgerId);
    if (!ledger.autoPosting || !ledger.startDate) {
      throw new BadRequestException('Activez les écritures automatiques et indiquez la date de départ du dossier (PATCH ledgers/:id : autoPosting, startDate).');
    }
    if (this.running) return { message: 'Une synchronisation est déjà en cours.', data: null };
    this.running = true;
    const [{ ok }] = await this.dataSource.query(`SELECT GET_LOCK('acc_sync_${ledger.id}', 0) AS ok`);
    if (Number(ok) !== 1) {
      this.running = false;
      return { message: 'Une synchronisation est déjà en cours.', data: null };
    }
    const stats: SyncStats = { posted: 0, pending: 0, reversed: 0, skipped: 0, errors: [] };
    try {
      await this.ensureRules(ledger.id);
      // Comptes ajoutés au plan depuis la création du dossier (ex. 7066 Frais de livraison)
      await this.core.seedChart(ledger.id);
      // 💱 Anciennes caisses / banques / Mobile Money : une devise par compte
      await this.core.splitTreasuryByCurrency(ledger.id);
      await this.retryPending(ledger, stats);
      const types = (only?.length ? only : (Object.keys(SOURCES) as SourceType[])).filter((t) => SOURCES[t]);
      for (const t of types) {
        const r = await this.rule(ledger.id, t, null, this.dataSource.manager);
        if (!r.enabled) continue;
        await this.syncSource(ledger, t, stats);
      }
      await this.dataSource.manager.update(AccLedgerEntity, ledger.id, { lastSyncAt: new Date(), lastSyncResult: { ...stats, errors: stats.errors.slice(0, 50) } as any });
      if (stats.posted || stats.reversed || stats.errors.length) await this.core.audit(ledger.id, 'SYNC', 'AUTO_POSTING', null, user, { ...stats, errors: stats.errors.length });
    } finally {
      await this.dataSource.query(`SELECT RELEASE_LOCK('acc_sync_${ledger.id}')`).catch(() => null);
      this.running = false;
    }
    return {
      message: `${stats.posted} écriture(s) passée(s), ${stats.pending} en attente, ${stats.reversed} annulation(s)${stats.errors.length ? `, ${stats.errors.length} erreur(s)` : ''}.`,
      data: stats,
    };
  }

  /** Écritures automatiques en attente (commission, TVA ou taux manquant) : recalculées à chaque passage */
  private async retryPending(ledger: AccLedgerEntity, stats: SyncStats) {
    const pending = await this.dataSource.manager.find(AccEntryEntity, {
      where: { ledgerId: ledger.id, origin: AccEntryOrigin.AUTO, status: AccEntryStatus.PENDING },
      take: 500,
    });
    for (const e of pending) {
      if (!e.sourceType || !e.sourceId || !(e.sourceType in SOURCES)) continue;
      try {
        const row = await this.loadOne(e.sourceType as SourceType, e.sourceId);
        await this.dataSource.transaction(async (m) => {
          await m.delete(AccEntryLineEntity, { entryId: e.id });
          await m.delete(AccEntryEntity, e.id);
          if (row) await this.postRow(ledger, e.sourceType as SourceType, row, stats, m, e.sourceKey);
        });
      } catch (err) {
        stats.errors.push({ source: e.sourceType, id: e.sourceId, message: err?.message });
      }
    }
  }

  private async syncSource(ledger: AccLedgerEntity, type: SourceType, stats: SyncStats) {
    const q = this.queries(type);
    const since = `${ledger.startDate} 00:00:00`;
    // Nouveaux encaissements
    for (let round = 0; round < 10; round++) {
      const rows: any[] = await this.dataSource.query(`${q.paid} AND NOT ${active(type, q.id)} ORDER BY ${q.order} LIMIT ${BATCH}`, [since]);
      if (!rows.length) break;
      for (const row of rows) {
        try {
          await this.dataSource.transaction((m) => this.postRow(ledger, type, row, stats, m));
        } catch (err) {
          stats.errors.push({ source: type, id: row.id, message: err?.message });
          stats.skipped++;
        }
      }
      if (rows.length < BATCH || stats.errors.length > 100) break;
    }
    // Annulations
    if (q.cancelled) {
      const rows: any[] = await this.dataSource.query(`${q.cancelled} AND ${active(type, q.id)} LIMIT ${BATCH}`);
      for (const row of rows) {
        try {
          await this.cancelSource(ledger, type, row.id, stats);
        } catch (err) {
          stats.errors.push({ source: type, id: row.id, message: err?.message });
        }
      }
    }
  }

  private async cancelSource(ledger: AccLedgerEntity, type: SourceType, sourceId: string, stats: SyncStats) {
    const entries = await this.dataSource.manager.find(AccEntryEntity, {
      where: [
        { ledgerId: ledger.id, sourceType: type, sourceId, origin: AccEntryOrigin.AUTO, status: AccEntryStatus.VALIDATED },
        { ledgerId: ledger.id, sourceType: type, sourceId, origin: AccEntryOrigin.AUTO, status: AccEntryStatus.PENDING },
        { ledgerId: ledger.id, sourceType: type, sourceId, origin: AccEntryOrigin.AUTO, status: AccEntryStatus.DRAFT },
      ],
    });
    for (const e of entries) {
      await this.dataSource.transaction(async (m) => {
        if (e.status === AccEntryStatus.VALIDATED) {
          let date = accToday();
          try {
            await this.core.openPeriodFor(e.ledgerId, date, m);
          } catch {
            date = accToday();
          }
          await this.admin.reverseInTx(e.id, { reason: 'Opération annulée dans le système', date }, null, m);
          stats.reversed++;
        } else {
          await m.delete(AccEntryLineEntity, { entryId: e.id });
          await m.delete(AccEntryEntity, e.id);
        }
      });
    }
  }

  // ═════════════════════ Lecture des tables du système ═════════════════════
  private queries(type: SourceType): { paid: string; cancelled?: string; id: string; order: string; one: string } {
    switch (type) {
      case 'SHIPMENT_PAYMENT': {
        const sel = `SELECT sp.id, sp.amount, sp.currency, sp.method, sp.provider, sp.branchId, sp.paidAt AS paidAt, sp.reference,
                            sh.trackingNumber, sh.shippingCompanyId, sh.pickupCompanyId, sh.deliveryCompanyId, sh.pickupCountryId,
                            sh.pickupPrice, sh.shippingPrice, sh.deliveryPrice
                       FROM shipment_payments sp JOIN shipments sh ON sh.id = sp.shipmentId`;
        return {
          paid: `${sel} WHERE sp.status = 'SUCCESS' AND sp.paidAt >= ?`,
          cancelled: `SELECT sp.id FROM shipment_payments sp WHERE sp.status = 'CANCELLED'`,
          id: 'sp.id',
          order: 'sp.paidAt',
          one: `${sel} WHERE sp.status = 'SUCCESS' AND sp.id = ?`,
        };
      }
      case 'ORDER': {
        const sel = `SELECT o.id, o.grandTotal, o.totalAmount, o.shippingCost, o.transactionFee, o.currency, o.paymentMethod, o.processingBranchId AS branchId,
                            o.countryId AS deliveryCountryId, o.cityId AS deliveryCityId, o.expeditionCost,
                            o.invoiceNumber AS reference, o.deliveryCompanyId, o.updatedAt AS paidAt, o.shopType
                       FROM orders o`;
        return {
          paid: `${sel} WHERE o.paid = 1 AND o.status <> 'REJECTED' AND o.updatedAt >= ?`,
          cancelled: `SELECT o.id FROM orders o WHERE (o.paid = 0 OR o.paid IS NULL OR o.status = 'REJECTED')`,
          id: 'o.id',
          order: 'o.updatedAt',
          one: `${sel} WHERE o.paid = 1 AND o.status <> 'REJECTED' AND o.id = ?`,
        };
      }
      case 'RIDE': {
        const sel = `SELECT r.id, r.finalPrice, r.price, r.totalToPay, r.transactionFee, r.commissionAmount, r.driverEarning, r.associationId,
                            r.associationCommissionAmount, r.currency, r.paymentMethod, r.paymentProvider AS provider, r.driverId,
                            COALESCE(r.paidAt, r.completedAt) AS paidAt, r.paymentReference AS reference, ci.countryId
                       FROM rides r LEFT JOIN cities ci ON ci.id = r.cityId`;
        return {
          paid: `${sel} WHERE r.paymentStatus = 'PAID' AND COALESCE(r.paidAt, r.completedAt, r.updatedAt) >= ?`,
          cancelled: `SELECT r.id FROM rides r WHERE r.paymentStatus = 'CANCELLED'`,
          id: 'r.id',
          order: 'r.paidAt',
          one: `${sel} WHERE r.paymentStatus = 'PAID' AND r.id = ?`,
        };
      }
      case 'TECH_CONTROL_PAYMENT': {
        const sel = `SELECT p.id, p.amount, p.currency, p.paymentMethod AS method, p.paidAt AS paidAt, p.reference, p.countryId, c.reference AS controlReference
                       FROM technical_control_payments p LEFT JOIN vehicle_technical_controls c ON c.id = p.controlId`;
        return {
          paid: `${sel} WHERE p.status = 'CONFIRMED' AND COALESCE(p.paidAt, p.updatedAt) >= ?`,
          cancelled: `SELECT p.id FROM technical_control_payments p WHERE p.status = 'CANCELLED'`,
          id: 'p.id',
          order: 'p.paidAt',
          one: `${sel} WHERE p.status = 'CONFIRMED' AND p.id = ?`,
        };
      }
      case 'AD_PAYMENT': {
        const sel = `SELECT p.id, p.amount, p.transactionFee, p.totalAmount, p.currency, p.method, p.provider, p.paidAt AS paidAt, p.reference, p.companyId
                       FROM ad_payments p`;
        return {
          paid: `${sel} WHERE p.status = 'SUCCESS' AND COALESCE(p.paidAt, p.updatedAt) >= ?`,
          id: 'p.id',
          order: 'p.paidAt',
          one: `${sel} WHERE p.status = 'SUCCESS' AND p.id = ?`,
        };
      }
      case 'CLASSIFIED_PAYMENT': {
        // 📢 Annonces : publication ou renouvellement payé (les forfaits gratuits n'ont pas de montant)
        const sel = `SELECT p.id, p.amount, p.transactionFee, p.totalAmount, p.currency, p.method, p.provider, p.paidAt AS paidAt, p.reference,
                            p.cityId, ci.countryId AS cityCountryId
                       FROM classified_payments p LEFT JOIN cities ci ON ci.id ${C} = p.cityId ${C}`;
        return {
          paid: `${sel} WHERE p.status = 'SUCCESS' AND p.amount > 0 AND COALESCE(p.paidAt, p.updatedAt) >= ?`,
          id: 'p.id',
          order: 'p.paidAt',
          one: `${sel} WHERE p.status = 'SUCCESS' AND p.amount > 0 AND p.id = ?`,
        };
      }
      case 'SUBSCRIPTION_PAYMENT': {
        const sel = `SELECT p.id, p.amount, p.currency, p.method, p.provider, p.updatedAt AS paidAt, COALESCE(p.reference, p.transactionId) AS reference, p.companyId
                       FROM subscription_payments p`;
        return {
          paid: `${sel} WHERE p.status = 'PAID' AND p.updatedAt >= ?`,
          id: 'p.id',
          order: 'p.updatedAt',
          one: `${sel} WHERE p.status = 'PAID' AND p.id = ?`,
        };
      }
      case 'DRIVER_CASHOUT': {
        const sel = `SELECT c.id, c.amount, c.currency, c.destination, c.provider, c.driverId, COALESCE(c.completedAt, c.updatedAt) AS paidAt, c.reference
                       FROM driver_cashouts c`;
        return {
          paid: `${sel} WHERE c.status = 'SUCCESS' AND COALESCE(c.completedAt, c.updatedAt) >= ?`,
          id: 'c.id',
          order: 'c.completedAt',
          one: `${sel} WHERE c.status = 'SUCCESS' AND c.id = ?`,
        };
      }
    }
  }

  private async loadOne(type: SourceType, id: string) {
    const [row] = await this.dataSource.query(this.queries(type).one, [id]);
    return row ?? null;
  }

  // ═════════════════════ Construction des écritures ═════════════════════
  private async postRow(ledger: AccLedgerEntity, type: SourceType, row: any, stats: SyncStats, m: EntityManager, keepKey?: string | null) {
    const built = await this.build(ledger, type, row, m);
    if (!built) {
      stats.skipped++;
      return;
    }
    const [{ n }] = await m.query(`SELECT COUNT(*) n FROM acc_entries WHERE sourceType = ? AND sourceId = ? AND origin = 'AUTO'`, [type, row.id]);
    const sourceKey = keepKey || `${type}:${row.id}:${Number(n) + 1}`;
    let entryDate = built.entryDate;
    try {
      await this.core.openPeriodFor(ledger.id, entryDate, m);
    } catch {
      entryDate = accToday(); // période clôturée : passée à la date du jour
    }
    const r = await this.core.postEntry(
      {
        ledgerId: ledger.id,
        journalCode: built.journalCode,
        entryDate,
        label: built.label,
        reference: built.reference,
        origin: AccEntryOrigin.AUTO,
        sourceType: type,
        sourceId: row.id,
        sourceKey,
        lines: built.lines,
      },
      null,
      { validate: true, allowPending: true, forcePendingReason: built.pendingReason ?? null, manager: m },
    );
    if (r.duplicate) return;
    if (r.entry.status === AccEntryStatus.PENDING) stats.pending++;
    else stats.posted++;
  }

  private async build(ledger: AccLedgerEntity, type: SourceType, row: any, m: EntityManager): Promise<Built | null> {
    switch (type) {
      case 'SHIPMENT_PAYMENT':
        return this.buildCommission(ledger, type, m, {
          amount: row.amount,
          fee: 0,
          currency: row.currency,
          method: row.method,
          provider: row.provider,
          branchId: row.branchId,
          countryId: row.pickupCountryId,
          // 📦 Tout le versement est à Favor : ramassage, expédition et livraison, au prorata des prix du shipment
          partners: [{ companyId: null, amount: row.amount }],
          revenueSplit: [
            // Le premier compte reçoit tout si le shipment n'a aucun prix
            { accountNumber: '7067', label: "Frais d'expédition", weight: Number(row.shippingPrice || 0) },
            { accountNumber: '7069', label: 'Frais de ramassage', weight: Number(row.pickupPrice || 0) },
            { accountNumber: '7066', label: 'Frais de livraison', weight: Number(row.deliveryPrice || 0) },
          ],
          date: row.paidAt,
          label: `Versement shipment ${row.trackingNumber ?? ''}`.trim(),
          reference: row.reference,
        });
      case 'ORDER':
        return this.buildOrder(ledger, row, m);
      case 'TECH_CONTROL_PAYMENT':
        return this.buildCommission(ledger, type, m, {
          amount: row.amount,
          fee: 0,
          currency: row.currency,
          method: row.method,
          // 📍 Pays du contrôle (sinon le pays par défaut du dossier)
          countryId: row.countryId ?? null,
          partners: [{ amount: row.amount }],
          date: row.paidAt,
          label: `Contrôle technique ${row.controlReference ?? ''}`.trim(),
          reference: row.reference,
        });
      case 'CLASSIFIED_PAYMENT':
        // Le prix du forfait seulement : les frais de transaction (Mobile Money) ne sont pas un gain de Favor
        return this.buildCommission(ledger, type, m, {
          amount: Number(row.amount || 0),
          fee: 0,
          currency: row.currency,
          method: row.method,
          provider: row.provider,
          // 🏢 Les annonces sont toujours encaissées par la branche de Goma (caisse de Goma pour le cash)
          branchId: await this.classifiedBranch(ledger, m),
          countryId: row.cityCountryId ?? null,
          cityId: row.cityId ?? null,
          partners: [{ amount: Number(row.amount || 0) }],
          date: row.paidAt,
          label: `Annonce ${row.reference ?? ''}`.trim(),
          reference: row.reference,
        });
      case 'AD_PAYMENT': {
        // 💳 Le prix de la publicité seulement : les frais de transaction ne sont pas un gain de Favor
        return this.buildCommission(ledger, type, m, {
          amount: Number(row.amount || 0),
          fee: 0,
          currency: row.currency,
          method: row.method,
          provider: row.provider,
          countryId: await this.companyCountry(row.companyId, m),
          partners: [{ amount: Number(row.amount || 0) }],
          date: row.paidAt,
          label: `Paiement publicité ${row.reference ?? ''}`.trim(),
          reference: row.reference,
        });
      }
      case 'SUBSCRIPTION_PAYMENT':
        return this.buildCommission(ledger, type, m, {
          amount: row.amount,
          fee: 0,
          currency: row.currency,
          method: row.method,
          provider: row.provider,
          countryId: await this.companyCountry(row.companyId, m),
          partners: [{ amount: row.amount }],
          date: row.paidAt,
          label: `Abonnement ${row.reference ?? ''}`.trim(),
          reference: row.reference,
        });
      case 'RIDE':
        return this.buildRide(ledger, row, m);
      case 'DRIVER_CASHOUT':
        return this.buildCashout(ledger, row, m);
    }
  }

  /**
   * Encaissement générique :
   * Débit trésorerie (total) ; Crédit commission HT + TVA, part de chaque partenaire, frais de transaction.
   * Mode FULL : tout le montant (hors frais) est un produit de la plateforme.
   */
  private async buildCommission(
    ledger: AccLedgerEntity,
    type: SourceType,
    m: EntityManager,
    p: {
      amount: number;
      fee: number;
      /** 🚚 Frais de livraison : produit de la plateforme, sur leur propre ligne (7066) */
      delivery?: number;
      /** Pas de commission : chaque partenaire reçoit toute sa part (commandes : Favor gagne seulement la livraison) */
      noCommission?: boolean;
      /** Produit de la plateforme réparti sur plusieurs comptes, au prorata des poids (sinon tout sur le premier) */
      revenueSplit?: Array<{ accountNumber: string; label: string; weight: number }>;
      currency: string;
      method?: string | null;
      provider?: string | null;
      branchId?: string | null;
      countryId?: string | null;
      /** 📍 Ville (commandes : ville de livraison du client) */
      cityId?: string | null;
      partners: Array<{ companyId?: string | null; userId?: string | null; amount: number }>;
      date: any;
      label: string;
      reference?: string | null;
    },
  ): Promise<Built | null> {
    const totalC = cents(p.amount);
    if (totalC <= 0) return null;
    const general = await this.rule(ledger.id, type, null, m);
    const currency = String(p.currency || ledger.baseCurrency).toUpperCase();
    const entryDate = gomaDate(p.date);
    const countryId = p.countryId || (p.branchId ? await this.branchCountry(p.branchId, m) : null) || ledger.defaultCountryId || null;
    const activity = general.activity ?? SOURCES[type].activity;
    const dims = { branchId: p.branchId ?? null, countryId, cityId: p.cityId ?? null, activity };
    const pending: string[] = [];

    const treasury = await this.treasury(ledger, p.method, p.provider, p.branchId, countryId, m, currency);
    const credits: PostLineInput[] = [];
    let revenueC = 0;
    const feeC = Math.max(0, Math.min(cents(p.fee), totalC));
    const deliveryC = Math.max(0, Math.min(cents(p.delivery || 0), totalC - feeC));
    const goodsC = totalC - feeC - deliveryC;
    // Répartition des parts (proportionnelle si le total des partenaires diffère)
    const partnerSum = p.partners.reduce((s, x) => s + cents(x.amount), 0) || goodsC;
    let allocated = 0;
    const parts = p.partners.map((x, i) => {
      const share = i === p.partners.length - 1 ? goodsC - allocated : Math.round((cents(x.amount) * goodsC) / partnerSum);
      allocated += share;
      return { ...x, share };
    });
    let vatRuleIncluded = general.vatIncluded;
    let vatApplicable = general.vatApplicable;
    for (const part of parts) {
      const hasPartner = !!(part.companyId || part.userId);
      if (p.noCommission) {
        if (!hasPartner) {
          pending.push(`Vendeur inconnu (${SOURCES[type].label})`);
          continue;
        }
        const tp0 = part.companyId ? await this.companyThirdParty(ledger.id, part.companyId, m) : await this.userThirdParty(ledger.id, part.userId!, AccThirdPartyType.VENDOR, m);
        credits.push({ accountNumber: tp0.accountNumber, thirdPartyId: tp0.id, credit: fromCents(part.share), currency, label: `Part ${tp0.name}`, ...dims });
        continue;
      }
      const r = part.companyId ? await this.rule(ledger.id, type, part.companyId, m) : general;
      vatRuleIncluded = r.vatIncluded;
      vatApplicable = r.vatApplicable;
      if (r.mode === 'FULL' || !hasPartner) {
        revenueC += part.share;
        continue;
      }
      if (r.commissionRate === null || r.commissionRate === undefined) {
        pending.push(`Taux de commission non paramétré (${SOURCES[type].label})`);
        continue;
      }
      const commissionC = Math.round((part.share * Number(r.commissionRate)) / 100);
      revenueC += commissionC;
      const tp = part.companyId ? await this.companyThirdParty(ledger.id, part.companyId, m) : await this.userThirdParty(ledger.id, part.userId!, AccThirdPartyType.VENDOR, m);
      credits.push({ accountNumber: tp.accountNumber, thirdPartyId: tp.id, credit: fromCents(part.share - commissionC), currency, label: `Part ${tp.name}`, ...dims });
    }
    if (pending.length) return this.placeholder(ledger, treasury, totalC, currency, dims, entryDate, p.label, p.reference, pending[0], m);

    // TVA sur le produit de la plateforme (commission + frais de livraison)
    let vatC = 0;
    let deliveryVatC = 0;
    revenueC += deliveryC;
    if (vatApplicable && revenueC > 0) {
      if (!countryId) return this.placeholder(ledger, treasury, totalC, currency, dims, entryDate, p.label, p.reference, 'Pays inconnu : indiquez le pays par défaut du dossier', m);
      const rate = await this.core.vatRate(countryId, entryDate, 'TVA', m);
      if (rate === null) return this.placeholder(ledger, treasury, totalC, currency, dims, entryDate, p.label, p.reference, 'Taux de TVA non paramétré pour ce pays', m);
      if (vatRuleIncluded) {
        vatC = revenueC - Math.round(revenueC / (1 + rate / 100));
        // Part de la TVA incluse qui porte sur la livraison
        deliveryVatC = Math.round((vatC * deliveryC) / revenueC);
      } else {
        vatC = Math.round((revenueC * rate) / 100);
        // TVA en plus : prise sur la part du premier partenaire
        const first = credits[0];
        if (first) first.credit = fromCents(cents(first.credit!) - vatC);
        revenueC += vatC;
      }
      if (vatC > 0) {
        const vatAcc = await this.core.countryVatAccount(ledger.id, countryId, 'COLLECTED', m);
        credits.push({ accountNumber: vatAcc.number, credit: fromCents(vatC), currency, label: 'TVA collectée', ...dims });
      }
    }
    const ruleRevenue = general.revenueAccount;
    // Livraison hors TVA (TVA incluse) ; TVA en plus : déjà prise sur la part du vendeur, la livraison reste entière
    const deliveryNetC = deliveryC - deliveryVatC;
    const otherRevenueC = revenueC - vatC - deliveryNetC;
    if (otherRevenueC > 0 && p.revenueSplit?.length) {
      const split = p.revenueSplit.map((x) => ({ ...x, w: Math.max(0, Number(x.weight) || 0) }));
      const totalW = split.reduce((t, x) => t + x.w, 0);
      const used = totalW > 0 ? split.filter((x) => x.w > 0) : [split[0]];
      let done = 0;
      used.forEach((x, i) => {
        const part = i === used.length - 1 ? otherRevenueC - done : Math.round((otherRevenueC * x.w) / (totalW || 1));
        done += part;
        if (part > 0) credits.push({ accountNumber: x.accountNumber, credit: fromCents(part), currency, label: x.label, ...dims });
      });
    } else if (otherRevenueC > 0) {
      credits.push({ accountNumber: ruleRevenue, credit: fromCents(otherRevenueC), currency, label: general.mode === 'FULL' ? SOURCES[type].label : 'Commission', ...dims });
    }
    if (deliveryNetC > 0) credits.push({ accountNumber: '7066', credit: fromCents(deliveryNetC), currency, label: 'Frais de livraison', ...dims });
    if (feeC > 0) credits.push({ accountNumber: general.feeAccount || '7068', credit: fromCents(feeC), currency, label: 'Frais de transaction', ...dims });

    const lines = this.withTreasury(treasury, totalC, currency, dims, credits);
    return { journalCode: treasury.journalCode, entryDate, label: p.label.slice(0, 255), reference: p.reference, lines: lines.filter((l) => cents((l.debit || 0) + (l.credit || 0)) !== 0) };
  }

  /**
   * Côté débit : la trésorerie ; si l'argent est resté chez un partenaire (cash dans sa branche),
   * le partenaire doit à la plateforme ce qui ne lui revient pas.
   */
  private withTreasury(treasury: Treasury, totalC: number, currency: string, dims: any, credits: PostLineInput[]): PostLineInput[] {
    if (!treasury.holderThirdParty) return [{ accountNumber: treasury.accountNumber, debit: fromCents(totalC), currency, label: treasury.label, ...dims }, ...credits];
    const holder = treasury.holderThirdParty;
    const own = credits.filter((c) => c.thirdPartyId === holder.id).reduce((s, c) => s + cents(c.credit || 0), 0);
    const rest = credits.filter((c) => c.thirdPartyId !== holder.id);
    const due = totalC - own;
    return [{ accountNumber: holder.accountNumber, thirdPartyId: holder.id, debit: fromCents(due), currency, label: `Encaissé par ${holder.name}`, ...dims }, ...rest];
  }

  private async placeholder(ledger: AccLedgerEntity, t: Treasury, totalC: number, currency: string, dims: any, entryDate: string, label: string, reference: any, reason: string, m: EntityManager): Promise<Built> {
    const lines = this.withTreasury(t, totalC, currency, dims, [{ accountNumber: '471', credit: fromCents(totalC), currency, label: 'En attente de paramétrage', ...dims }]);
    return { journalCode: t.journalCode, entryDate, label: label.slice(0, 255), reference, lines, pendingReason: reason };
  }

  /**
   * Commande marquée payée : part de chaque vendeur (sous-commandes), commission, frais de livraison, frais de transaction.
   * 🚚 Favor gagne seulement les frais de livraison (shippingCost, fixés par Help) : produit 7066, jamais partagé
   *    avec deliveryCompanyId. Aucune commission sur les produits : chaque vendeur reçoit toute sa part.
   */
  private async buildOrder(ledger: AccLedgerEntity, row: any, m: EntityManager): Promise<Built | null> {
    const shipping = Math.max(0, Number(row.shippingCost || 0));
    const fee = Number(row.transactionFee || 0);
    // 📦 Frais d'expédition : comptés avec les versements des shipments, pas ici
    const expedition = Math.max(0, Number(row.expeditionCost || 0));
    const total = Math.max(0, (Number(row.grandTotal || 0) || Number(row.totalAmount || 0) + shipping + expedition + fee) - expedition);
    if (total <= 0) return null;
    let partners: Array<{ companyId?: string | null; amount: number }> = await m.query(
      `SELECT companyId, SUM(totalAmount) amount FROM sub_orders WHERE orderId = ? GROUP BY companyId`,
      [row.id],
    );
    if (!partners.length) {
      partners = await m.query(
        `SELECT p.companyId, SUM(oi.price * oi.quantity) amount FROM order_items oi JOIN products p ON p.id = oi.productId WHERE oi.orderId = ? GROUP BY p.companyId`,
        [row.id],
      );
    }
    const goods = Math.max(0, total - fee - shipping);
    if (!partners.length) partners = [{ companyId: null, amount: goods }];
    // 💳 Les frais de transaction ne sont pas comptabilisés : l'écriture porte sur les produits et la livraison
    return this.buildCommission(ledger, 'ORDER', m, {
      amount: Math.max(0, total - fee),
      fee: 0,
      delivery: shipping,
      noCommission: true,
      currency: row.currency,
      method: row.paymentMethod,
      provider: null,
      branchId: row.branchId,
      // 📍 Pays et ville de livraison du client (filtres de la comptabilité)
      countryId: row.deliveryCountryId ?? null,
      cityId: row.deliveryCityId ?? null,
      partners,
      // Date du paiement (dernière mise à jour de la commande), pas celle de la synchronisation
      date: row.paidAt || new Date(),
      label: `Commande ${row.reference ?? ''} marquée payée`.replace('  ', ' '),
      reference: row.reference,
    });
  }

  /**
   * Course payée : la commission est celle enregistrée sur la course.
   * Paiement en ligne : Débit trésorerie ; Crédit commission, TVA, chauffeur, association, frais.
   * Cash : le chauffeur a encaissé → Débit chauffeur ; Crédit commission, TVA, association, frais.
   */
  private async buildRide(ledger: AccLedgerEntity, row: any, m: EntityManager): Promise<Built | null> {
    const rule = await this.rule(ledger.id, 'RIDE', null, m);
    const priceC = cents(row.finalPrice ?? row.price);
    const feeC = cents(row.transactionFee);
    // 💳 Les frais de transaction ne sont pas un gain de Favor : l'écriture porte sur le prix de la course seulement
    const totalC = Math.max(0, (cents(row.totalToPay) || priceC + feeC) - feeC);
    if (totalC <= 0 || !row.driverId) return null;
    const currency = String(row.currency || ledger.baseCurrency).toUpperCase();
    const entryDate = gomaDate(row.paidAt);
    const countryId = row.countryId || ledger.defaultCountryId || null;
    const dims = { branchId: null, countryId, activity: rule.activity ?? 'TAXI' };
    const commissionC = cents(row.commissionAmount);
    const assocC = row.associationId ? cents(row.associationCommissionAmount) : 0;
    const driverC = totalC - commissionC - assocC;
    const driver = await this.userThirdParty(ledger.id, row.driverId, AccThirdPartyType.DRIVER, m);
    const cash = String(row.paymentMethod || '').toUpperCase() === 'CASH';
    const treasury: Treasury = cash
      ? { accountNumber: driver.accountNumber, journalCode: 'OD', label: 'Encaissé par le chauffeur', holderThirdParty: driver }
      : await this.treasury(ledger, row.paymentMethod || 'MOBILE_MONEY', row.provider, null, countryId, m, currency);

    const credits: PostLineInput[] = [];
    let vatC = 0;
    if (rule.vatApplicable && commissionC > 0) {
      if (!countryId) return this.placeholder(ledger, treasury, totalC, currency, dims, entryDate, `Course ${row.reference ?? row.id}`, row.reference, 'Pays inconnu : indiquez le pays par défaut du dossier', m);
      const rate = await this.core.vatRate(countryId, entryDate, 'TVA', m);
      if (rate === null) return this.placeholder(ledger, treasury, totalC, currency, dims, entryDate, `Course ${row.reference ?? row.id}`, row.reference, 'Taux de TVA non paramétré pour ce pays', m);
      vatC = commissionC - Math.round(commissionC / (1 + rate / 100));
      if (vatC > 0) {
        const vatAcc = await this.core.countryVatAccount(ledger.id, countryId, 'COLLECTED', m);
        credits.push({ accountNumber: vatAcc.number, credit: fromCents(vatC), currency, label: 'TVA collectée', ...dims });
      }
    }
    if (commissionC - vatC > 0) credits.push({ accountNumber: rule.revenueAccount, credit: fromCents(commissionC - vatC), currency, label: 'Commission course', ...dims });
    if (driverC > 0) credits.push({ accountNumber: driver.accountNumber, thirdPartyId: driver.id, credit: fromCents(driverC), currency, label: `Part ${driver.name}`, ...dims });
    if (assocC > 0) {
      const assoc = await this.associationThirdParty(ledger.id, row.associationId, m);
      credits.push({ accountNumber: assoc.accountNumber, thirdPartyId: assoc.id, credit: fromCents(assocC), currency, label: `Part ${assoc.name}`, ...dims });
    }
    const lines = this.withTreasury(treasury, totalC, currency, dims, credits);
    return { journalCode: treasury.journalCode, entryDate, label: `Course ${row.reference ?? ''}`.trim() || 'Course', reference: row.reference, lines: lines.filter((l) => cents((l.debit || 0) + (l.credit || 0)) !== 0) };
  }

  /** Versement au chauffeur : Débit chauffeur ; Crédit FPay / Mobile Money */
  private async buildCashout(ledger: AccLedgerEntity, row: any, m: EntityManager): Promise<Built | null> {
    const amountC = cents(row.amount);
    if (amountC <= 0 || !row.driverId) return null;
    const rule = await this.rule(ledger.id, 'DRIVER_CASHOUT', null, m);
    const currency = String(row.currency || ledger.baseCurrency).toUpperCase();
    const driver = await this.userThirdParty(ledger.id, row.driverId, AccThirdPartyType.DRIVER, m);
    const t = await this.treasury(ledger, String(row.destination || 'FPAY').toUpperCase() === 'FPAY' ? 'FPAY' : 'MOBILE_MONEY', row.provider, null, driver.countryId, m, currency);
    const dims = { countryId: driver.countryId ?? ledger.defaultCountryId ?? null, activity: rule.activity ?? 'TAXI' };
    return {
      journalCode: t.journalCode,
      entryDate: gomaDate(row.paidAt),
      label: `Versement chauffeur ${driver.name}`,
      reference: row.reference,
      lines: [
        { accountNumber: driver.accountNumber, thirdPartyId: driver.id, debit: fromCents(amountC), currency, label: 'Versement', ...dims },
        { accountNumber: t.accountNumber, credit: fromCents(amountC), currency, label: t.label, ...dims },
      ],
    };
  }

  // ═════════════════════ Trésorerie, pays, tiers ═════════════════════
  private async treasury(ledger: AccLedgerEntity, method: any, provider: any, branchId: string | null | undefined, countryId: string | null | undefined, m: EntityManager, currency?: string | null): Promise<Treasury> {
    const meth = String(method || 'CASH').toUpperCase();
    const cur = String(currency || ledger.baseCurrency).toUpperCase();
    if (meth === 'FPAY') {
      const a = await this.core.providerAccount(ledger.id, 'FPAY', 'FPAY', null, m, cur);
      return { accountNumber: a.number, journalCode: 'FP', label: a.label };
    }
    if (meth === 'MOBILE_MONEY' || meth === 'MOBILEMONEY' || meth === 'PAWAPAY') {
      const code = countryId ? (await m.query('SELECT code FROM countries WHERE id = ? LIMIT 1', [countryId]))[0]?.code : null;
      const a = await this.core.providerAccount(ledger.id, 'MOBILE_MONEY', provider || 'PAWAPAY', code, m, cur);
      return { accountNumber: a.number, journalCode: 'MM', label: a.label };
    }
    // 🏦 Banque : virement, chèque
    if (['BANK', 'BANK_TRANSFER', 'TRANSFER', 'VIREMENT', 'CHECK', 'CHEQUE'].includes(meth)) {
      const a = await this.core.providerAccount(ledger.id, 'BANK', provider || 'PRINCIPALE', null, m, cur);
      return { accountNumber: a.number, journalCode: 'BQ', label: a.label };
    }
    // 💳 Carte
    if (meth === 'CARD' || meth === 'CARTE') {
      const a = await this.core.providerAccount(ledger.id, 'CARD', 'CARTE', null, m, cur);
      return { accountNumber: a.number, journalCode: 'BQ', label: a.label };
    }
    // 🔎 Manuel ou autre : on ne sait pas où est l'argent → « Encaissements à vérifier », à reclasser par le comptable
    if (['MANUAL', 'OTHER', 'AUTRE'].includes(meth)) {
      const a = await this.core.providerAccount(ledger.id, 'TO_CHECK', 'MANUEL', null, m, cur);
      return { accountNumber: a.number, journalCode: 'OD', label: a.label };
    }
    // Cash
    if (branchId) {
      const platform = ledger.platformCompanyIds ?? [];
      if (platform.length) {
        const [b] = await m.query('SELECT company_id AS companyId FROM branches WHERE id = ? LIMIT 1', [branchId]);
        if (b?.companyId && !platform.includes(b.companyId)) {
          const holder = await this.companyThirdParty(ledger.id, b.companyId, m);
          return { accountNumber: holder.accountNumber, journalCode: 'OD', label: `Encaissé par ${holder.name}`, holderThirdParty: holder };
        }
      }
      const a = await this.core.branchCashAccount(ledger.id, branchId, m, cur);
      return { accountNumber: a.number, journalCode: 'CA', label: a.label };
    }
    const a = await this.core.ensureSubAccount(ledger.id, '571', 'BRANCH', 'MAIN', 'Caisse principale', m, cur);
    return { accountNumber: a.number, journalCode: 'CA', label: a.label };
  }

  private async branchCountry(branchId: string, m: EntityManager) {
    const [b] = await m.query('SELECT countryId FROM branches WHERE id = ? LIMIT 1', [branchId]);
    return b?.countryId ?? null;
  }

  private classifiedBranchCache: { id: string | null; at: number } | null = null;

  /**
   * 🏢 Branche qui encaisse les annonces : la branche de Goma.
   * ACC_CLASSIFIED_BRANCH_ID (variable d'environnement) l'impose ; sinon, la branche de Goma de Favor Help
   * (ou d'une entreprise de la plateforme). Gardée 10 minutes en mémoire.
   */
  private async classifiedBranch(ledger: AccLedgerEntity, m: EntityManager): Promise<string | null> {
    const forced = process.env.ACC_CLASSIFIED_BRANCH_ID?.trim();
    if (forced) return forced;
    if (this.classifiedBranchCache && Date.now() - this.classifiedBranchCache.at < 10 * 60_000) return this.classifiedBranchCache.id;
    const platform = ledger.platformCompanyIds ?? [];
    const rows: any[] = await m.query(
      `SELECT b.id
         FROM branches b
         JOIN company c ON c.id ${C} = b.company_id ${C}
         LEFT JOIN cities ci ON ci.id ${C} = b.cityId ${C}
        WHERE b.deleted = 0 AND (ci.name LIKE 'Goma%' OR b.name LIKE '%Goma%')
        ORDER BY (c.typePlatform = 'FavorHelp') DESC, ${platform.length ? `(c.id IN (${platform.map(() => '?').join(',')})) DESC,` : ''} (ci.name LIKE 'Goma%') DESC
        LIMIT 1`,
      platform,
    );
    const id = rows[0]?.id ? String(rows[0].id) : null;
    this.classifiedBranchCache = { id, at: Date.now() };
    return id;
  }

  private async companyCountry(companyId: string | null | undefined, m: EntityManager) {
    if (!companyId) return null;
    const [c] = await m.query('SELECT countryId FROM company WHERE id = ? LIMIT 1', [companyId]);
    return c?.countryId ?? null;
  }

  private async companyThirdParty(ledgerId: string, companyId: string, m: EntityManager) {
    const [c] = await m.query('SELECT companyName AS name, countryId FROM company WHERE id = ? LIMIT 1', [companyId]);
    return this.core.ensureThirdParty(ledgerId, { type: AccThirdPartyType.PARTNER, refType: 'COMPANY', refId: companyId, name: c?.name || `Entreprise ${companyId.slice(0, 8)}`, countryId: c?.countryId ?? null }, m);
  }

  private async userThirdParty(ledgerId: string, userId: string, type: AccThirdPartyType, m: EntityManager) {
    const [u] = await m.query('SELECT fullName, phone, email FROM users WHERE id = ? LIMIT 1', [userId]);
    return this.core.ensureThirdParty(ledgerId, { type, refType: 'USER', refId: userId, name: u?.fullName || `Utilisateur ${userId.slice(0, 8)}`, phone: u?.phone ?? null, email: u?.email ?? null }, m);
  }

  private async associationThirdParty(ledgerId: string, associationId: string, m: EntityManager) {
    let name = `Association ${associationId.slice(0, 8)}`;
    try {
      const [a] = await m.query('SELECT name FROM driver_associations WHERE id = ? LIMIT 1', [associationId]);
      if (a?.name) name = a.name;
    } catch {}
    return this.core.ensureThirdParty(ledgerId, { type: AccThirdPartyType.PARTNER, refType: 'ASSOCIATION', refId: associationId, name }, m);
  }

  // ═════════════════════ Gestion des schémas par Help ═════════════════════
  async listRules(ledgerId?: string) {
    const ledger = await this.core.getLedger(ledgerId);
    await this.ensureRules(ledger.id);
    const rows = await this.dataSource.query(
      `SELECT r.*, c.companyName AS companyName FROM acc_posting_rules r
         LEFT JOIN company c ON c.id ${C} = r.companyId ${C}
        WHERE r.ledgerId = ? ORDER BY r.sourceType, r.companyId IS NOT NULL, c.companyName`,
      [ledger.id],
    );
    const pending: Array<{ sourceType: string; n: string }> = await this.dataSource.query(
      `SELECT sourceType, COUNT(*) n FROM acc_entries WHERE ledgerId = ? AND origin = 'AUTO' AND status = 'PENDING' GROUP BY sourceType`,
      [ledger.id],
    );
    return {
      data: rows.map((r: any) => ({
        ...r,
        enabled: !!Number(r.enabled),
        vatApplicable: !!Number(r.vatApplicable),
        vatIncluded: !!Number(r.vatIncluded),
        commissionRate: r.commissionRate === null ? null : Number(r.commissionRate),
        pending: Number(pending.find((p) => p.sourceType === r.sourceType)?.n || 0),
        warning: r.mode === 'COMMISSION' && r.sourceType !== 'RIDE' && r.commissionRate === null && !r.companyId ? 'Taux de commission à paramétrer' : null,
      })),
      autoPosting: ledger.autoPosting,
      startDate: ledger.startDate,
      lastSyncAt: ledger.lastSyncAt,
      lastSyncResult: ledger.lastSyncResult,
    };
  }

  async upsertRule(dto: { ledgerId?: string; sourceType: string; companyId?: string | null; enabled?: boolean; mode?: string; commissionRate?: number | null; revenueAccount?: string; feeAccount?: string; vatApplicable?: boolean; vatIncluded?: boolean; activity?: string }, user: AccUserRef) {
    const ledger = await this.core.getLedger(dto.ledgerId);
    if (!(dto.sourceType in SOURCES)) throw new BadRequestException(`Opération inconnue. Valeurs : ${Object.keys(SOURCES).join(', ')}`);
    await this.ensureRules(ledger.id);
    for (const acc of [dto.revenueAccount, dto.feeAccount].filter(Boolean) as string[]) {
      const a = await this.core.findAccount(ledger.id, acc);
      if (!a || a.accountClass !== 7) throw new BadRequestException(`Le compte ${acc} doit être un compte de produits (classe 7) du plan.`);
    }
    if (dto.companyId) {
      const [c] = await this.dataSource.query('SELECT id, companyName AS name FROM company WHERE id = ? LIMIT 1', [dto.companyId]);
      if (!c) throw new NotFoundException('Entreprise introuvable.');
    }
    const m = this.dataSource.manager;
    let r = await m.findOne(AccPostingRuleEntity, { where: { ledgerId: ledger.id, sourceType: dto.sourceType, companyId: dto.companyId ? dto.companyId : IsNull() } });
    const general = await this.rule(ledger.id, dto.sourceType as SourceType, null, m);
    const patch: any = {};
    for (const k of ['enabled', 'mode', 'commissionRate', 'revenueAccount', 'feeAccount', 'vatApplicable', 'vatIncluded', 'activity'] as const) if ((dto as any)[k] !== undefined) patch[k] = (dto as any)[k];
    if (!r) {
      await m.insert(AccPostingRuleEntity, {
        ...general,
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
        companyId: dto.companyId,
        label: `${general.label} (entreprise)`,
        ...patch,
      } as any);
      r = await m.findOneOrFail(AccPostingRuleEntity, { where: { ledgerId: ledger.id, sourceType: dto.sourceType, companyId: dto.companyId as any } });
    } else if (Object.keys(patch).length) await m.update(AccPostingRuleEntity, r.id, patch);
    await this.core.audit(ledger.id, 'UPDATE', 'POSTING_RULE', r.id, user, dto);
    return { message: 'Schéma enregistré. Les écritures en attente seront recalculées au prochain passage.', data: await m.findOne(AccPostingRuleEntity, { where: { id: r.id } }) };
  }

  async deleteRule(id: string, user: AccUserRef) {
    const r = await this.dataSource.manager.findOne(AccPostingRuleEntity, { where: { id } });
    if (!r) throw new NotFoundException('Schéma introuvable.');
    if (!r.companyId) throw new BadRequestException('Le schéma général ne se supprime pas : désactivez-le.');
    await this.dataSource.manager.delete(AccPostingRuleEntity, id);
    await this.core.audit(r.ledgerId, 'DELETE', 'POSTING_RULE', id, user, r);
    return { message: "Schéma de l'entreprise supprimé : le schéma général s'applique." };
  }

  /** Aperçu : ce qui serait comptabilisé pour une opération (sans rien écrire) */
  async preview(type: string, id: string, ledgerId?: string) {
    if (!(type in SOURCES)) throw new BadRequestException('Opération inconnue.');
    const ledger = await this.core.getLedger(ledgerId);
    const row = await this.loadOne(type as SourceType, id);
    if (!row) throw new NotFoundException('Opération introuvable ou non payée.');
    let out: any = null;
    await this.dataSource
      .transaction(async (m) => {
        out = await this.build(ledger, type as SourceType, row, m);
        throw new Error('ROLLBACK');
      })
      .catch((e) => {
        if (e?.message !== 'ROLLBACK') throw e;
      });
    const entries = await this.dataSource.manager.find(AccEntryEntity, { where: { sourceType: type, sourceId: id }, order: { createdAt: 'ASC' } });
    return { data: { source: row, preview: out, entries } };
  }
}

interface Treasury {
  accountNumber: string;
  journalCode: string;
  label: string;
  holderThirdParty?: { id: string; accountNumber: string; name: string } | null;
}
