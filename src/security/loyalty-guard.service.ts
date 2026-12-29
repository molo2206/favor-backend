import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { SecurityAlertService } from './security-alert.service';

export type LoyaltyKind = 'CLIENT' | 'FOURNISSEUR';

export type LoyaltyCheckInput = {
  shipment: { id: string; trackingNumber?: string; currency?: string; status?: string; isPaid?: boolean; totalPrice?: number };
  kind: LoyaltyKind;
  fpayUserId: string;
  amount: number;
  currency: string;
  actorUserId?: string | null;
};

export type LoyaltyCheckResult = { ok: true; payoutId: string } | { ok: false; reason: string };

/**
 * 🛡️ FIDÉLITÉ SOUS CONTRÔLE (incident du 28/12/2026 : 500 USD versés sur de faux colis admin)
 *
 *  Une fidélité n'est versée que si TOUT est vrai :
 *   1. colis livré / récupéré (statut DELIVERED ou COLLECTED en base)            LOYALTY_REQUIRE_DELIVERED=true
 *   2. colis réellement payé : versements SUCCESS (shipment_payments) dans la devise de la fidélité,
 *      au moins égaux au prix du colis                                             LOYALTY_REQUIRE_PAID=true
 *   3. montant ≤ LOYALTY_MAX_PCT (20 %) de l'argent réellement encaissé sur ce colis
 *   4. montant ≤ plafond par colis et par bénéficiaire : LOYALTY_MAX_PER_SHIPMENT="USD:5,CDF:15000"
 *   5. une seule fidélité CLIENT et une seule FOURNISSEUR par colis (table loyalty_payouts, clé unique)
 *   6. compte F-Pay lié depuis au moins LOYALTY_MIN_LINK_DAYS (7) jours (historique fpay_link_history ;
 *      sans historique : compte Favor créé depuis au moins 7 jours)
 *   7. le bénéficiaire n'est pas la personne qui crée / modifie / valide le colis
 *  Les montants viennent du serveur (clientTotal / supplierTotal calculés à la tarification) et sont
 *  bornés par l'argent encaissé : un prix saisi à la main sans paiement ne rapporte rien.
 *  Refus → rien n'est versé, une ligne REFUSED est écrite et une alerte part.
 *  Montant ≥ LOYALTY_ALERT_AMOUNT (USD:5,CDF:15000) → alerte (sans blocage).
 */
@Injectable()
export class LoyaltyGuardService {
  private readonly logger = new Logger('LoyaltyGuard');

  constructor(
    private readonly dataSource: DataSource,
    private readonly alerts: SecurityAlertService,
  ) {}

  private bool(name: string, def: boolean) {
    const v = process.env[name];
    return v == null || v === '' ? def : String(v).toLowerCase() === 'true';
  }

  private num(name: string, def: number) {
    const v = Number(process.env[name]);
    return Number.isFinite(v) && v >= 0 && process.env[name] !== '' && process.env[name] != null ? v : def;
  }

  /** "USD:5,CDF:15000" → plafond pour la devise (défaut si absente) */
  private perCurrency(name: string, def: string, currency: string): number | null {
    const raw = String(process.env[name] ?? def);
    for (const part of raw.split(',')) {
      const [c, v] = part.split(':').map((s) => s.trim());
      if (c && c.toUpperCase() === String(currency).toUpperCase() && Number.isFinite(Number(v))) return Number(v);
    }
    return null;
  }

  private async log(i: LoyaltyCheckInput, status: string, reason: string | null, beneficiaryUserId: string | null, uniq: string | null) {
    const id = randomUUID();
    await this.dataSource.query(
      'INSERT INTO `loyalty_payouts` (`id`, `uniqKey`, `shipmentId`, `trackingNumber`, `kind`, `beneficiaryUserId`, `fpayUserId`, `amount`, `currency`, `status`, `reason`, `actorUserId`, `createdAt`, `updatedAt`) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())',
      [id, uniq, i.shipment.id, i.shipment.trackingNumber ?? null, i.kind, beneficiaryUserId, i.fpayUserId, i.amount, i.currency, status, reason ? reason.slice(0, 500) : null, i.actorUserId ?? null],
    );
    return id;
  }

  private async refuse(i: LoyaltyCheckInput, reason: string, beneficiaryUserId: string | null): Promise<LoyaltyCheckResult> {
    this.logger.warn(`⛔ Fidélité ${i.kind} refusée (${i.shipment.trackingNumber ?? i.shipment.id}, ${i.amount} ${i.currency}) : ${reason}`);
    await this.log(i, 'REFUSED', reason, beneficiaryUserId, null).catch((e) => this.logger.error(`loyalty_payouts : ${e?.message}`));
    await this.alerts.raise({
      type: 'LOYALTY_REFUSED',
      severity: 'WARNING',
      title: `Fidélité refusée : colis ${i.shipment.trackingNumber ?? i.shipment.id}`,
      message: `${i.kind === 'CLIENT' ? 'Client' : 'Fournisseur'} — ${i.amount} ${i.currency} non versés : ${reason}`,
      userId: beneficiaryUserId,
      details: { shipmentId: i.shipment.id, kind: i.kind, amount: i.amount, currency: i.currency, actor: i.actorUserId },
      dedupKey: `loyalty-refused:${i.shipment.id}:${i.kind}`,
    });
    return { ok: false, reason };
  }

  async check(i: LoyaltyCheckInput): Promise<LoyaltyCheckResult> {
    const amount = Number(i.amount) || 0;
    const currency = String(i.currency || 'USD').toUpperCase();
    if (amount <= 0) return { ok: false, reason: 'montant nul' };

    const [ben] = await this.dataSource.query('SELECT `id`, `createdAt` FROM `users` WHERE `userIdFpay` = ? LIMIT 1', [i.fpayUserId]);
    const beneficiaryUserId: string | null = ben?.id ?? null;
    if (!beneficiaryUserId) return this.refuse(i, 'compte F-Pay non lié à un compte Favor', null);

    // 7. Pas pour soi-même
    if (i.actorUserId && i.actorUserId === beneficiaryUserId) {
      return this.refuse(i, "le bénéficiaire est la personne qui enregistre le colis", beneficiaryUserId);
    }

    // État réel du colis en base
    const [sh] = await this.dataSource.query('SELECT `status`, `isPaid`, `totalPrice`, `currency` FROM `shipments` WHERE `id` = ? LIMIT 1', [i.shipment.id]);
    const status = String(sh?.status ?? i.shipment.status ?? '');

    // 1. Livré
    if (this.bool('LOYALTY_REQUIRE_DELIVERED', true) && !['DELIVERED', 'COLLECTED'].includes(status)) {
      return this.refuse(i, `colis pas encore livré (statut ${status || 'inconnu'})`, beneficiaryUserId);
    }

    // 2. Payé (argent réellement encaissé)
    const [paid] = await this.dataSource.query(
      "SELECT COALESCE(SUM(`amount`), 0) AS `paid` FROM `shipment_payments` WHERE `shipmentId` = ? AND `status` = 'SUCCESS' AND UPPER(`currency`) = ?",
      [i.shipment.id, currency],
    );
    const paidAmount = Number(paid?.paid) || 0;
    const price = Number(sh?.totalPrice ?? i.shipment.totalPrice) || 0;
    if (this.bool('LOYALTY_REQUIRE_PAID', true)) {
      if (paidAmount <= 0) return this.refuse(i, `aucun paiement encaissé en ${currency} sur ce colis`, beneficiaryUserId);
      if (price > 0 && paidAmount + 0.005 < price) return this.refuse(i, `colis payé partiellement (${paidAmount} / ${price} ${currency})`, beneficiaryUserId);
    }

    // 3. Proportion de l'argent encaissé
    const pct = this.num('LOYALTY_MAX_PCT', 20);
    if (pct > 0 && amount > (paidAmount * pct) / 100 + 0.005) {
      return this.refuse(i, `montant supérieur à ${pct} % de l'argent encaissé (${paidAmount} ${currency})`, beneficiaryUserId);
    }

    // 4. Plafond par colis
    const cap = this.perCurrency('LOYALTY_MAX_PER_SHIPMENT', 'USD:5,CDF:15000', currency);
    if (cap == null) return this.refuse(i, `pas de plafond défini pour la devise ${currency} (LOYALTY_MAX_PER_SHIPMENT)`, beneficiaryUserId);
    if (amount > cap + 0.005) return this.refuse(i, `montant au-dessus du plafond de ${cap} ${currency} par colis`, beneficiaryUserId);

    // 6. Ancienneté du lien F-Pay
    const days = this.num('LOYALTY_MIN_LINK_DAYS', 7);
    if (days > 0) {
      const [link] = await this.dataSource.query(
        "SELECT `createdAt` FROM `fpay_link_history` WHERE `userId` = ? AND `newFpayUserId` = ? AND `action` = 'LINK' ORDER BY `createdAt` DESC LIMIT 1",
        [beneficiaryUserId, i.fpayUserId],
      );
      const since = link?.createdAt ? new Date(link.createdAt) : ben?.createdAt ? new Date(ben.createdAt) : null;
      if (!since || Date.now() - since.getTime() < days * 86400000) {
        return this.refuse(i, `compte F-Pay lié depuis moins de ${days} jours`, beneficiaryUserId);
      }
    }

    // 5. Une seule fois par colis et par type (réservation atomique)
    const uniq = `${i.shipment.id}:${i.kind}`;
    let payoutId: string;
    try {
      payoutId = await this.log({ ...i, amount, currency }, 'RESERVED', null, beneficiaryUserId, uniq);
    } catch (e: any) {
      if (String(e?.code) === 'ER_DUP_ENTRY') return { ok: false, reason: 'fidélité déjà versée pour ce colis' };
      throw e;
    }

    const alertAt = this.perCurrency('LOYALTY_ALERT_AMOUNT', 'USD:5,CDF:15000', currency);
    if (alertAt != null && amount >= alertAt) {
      await this.alerts.raise({
        type: 'LOYALTY_LARGE',
        severity: 'WARNING',
        title: `Fidélité importante : ${amount} ${currency}`,
        message: `Colis ${i.shipment.trackingNumber ?? i.shipment.id} (${i.kind}) : ${amount} ${currency} vers le compte F-Pay ${i.fpayUserId}.`,
        userId: beneficiaryUserId,
        dedupKey: `loyalty-large:${uniq}`,
      });
    }
    return { ok: true, payoutId };
  }

  /** Après l'appel F-Pay : SENT, ou FAILED (la clé est libérée pour pouvoir réessayer) */
  async finish(payoutId: string, sent: boolean, info?: string) {
    await this.dataSource
      .query(
        sent
          ? "UPDATE `loyalty_payouts` SET `status` = 'SENT', `reason` = ?, `updatedAt` = UTC_TIMESTAMP() WHERE `id` = ?"
          : "UPDATE `loyalty_payouts` SET `status` = 'FAILED', `uniqKey` = NULL, `reason` = ?, `updatedAt` = UTC_TIMESTAMP() WHERE `id` = ?",
        [info ? String(info).slice(0, 500) : null, payoutId],
      )
      .catch((e) => this.logger.error(`loyalty_payouts : ${e?.message}`));
  }

  // ============================================================
  // Historique des liaisons F-Pay
  // ============================================================
  async recordLink(userId: string, oldFpayUserId: string | null, newFpayUserId: string | null, action: 'LINK' | 'UNLINK', ip?: string | null) {
    await this.dataSource
      .query(
        'INSERT INTO `fpay_link_history` (`id`, `userId`, `oldFpayUserId`, `newFpayUserId`, `action`, `ip`, `createdAt`) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())',
        [randomUUID(), userId, oldFpayUserId || null, newFpayUserId || null, action, ip ? String(ip).slice(0, 45) : null],
      )
      .catch((e) => this.logger.error(`fpay_link_history : ${e?.message}`));

    const changed = action === 'UNLINK' || (oldFpayUserId && oldFpayUserId !== newFpayUserId);
    const [u] = await this.dataSource.query('SELECT `email`, `phone`, `role` FROM `users` WHERE `id` = ? LIMIT 1', [userId]).catch(() => []);
    await this.alerts.raise({
      type: changed ? 'FPAY_LINK_CHANGED' : 'FPAY_LINKED',
      severity: changed ? 'CRITICAL' : 'INFO',
      title: action === 'UNLINK' ? 'Compte F-Pay délié' : changed ? 'Compte F-Pay remplacé' : 'Compte F-Pay lié',
      message: `${u?.email ?? u?.phone ?? userId} (${u?.role ?? '?'}) : ${oldFpayUserId || '—'} → ${newFpayUserId || '—'}`,
      userId,
      ip: ip ?? null,
      dedupKey: `fpay-link:${userId}:${newFpayUserId ?? 'none'}`,
    });
  }
}
