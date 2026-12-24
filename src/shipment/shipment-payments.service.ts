import { BadRequestException, ForbiddenException, forwardRef, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { UserRole } from 'src/users/enum/user-role-enum';
import { OperationEntity } from 'src/operation/entity/operation.entity';
import { OperationStatus } from 'src/operation/enum/operation.status.enum';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { FilesService } from 'src/files/files.service';
import { PermissionHelper } from 'src/users/utility/helpers/permission.helper';
import { Shipment } from './entity/shipment.entity';
import { ShipmentPaymentEntity, ShipmentPaymentMethod, ShipmentPaymentStatus } from './entity/shipment-payment.entity';
import { CancelShipmentPaymentDto, CreateShipmentPartialPaymentDto, ShipmentPaymentsQueryDto } from './dto/shipment-partial-payment.dto';
import { ShipmentService } from './shipment.service';

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;
const ADMIN_ROLES = [UserRole.ADMIN, UserRole.SUPER_ADMIN];

/**
 * 💵 PAIEMENTS PARTIELS de l'expédition d'un shipment.
 *  - Montant dû : shippingPrice, dans la devise du shipment. Le ramassage n'est pas concerné.
 *  - Encaissé par un admin Help (ADMIN / SUPER_ADMIN) ou par l'agence qui a émis / reçoit le colis
 *    (permission SHIPMENTS « canUpdate » ; elle ne choisit que les branches de son entreprise) :
 *      MANUAL (cash, banque…) ou MOBILE_MONEY reçu sur le téléphone, avec la capture en preuve.
 *  - Tout est côté Help : le client ne voit pas les versements et n'est pas prévenu.
 *  - Soldé : shipment payé, PIN déjà envoyé gardé. La fidélité n'est PAS payée ici (elle l'est à la création).
 *  - Les mêmes peuvent annuler un versement saisi par erreur (tant que le shipment n'est pas soldé).
 */
@Injectable()
export class ShipmentPaymentsService {
  private readonly logger = new Logger('ShipmentPayments');

  constructor(
    private readonly dataSource: DataSource,
    private readonly files: FilesService,
    private readonly permissions: PermissionHelper,
    @Inject(forwardRef(() => ShipmentService)) private readonly shipments: ShipmentService,
  ) {}

  private get m() {
    return this.dataSource.manager;
  }

  private ref(prefix: string) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1_000_000).toString().padStart(6, '0')}`;
  }

  private isAdmin(u: UserEntity) {
    return ADMIN_ROLES.includes((u as any)?.role);
  }

  /**
   * Qui peut voir / encaisser / annuler les versements d'un shipment :
   *  - ADMIN / SUPER_ADMIN (Help) : tous les shipments ;
   *  - AGENCE : utilisateur dont l'entreprise ACTIVE a émis ou reçoit le colis
   *    (pickupCompanyId, shippingCompanyId ou deliveryCompanyId) ET qui a la permission SHIPMENTS « canUpdate ».
   */
  private async access(u: UserEntity, s: Shipment): Promise<'ADMIN' | 'AGENCY' | null> {
    if (this.isAdmin(u)) return 'ADMIN';
    const cid = (u as any)?.activeCompanyId;
    if (!cid) return null;
    const companies = [s.pickupCompanyId, s.shippingCompanyId, s.deliveryCompanyId].filter(Boolean);
    if (!companies.includes(cid)) return null;
    try {
      return (await this.permissions.hasPermissionOnResource(u, 'SHIPMENTS', 'canUpdate')) ? 'AGENCY' : null;
    } catch {
      return null;
    }
  }

  private async mustAccess(u: UserEntity, s: Shipment) {
    const a = await this.access(u, s);
    if (!a) throw new ForbiddenException("Vous n'avez pas accès aux paiements de ce shipment (agence émettrice ou destinataire avec la permission de modifier les shipments).");
    return a;
  }

  private async load(id: string) {
    const s = await this.m.findOne(Shipment, { where: { id } });
    if (!s) throw new NotFoundException('Shipment introuvable.');
    return s;
  }

  private summary(s: Shipment) {
    const due = r2(s.shippingPrice);
    const paid = s.paid ? Math.max(r2(s.amountPaid), due) : r2(s.amountPaid);
    return {
      currency: s.currency || 'USD',
      amountDue: due,
      amountPaid: paid,
      balanceDue: s.paid ? 0 : Math.max(0, r2(due - paid)),
      paymentStatus: s.paid ? 'PAID' : s.paymentStatus || (paid > 0 ? 'PARTIAL' : 'UNPAID'),
      paid: !!s.paid,
    };
  }

  // ============================================================
  // LECTURE
  // ============================================================
  async list(shipmentId: string, user: UserEntity) {
    const s = await this.load(shipmentId);
    await this.mustAccess(user, s);
    const rows = await this.m.find(ShipmentPaymentEntity, { where: { shipmentId }, order: { createdAt: 'ASC' } });
    const ids = [...new Set(rows.flatMap((p) => [p.collectedById, p.cancelledById]).filter(Boolean) as string[])];
    const names = new Map<string, string>();
    if (ids.length) {
      const us = await this.m.query(`SELECT id, fullName FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
      us.forEach((x: any) => names.set(String(x.id), x.fullName));
    }
    const branches = await this.branchesOf(rows.map((p) => p.branchId));
    // Total payé par branche (versements confirmés)
    const byBranch = new Map<string, { branchId: string | null; branchName: string; amount: number; count: number }>();
    for (const p of rows.filter((x) => x.status === ShipmentPaymentStatus.SUCCESS)) {
      const k = p.branchId || '-';
      const cur = byBranch.get(k) || { branchId: p.branchId ?? null, branchName: p.branchName || 'Branche non précisée', amount: 0, count: 0 };
      cur.amount = r2(cur.amount + Number(p.amount));
      cur.count += 1;
      byBranch.set(k, cur);
    }
    return {
      message: 'Paiements du shipment.',
      data: {
        shipmentId: s.id,
        trackingNumber: s.trackingNumber,
        ...this.summary(s),
        byBranch: [...byBranch.values()],
        canCollect: !s.paid,
        canCancel: !s.paid,
        payments: rows.map((p) => ({
          ...p,
          amount: r2(p.amount),
          collectedByName: p.collectedById ? names.get(p.collectedById) ?? null : null,
          cancelledByName: p.cancelledById ? names.get(p.cancelledById) ?? null : null,
          branchName: (p.branchId ? branches.get(p.branchId)?.branchName : null) ?? p.branchName ?? null,
          branchCity: p.branchId ? branches.get(p.branchId)?.branchCity ?? null : null,
        })),
      },
    };
  }

  // ============================================================
  // TOUS LES VERSEMENTS (admin) : filtres + totaux
  // ============================================================
  async listAll(q: ShipmentPaymentsQueryDto, user: UserEntity) {
    if (!this.isAdmin(user)) throw new ForbiddenException('Seul un admin peut voir les versements de tous les shipments.');
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 20));
    const where: string[] = [];
    const params: any[] = [];
    const status = q.status || 'SUCCESS';
    if (status !== 'ALL') { where.push('sp.status = ?'); params.push(status); }
    if (q.from) { where.push('COALESCE(sp.paidAt, sp.createdAt) >= ?'); params.push(`${q.from.slice(0, 10)} 00:00:00`); }
    if (q.to) { where.push('COALESCE(sp.paidAt, sp.createdAt) <= ?'); params.push(`${q.to.slice(0, 10)} 23:59:59.999999`); }
    if (q.branchId) { where.push('sp.branchId = ?'); params.push(q.branchId); }
    if (q.method) { where.push('sp.method = ?'); params.push(q.method); }
    if (q.currency) { where.push('sp.currency = ?'); params.push(q.currency.toUpperCase()); }
    if (q.collectedById) { where.push('sp.collectedById = ?'); params.push(q.collectedById); }
    if (q.search?.trim()) {
      const like = `%${q.search.trim()}%`;
      where.push('(s.trackingNumber LIKE ? OR s.clientName LIKE ? OR s.clientPhone LIKE ? OR sp.reference LIKE ? OR sp.transactionReference LIKE ?)');
      params.push(like, like, like, like, like);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    // Totaux : seulement l'argent réellement encaissé (les versements annulés ne comptent pas, sauf si on filtre les annulés)
    const tw = status === 'ALL' ? (where.length ? `${w} AND sp.status = 'SUCCESS'` : "WHERE sp.status = 'SUCCESS'") : w;
    const from = `FROM shipment_payments sp
      JOIN shipments s ON s.id = sp.shipmentId COLLATE utf8mb4_unicode_ci
      LEFT JOIN branches b ON b.id = sp.branchId COLLATE utf8mb4_unicode_ci
      LEFT JOIN cities c ON c.id = b.cityId COLLATE utf8mb4_unicode_ci
      LEFT JOIN users u ON u.id = sp.collectedById COLLATE utf8mb4_unicode_ci
      LEFT JOIN users cu ON cu.id = sp.cancelledById COLLATE utf8mb4_unicode_ci`;
    // (COLLATE : les tables n'ont pas toutes le même interclassement sur favor_db)
    const [rows, count, byBranch, byMethod, byCurrency] = await Promise.all([
      this.m.query(
        `SELECT sp.id, sp.reference, sp.shipmentId, s.trackingNumber, s.clientName, s.clientPhone,
                sp.amount, sp.currency, sp.method, sp.provider, sp.phone, sp.transactionReference, sp.proofUrl, sp.note,
                sp.status, sp.paidAt, sp.createdAt, sp.branchId,
                COALESCE(b.name, sp.branchName) AS branchName, c.name AS branchCity,
                sp.collectedById, u.fullName AS collectedByName,
                sp.cancelledAt, sp.cancelledById, cu.fullName AS cancelledByName, sp.cancelReason,
                s.shippingPrice AS amountDue, s.amountPaid AS shipmentAmountPaid, s.balanceDue AS shipmentBalanceDue, s.paymentStatus AS shipmentPaymentStatus
           ${from} ${w}
          ORDER BY COALESCE(sp.paidAt, sp.createdAt) DESC
          LIMIT ? OFFSET ?`,
        [...params, limit, (page - 1) * limit],
      ),
      this.m.query(`SELECT COUNT(*) AS n ${from} ${w}`, params),
      this.m.query(
        `SELECT sp.branchId, COALESCE(b.name, sp.branchName, 'Branche non précisée') AS branchName, c.name AS branchCity, sp.currency, SUM(sp.amount) AS amount, COUNT(*) AS count
           ${from} ${tw} GROUP BY sp.branchId, COALESCE(b.name, sp.branchName, 'Branche non précisée'), c.name, sp.currency ORDER BY amount DESC`,
        params,
      ),
      this.m.query(`SELECT sp.method, sp.currency, SUM(sp.amount) AS amount, COUNT(*) AS count ${from} ${tw} GROUP BY sp.method, sp.currency`, params),
      this.m.query(`SELECT sp.currency, SUM(sp.amount) AS amount, COUNT(*) AS count ${from} ${tw} GROUP BY sp.currency`, params),
    ]);
    const num = (x: any) => ({ ...x, amount: r2(x.amount), count: Number(x.count) });
    const total = Number(count[0]?.n || 0);
    return {
      message: 'Versements des shipments.',
      data: rows.map((x: any) => ({
        ...x,
        amount: r2(x.amount),
        amountDue: x.amountDue == null ? null : r2(x.amountDue),
        shipmentAmountPaid: r2(x.shipmentAmountPaid),
        shipmentBalanceDue: x.shipmentBalanceDue == null ? null : r2(x.shipmentBalanceDue),
      })),
      totals: { byCurrency: byCurrency.map(num), byBranch: byBranch.map(num), byMethod: byMethod.map(num) },
      meta: { page, limit, total, hasMore: page * limit < total },
    };
  }

  // ============================================================
  // BRANCHES : où le montant est payé
  // ============================================================
  /** Branches que l'on peut choisir : admin → TOUTES ; agence → seulement celles de son entreprise active */
  private async allowedBranches(user: UserEntity, branchId?: string, scope: 'ADMIN' | 'AGENCY' = 'ADMIN') {
    const params: any[] = [];
    let sql = `SELECT b.id, b.name, ci.name AS cityName, b.company_id AS companyId, c.companyName
                 FROM branches b
                 LEFT JOIN cities ci ON ci.id = b.cityId
                 LEFT JOIN company c ON c.id = b.company_id
                WHERE 1 = 1`;
    if (scope === 'AGENCY') {
      sql += ' AND b.company_id = ?';
      params.push((user as any)?.activeCompanyId || '-');
    }
    if (branchId) {
      sql += ' AND b.id = ?';
      params.push(branchId);
    }
    sql += ' ORDER BY b.name LIMIT 2000';
    const rows = await this.m.query(sql, params);
    return rows.map((b: any) => ({
      id: String(b.id),
      name: b.name,
      cityName: b.cityName ?? null,
      label: b.cityName && String(b.cityName).toLowerCase() !== String(b.name).toLowerCase() ? `${b.name} (${b.cityName})` : b.name,
      companyId: b.companyId ?? null,
      companyName: b.companyName ?? null,
    }));
  }

  async branches(shipmentId: string, user: UserEntity) {
    const s = await this.load(shipmentId);
    const scope = await this.mustAccess(user, s);
    return { message: 'Branches où le montant peut être payé.', data: await this.allowedBranches(user, undefined, scope) };
  }

  // ============================================================
  // ENCAISSER UN VERSEMENT
  // ============================================================
  async create(shipmentId: string, dto: CreateShipmentPartialPaymentDto, proof: Express.Multer.File | undefined, user: UserEntity, lang = 'fr') {
    const s0 = await this.load(shipmentId);
    const scope = await this.mustAccess(user, s0);
    const mobile = dto.method === 'MOBILE_MONEY';
    if (mobile && !proof) throw new BadRequestException('Mobile Money : joignez la capture du paiement en preuve (champ « proof »).');
    if (mobile && !dto.provider?.trim()) throw new BadRequestException("Mobile Money : indiquez l'opérateur (provider).");
    if (proof && !/^image\/|application\/pdf/.test(String(proof.mimetype || ''))) throw new BadRequestException('La preuve doit être une image ou un PDF.');
    const amount = r2(dto.amount);
    const [branch] = await this.allowedBranches(user, dto.branchId, scope);
    if (!branch) throw new BadRequestException(scope === 'AGENCY' ? 'Branche introuvable dans votre entreprise.' : 'Branche introuvable.');

    // Contrôle rapide avant l'envoi de la preuve
    if (s0.paid) throw new BadRequestException('Ce shipment est déjà payé en entier.');
    const proofUrl = proof ? await this.upload(proof) : null;

    // Contrôle du reste à payer sous verrou : deux versements en même temps ne dépassent pas le dû
    const payment = await this.dataSource.transaction(async (m) => {
      const s = await m.findOne(Shipment, { where: { id: shipmentId }, lock: { mode: 'pessimistic_write' } });
      if (!s) throw new NotFoundException('Shipment introuvable.');
      if (s.paid) throw new BadRequestException('Ce shipment est déjà payé en entier.');
      if (s.shippingPrice === null || s.shippingPrice === undefined || !(Number(s.shippingPrice) > 0)) {
        throw new BadRequestException("Ce shipment n'a pas encore de prix d'expédition.");
      }
      const available = r2(Number(s.shippingPrice) - Number(s.amountPaid || 0));
      if (available <= 0) throw new BadRequestException('Rien à payer sur ce shipment.');
      if (amount > available) throw new BadRequestException(`Le montant dépasse le reste à payer (${available} ${s.currency || 'USD'}).`);
      const p = await m.save(
        ShipmentPaymentEntity,
        m.create(ShipmentPaymentEntity, {
          reference: this.ref('SPY'),
          shipmentId: s.id,
          amount,
          currency: s.currency || 'USD',
          method: mobile ? ShipmentPaymentMethod.MOBILE_MONEY : ShipmentPaymentMethod.MANUAL,
          provider: mobile ? dto.provider!.trim().toUpperCase() : dto.provider?.trim().toUpperCase() || 'CASH',
          phone: dto.phone?.trim().replace(/^\+/, '') || null,
          transactionReference: dto.reference?.trim() || null,
          proofUrl,
          branchId: branch.id,
          branchName: String(branch.label).slice(0, 200),
          note: dto.note?.trim() || null,
          status: ShipmentPaymentStatus.SUCCESS,
          paidAt: new Date(),
          collectedById: user.id,
        }),
      );
      await this.recompute(s, m);
      await m.save(OperationEntity, m.create(OperationEntity, {
        debit: amount,
        credit: 0,
        shipmentId: s.id,
        designation: `Versement ${p.reference} — shipment ${s.trackingNumber} — ${branch.label}`.slice(0, 250),
        status: OperationStatus.ACCEPTED,
        userId: user.id,
        paymentMethod: mobile ? PaymentMethod.MOBILE_MONEY : this.manualMethod(p.provider),
        provider: p.provider ?? undefined,
        reference: p.reference,
      } as any));
      return p;
    });

    const br = payment.branchId ? (await this.branchesOf([payment.branchId])).get(payment.branchId) : undefined;
    Object.assign(payment, { branchName: br?.branchName ?? payment.branchName ?? null, branchCity: br?.branchCity ?? null });
    const s = await this.load(shipmentId);
    if (s.paymentStatus === 'PAID' && !s.paid) {
      // Dernier versement : shipment payé, PIN déjà envoyé gardé, SMS de confirmation — SANS fidélité
      try {
        await this.shipments.completeShipmentCollection(s.id, user, r2(s.shippingPrice), lang, { recordOperation: false, loyalty: false, keepPin: true, notifyClient: false });
      } catch (e: any) {
        this.logger.error(`Fin d'encaissement du shipment ${s.trackingNumber} : ${e?.message}`);
      }
      const done = await this.load(s.id);
      return { message: 'Versement enregistré. Le shipment est payé en entier.', data: { payment, ...this.summary(done) } };
    }
    return { message: 'Versement enregistré.', data: { payment, ...this.summary(s) } };
  }

  /** Nom de la branche et de sa ville, par id */
  private async branchesOf(ids: (string | null | undefined)[]) {
    const list = [...new Set(ids.filter(Boolean) as string[])];
    const map = new Map<string, { branchName: string | null; branchCity: string | null }>();
    if (!list.length) return map;
    const rows = await this.m.query(
      `SELECT b.id, b.name AS branchName, c.name AS branchCity FROM branches b LEFT JOIN cities c ON c.id = b.cityId WHERE b.id IN (${list.map(() => '?').join(',')})`,
      list,
    );
    rows.forEach((r: any) => map.set(String(r.id), { branchName: r.branchName ?? null, branchCity: r.branchCity ?? null }));
    return map;
  }

  private async upload(file: Express.Multer.File): Promise<string> {
    try {
      const up: any = await this.files.uploadFile(file, 'shipment-payments', 'default');
      const url = up?.data ?? up?.url;
      if (!url) throw new Error('Aucune adresse retournée.');
      return String(url);
    } catch (e: any) {
      throw new BadRequestException(`Envoi de la preuve impossible : ${e?.message || e}`);
    }
  }

  private manualMethod(provider?: string | null): PaymentMethod {
    const p = String(provider || '').toUpperCase();
    if (p === 'BANK') return PaymentMethod.BANK;
    if (p === 'CASH' || !p) return PaymentMethod.CASH;
    return PaymentMethod.MANUAL;
  }

  private async recompute(sh: Shipment, m: EntityManager) {
    const r = await m.query('SELECT COALESCE(SUM(amount),0) AS s FROM shipment_payments WHERE shipmentId = ? AND status = ?', [sh.id, ShipmentPaymentStatus.SUCCESS]);
    const paid = r2(r[0]?.s);
    const due = r2(sh.shippingPrice);
    sh.amountPaid = paid;
    sh.balanceDue = Math.max(0, r2(due - paid));
    sh.paymentStatus = paid <= 0 ? 'UNPAID' : paid + 0.001 >= due ? 'PAID' : 'PARTIAL';
    await m.update(Shipment, { id: sh.id }, { amountPaid: sh.amountPaid, balanceDue: sh.balanceDue, paymentStatus: sh.paymentStatus } as any);
  }

  // ============================================================
  // ANNULER UN VERSEMENT (admin)
  // ============================================================
  async cancel(shipmentId: string, paymentId: string, dto: CancelShipmentPaymentDto, user: UserEntity) {
    await this.mustAccess(user, await this.load(shipmentId));
    const res = await this.dataSource.transaction(async (m) => {
      const sh = await m.findOne(Shipment, { where: { id: shipmentId }, lock: { mode: 'pessimistic_write' } });
      if (!sh) throw new NotFoundException('Shipment introuvable.');
      if (sh.paid) throw new BadRequestException('Shipment déjà soldé : le versement ne peut plus être annulé.');
      const p = await m.findOne(ShipmentPaymentEntity, { where: { id: paymentId, shipmentId } });
      if (!p) throw new NotFoundException('Versement introuvable.');
      if (p.status !== ShipmentPaymentStatus.SUCCESS) throw new BadRequestException('Ce versement est déjà annulé.');
      await m.update(ShipmentPaymentEntity, { id: p.id }, { status: ShipmentPaymentStatus.CANCELLED, cancelledAt: new Date(), cancelledById: user.id, cancelReason: dto.reason.trim() });
      await this.recompute(sh, m);
      // Écriture inverse dans les opérations
      await m.save(OperationEntity, m.create(OperationEntity, {
        debit: 0,
        credit: r2(p.amount),
        shipmentId: sh.id,
        designation: `Annulation du versement ${p.reference} — shipment ${sh.trackingNumber} : ${dto.reason.trim()}`.slice(0, 250),
        status: OperationStatus.ACCEPTED,
        userId: user.id,
        paymentMethod: p.method === ShipmentPaymentMethod.MOBILE_MONEY ? PaymentMethod.MOBILE_MONEY : this.manualMethod(p.provider),
        provider: p.provider ?? undefined,
        reference: this.ref('OP'),
      } as any));
      return sh;
    });
    return { message: 'Versement annulé.', data: this.summary(res) };
  }
}
