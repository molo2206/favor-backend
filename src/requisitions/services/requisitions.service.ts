import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { In } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { FilesService } from 'src/files/files.service';
import { ClientRequisition } from '../entities/requisition.entity';
import { ClientRequisitionItem } from '../entities/requisition-item.entity';
import { ClientRequisitionOffer, RequisitionOfferLine } from '../entities/requisition-offer.entity';
import { ClientRequisitionPayment } from '../entities/requisition-payment.entity';
import { ClientRequisitionEvent } from '../entities/requisition-event.entity';
import {
  REQ_EDITABLE, REQ_OPEN, RequisitionChannel, RequisitionItemStatus, RequisitionOfferStatus, RequisitionPaymentStatus, RequisitionStatus,
} from '../requisitions.enums';
import {
  AdminCreateRequisitionDto, AdminRequisitionsQueryDto, AdminUpdateRequisitionDto, AssignRequisitionDto, CreateOfferDto, CreateRequisitionDto,
  DeliverRequisitionDto, MyRequisitionsQueryDto, REQUISITION_STATUSES, RequisitionCommentDto, RequisitionItemDto, RequisitionStatsQueryDto,
  UpdateRequisitionDto, UpdateRequisitionItemDto,
} from '../dto/requisitions.dto';
import { AvailableRequisitionsQueryDto, ResendRequisitionDto, AddItemSupplierDto, UpdateItemSupplierDto } from '../dto/requisitions.dto';
import { ClientRequisitionItemSupplier } from '../entities/requisition-item-supplier.entity';
import { RequisitionSupplier } from '../entities/requisition-supplier.entity';
import { RequisitionsCommonService, r2, reqPage, reqReference } from './requisitions-common.service';
import { RequisitionSuppliersService } from './requisition-suppliers.service';

const MAX_PHOTOS_PER_ITEM = 5;

const STATUS_LABEL: Record<string, string> = {
  NEW: 'Nouvelle', IN_PROGRESS: 'En recherche', OFFER_SENT: 'Offre envoyée', ACCEPTED: 'Offre acceptée',
  PAID: 'Payée', DELIVERED: 'Livrée', NOT_FOUND: 'Produits introuvables', CANCELLED: 'Annulée',
};

/**
 * 🛒 RÉQUISITIONS DES CLIENTS
 * Le client (ou un agent pour lui) demande un ou plusieurs produits, en texte libre, en précisant pour chacun
 * où le chercher. Le back-office (permission de gestion des commandes) cherche, envoie une ou plusieurs offres,
 * le client accepte, paie en entier (FPay, Mobile Money ou paiement manuel), puis la demande est livrée.
 */
@Injectable()
export class RequisitionsService {
  constructor(
    private readonly common: RequisitionsCommonService,
    private readonly files: FilesService,
    private readonly suppliers: RequisitionSuppliersService,
  ) {}

  private get m() {
    return this.common.m;
  }

  // ============================================================
  // OUTILS
  // ============================================================
  private cleanItems(items: RequisitionItemDto[], requisitionId: string) {
    return items.map((it, i) =>
      this.m.create(ClientRequisitionItem, {
        requisitionId,
        name: it.name.trim(),
        description: it.description?.trim() || null,
        quantity: it.quantity ?? 1,
        searchLocation: it.searchLocation?.trim() || null,
        searchNote: it.searchNote?.trim() || null,
        exampleUrl: it.exampleUrl?.trim() || null,
        photos: [],
        status: RequisitionItemStatus.PENDING,
        position: i,
      }),
    );
  }

  private statuses(value?: string): string[] {
    return String(value || '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => REQUISITION_STATUSES.includes(s));
  }

  /** Détail complet ; `forClient` masque les notes internes et l'historique interne */
  /**
   * Détail. `forClient` masque les notes internes, les fournisseurs des offres et l'historique interne.
   * `foundFor` : vue d'une entreprise (service commercial) → seulement SES fournisseurs trouvés.
   */
  async detailData(r: ClientRequisition, forClient: boolean, foundFor?: string) {
    const [items, offers, payments, events] = await Promise.all([
      this.m.find(ClientRequisitionItem, { where: { requisitionId: r.id }, order: { position: 'ASC' } }),
      this.m.find(ClientRequisitionOffer, {
        where: forClient ? { requisitionId: r.id, status: In([RequisitionOfferStatus.PROPOSED, RequisitionOfferStatus.ACCEPTED, RequisitionOfferStatus.DECLINED]) } : { requisitionId: r.id },
        order: { createdAt: 'DESC' },
      }),
      this.m.find(ClientRequisitionPayment, { where: { requisitionId: r.id }, order: { createdAt: 'DESC' } }),
      this.m.find(ClientRequisitionEvent, { where: forClient ? { requisitionId: r.id, visibleToClient: true } : { requisitionId: r.id }, order: { createdAt: 'DESC' }, take: 200 }),
    ]);
    const names = await this.common.userNames([r.assignedToId, r.clientUserId, ...events.map((e) => e.userId), ...payments.map((p) => p.validatedById)]);
    const today = new Date().toISOString().slice(0, 10);
    // Fournisseurs trouvés par produit : réservé à l'équipe (jamais au client ni au service commercial)
    const found = foundFor ? await this.itemSuppliersOf(r.id, foundFor) : forClient ? [] : await this.itemSuppliersOf(r.id);
    return {
      ...r,
      statusLabel: STATUS_LABEL[r.status] ?? r.status,
      client: r.clientUserId ? names.get(r.clientUserId) ?? null : null,
      assignedTo: !forClient && r.assignedToId ? names.get(r.assignedToId) ?? null : undefined,
      items: forClient
        ? items.map(({ staffNote, ...x }) => (foundFor ? { ...x, suppliersFound: found.filter((f) => f.itemId === x.id) } : x))
        : items.map((it) => ({ ...it, suppliersFound: found.filter((f) => f.itemId === it.id) })),
      // Le client (et le service commercial) ne voient pas les fournisseurs : ton carnet reste à toi
      offers: offers.map((o) => ({
        ...o,
        lines: forClient ? (o.lines || []).map(({ supplierId, supplierName, note, ...l }) => l) : o.lines,
        expired: o.status === RequisitionOfferStatus.PROPOSED && !!o.validUntil && String(o.validUntil).slice(0, 10) < today,
      })),
      payments: forClient
        ? payments.filter((p) => p.status !== RequisitionPaymentStatus.FAILED || p.userId === r.clientUserId).map(({ validatedById, ...p }) => p)
        : payments.map((p) => ({ ...p, validatedBy: p.validatedById ? names.get(p.validatedById)?.fullName ?? null : null })),
      isPaid: payments.some((p) => p.status === RequisitionPaymentStatus.SUCCESS),
      history: events.map((e) => ({ ...e, userName: e.userId ? names.get(e.userId)?.fullName ?? null : null })),
    };
  }

  private async ownOrFail(id: string, user: UserEntity) {
    const r = await this.common.load(id);
    if (r.clientUserId !== user.id) throw new NotFoundException('Réquisition introuvable.');
    return r;
  }

  private async savePhotos(item: ClientRequisitionItem, files: Express.Multer.File[]) {
    if (!files?.length) throw new BadRequestException('Aucune photo envoyée (champ « photos »).');
    const current = item.photos || [];
    if (current.length + files.length > MAX_PHOTOS_PER_ITEM) throw new BadRequestException(`${MAX_PHOTOS_PER_ITEM} photos au maximum par produit.`);
    const urls: string[] = [];
    for (const f of files) {
      if (!/^image\//.test(f.mimetype || '')) throw new BadRequestException('Les photos doivent être des images.');
      const up: any = await this.files.uploadFile(f, 'requisitions', 'product');
      if (typeof up?.data !== 'string') throw new BadRequestException("Une photo n'a pas pu être enregistrée.");
      urls.push(up.data);
    }
    item.photos = [...current, ...urls];
    return this.m.save(ClientRequisitionItem, item);
  }

  private async removePhoto(item: ClientRequisitionItem, url: string) {
    item.photos = (item.photos || []).filter((p) => p !== url);
    return this.m.save(ClientRequisitionItem, item);
  }

  private async replaceItems(r: ClientRequisition, items: RequisitionItemDto[]) {
    await this.m.delete(ClientRequisitionItem, { requisitionId: r.id });
    await this.m.save(ClientRequisitionItem, this.cleanItems(items, r.id));
  }

  // ============================================================
  // CLIENT (application)
  // ============================================================
  async create(dto: CreateRequisitionDto, user: UserEntity) {
    const r = await this.m.save(
      ClientRequisition,
      this.m.create(ClientRequisition, {
        reference: reqReference('REQ'),
        clientUserId: user.id,
        clientName: (user as any).fullName ?? null,
        clientPhone: dto.clientPhone || (user as any).phone || null,
        clientEmail: (user as any).email ?? null,
        title: dto.title?.trim() || null,
        deliveryCity: dto.deliveryCity?.trim() || null,
        deliveryAddress: dto.deliveryAddress?.trim() || null,
        budgetMax: dto.budgetMax ?? null,
        neededBy: dto.neededBy ? dto.neededBy.slice(0, 10) : null,
        note: dto.note?.trim() || null,
        channel: RequisitionChannel.APP,
        status: RequisitionStatus.NEW,
        createdById: user.id,
      }),
    );
    await this.m.save(ClientRequisitionItem, this.cleanItems(dto.items, r.id));
    await this.common.event(r.id, 'CREATED', `Demande créée (${dto.items.length} produit(s)).`, user.id);
    return { message: 'Votre demande a été envoyée. Nous recherchons vos produits.', data: await this.detailData(r, true) };
  }

  /**
   * 🔁 Renvoyer une ancienne réquisition (livrée, introuvable ou annulée) :
   * une NOUVELLE demande est créée avec les mêmes produits (photos et lieux de recherche compris),
   * en gardant le lien vers l'ancienne. Les champs envoyés remplacent ceux de l'ancienne.
   */
  async resend(id: string, dto: ResendRequisitionDto, user: UserEntity) {
    const old = await this.ownOrFail(id, user);
    const closed = [RequisitionStatus.DELIVERED, RequisitionStatus.NOT_FOUND, RequisitionStatus.CANCELLED];
    if (!closed.includes(old.status)) {
      throw new BadRequestException('Cette demande est encore en cours : seule une demande livrée, introuvable ou annulée peut être renvoyée.');
    }
    let items = await this.m.find(ClientRequisitionItem, { where: { requisitionId: old.id }, order: { position: 'ASC' } });
    if (dto.itemIds?.length) {
      const keep = new Set(dto.itemIds);
      items = items.filter((i) => keep.has(i.id));
    }
    if (!items.length) throw new BadRequestException('Aucun produit à renvoyer.');
    const qty = dto.quantities || {};
    const r = await this.m.save(
      ClientRequisition,
      this.m.create(ClientRequisition, {
        reference: reqReference('REQ'),
        clientUserId: user.id,
        clientName: old.clientName ?? (user as any).fullName ?? null,
        clientPhone: old.clientPhone ?? (user as any).phone ?? null,
        clientEmail: old.clientEmail ?? (user as any).email ?? null,
        title: dto.title !== undefined ? dto.title?.trim() || null : old.title ?? null,
        deliveryCity: dto.deliveryCity !== undefined ? dto.deliveryCity?.trim() || null : old.deliveryCity ?? null,
        deliveryAddress: dto.deliveryAddress !== undefined ? dto.deliveryAddress?.trim() || null : old.deliveryAddress ?? null,
        budgetMax: dto.budgetMax !== undefined ? dto.budgetMax : old.budgetMax ?? null,
        neededBy: dto.neededBy ? dto.neededBy.slice(0, 10) : null,
        note: dto.note !== undefined ? dto.note?.trim() || null : old.note ?? null,
        channel: RequisitionChannel.APP,
        status: RequisitionStatus.NEW,
        sourceRequisitionId: old.id,
        createdById: user.id,
      }),
    );
    await this.m.save(
      ClientRequisitionItem,
      items.map((it, i) => {
        const q = Number(qty[it.id]);
        return this.m.create(ClientRequisitionItem, {
          requisitionId: r.id,
          name: it.name,
          description: it.description ?? null,
          quantity: Number.isInteger(q) && q > 0 ? q : it.quantity,
          searchLocation: it.searchLocation ?? null,
          searchNote: it.searchNote ?? null,
          exampleUrl: it.exampleUrl ?? null,
          photos: it.photos ?? [],
          status: RequisitionItemStatus.PENDING,
          position: i,
        });
      }),
    );
    await this.common.event(r.id, 'CREATED', `Demande renvoyée à partir de ${old.reference} (${items.length} produit(s)).`, user.id, true, { sourceRequisitionId: old.id });
    await this.common.event(old.id, 'RESENT', `Demande renvoyée : nouvelle demande ${r.reference}.`, user.id, true, { newRequisitionId: r.id });
    return { message: `Demande renvoyée : nouvelle demande ${r.reference}.`, data: await this.detailData(r, true) };
  }

  async mine(q: MyRequisitionsQueryDto, user: UserEntity) {
    const { page, limit, skip } = reqPage(q.page, q.limit);
    const qb = this.m.createQueryBuilder(ClientRequisition, 'r').where('r.clientUserId = :u', { u: user.id });
    const st = this.statuses(q.status);
    if (st.length) qb.andWhere('r.status IN (:...st)', { st });
    const [rows, total] = await qb.orderBy('r.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    const counts: any[] = rows.length
      ? await this.common.dataSource.query(
          `SELECT requisitionId, COUNT(*) AS items FROM client_requisition_items WHERE requisitionId IN (?) GROUP BY requisitionId`,
          [rows.map((r) => r.id)],
        )
      : [];
    const byId = new Map(counts.map((c) => [String(c.requisitionId), Number(c.items)]));
    const data = rows.map((r) => ({ ...r, statusLabel: STATUS_LABEL[r.status], items: byId.get(r.id) || 0 }));
    return { message: 'Mes demandes.', data, meta: { page, limit, total, hasMore: skip + data.length < total } };
  }

  async myDetail(id: string, user: UserEntity) {
    const r = await this.ownOrFail(id, user);
    return { message: 'Ma demande.', data: await this.detailData(r, true) };
  }

  async update(id: string, dto: UpdateRequisitionDto, user: UserEntity) {
    const r = await this.ownOrFail(id, user);
    if (!REQ_EDITABLE.includes(r.status)) throw new BadRequestException("Cette demande ne peut plus être modifiée.");
    this.applyInfo(r, dto);
    await this.m.save(ClientRequisition, r);
    if (dto.items) await this.replaceItems(r, dto.items);
    await this.common.event(r.id, 'UPDATED', 'Demande modifiée par le client.', user.id);
    return { message: 'Demande modifiée.', data: await this.detailData(r, true) };
  }

  private applyInfo(r: ClientRequisition, dto: UpdateRequisitionDto & { clientName?: string; clientEmail?: string }) {
    if (dto.title !== undefined) r.title = dto.title?.trim() || null;
    if (dto.deliveryCity !== undefined) r.deliveryCity = dto.deliveryCity?.trim() || null;
    if (dto.deliveryAddress !== undefined) r.deliveryAddress = dto.deliveryAddress?.trim() || null;
    if (dto.budgetMax !== undefined) r.budgetMax = dto.budgetMax ?? null;
    if (dto.neededBy !== undefined) r.neededBy = dto.neededBy ? dto.neededBy.slice(0, 10) : null;
    if (dto.note !== undefined) r.note = dto.note?.trim() || null;
    if (dto.clientPhone !== undefined) r.clientPhone = dto.clientPhone || null;
    if (dto.clientName !== undefined) r.clientName = dto.clientName?.trim() || null;
    if (dto.clientEmail !== undefined) r.clientEmail = dto.clientEmail?.trim().toLowerCase() || null;
  }

  async addItemPhotos(id: string, itemId: string, files: Express.Multer.File[], user: UserEntity | null) {
    const r = user ? await this.ownOrFail(id, user) : await this.common.load(id);
    if (!REQ_EDITABLE.includes(r.status)) throw new BadRequestException("Cette demande ne peut plus être modifiée.");
    const item = await this.m.findOne(ClientRequisitionItem, { where: { id: itemId, requisitionId: r.id } });
    if (!item) throw new NotFoundException('Produit introuvable dans cette demande.');
    return { message: 'Photo(s) ajoutée(s).', data: await this.savePhotos(item, files) };
  }

  async removeItemPhoto(id: string, itemId: string, url: string, user: UserEntity | null) {
    const r = user ? await this.ownOrFail(id, user) : await this.common.load(id);
    if (!REQ_EDITABLE.includes(r.status)) throw new BadRequestException("Cette demande ne peut plus être modifiée.");
    const item = await this.m.findOne(ClientRequisitionItem, { where: { id: itemId, requisitionId: r.id } });
    if (!item) throw new NotFoundException('Produit introuvable dans cette demande.');
    return { message: 'Photo retirée.', data: await this.removePhoto(item, url) };
  }

  async cancelMine(id: string, reason: string | undefined, user: UserEntity) {
    const r = await this.ownOrFail(id, user);
    const res = await this.cancel(r, reason, user.id, 'client');
    void this.common.notifyCompany(r, 'Réquisition annulée par le client', `${r.reference}${reason ? ` : ${reason}` : ''}`, 'cancelled');
    return res;
  }

  private async cancel(r: ClientRequisition, reason: string | undefined, userId: string, by: 'client' | 'staff') {
    if (!REQ_OPEN.includes(r.status)) throw new BadRequestException('Cette demande ne peut plus être annulée.');
    const paid = await this.m.count(ClientRequisitionPayment, { where: { requisitionId: r.id, status: RequisitionPaymentStatus.SUCCESS } });
    if (paid) throw new BadRequestException('Demande déjà payée : elle ne peut pas être annulée.');
    r.status = RequisitionStatus.CANCELLED;
    r.closeReason = reason?.trim() || null;
    r.closedAt = new Date();
    await this.m.save(ClientRequisition, r);
    await this.m.update(ClientRequisitionOffer, { requisitionId: r.id, status: RequisitionOfferStatus.PROPOSED }, { status: RequisitionOfferStatus.WITHDRAWN });
    await this.common.event(r.id, 'CANCELLED', `Demande annulée${by === 'client' ? ' par le client' : ''}${reason ? ` : ${reason}` : '.'}`, userId);
    if (by === 'staff') void this.common.notifyClient(r, 'Demande annulée', `Votre demande ${r.reference} a été annulée.${reason ? ` ${reason}` : ''}`, 'cancelled');
    return { message: 'Demande annulée.', data: { id: r.id, status: r.status } };
  }

  /** Le client (ou un agent pour lui) accepte une offre : les autres offres sont refusées */
  async acceptOffer(id: string, offerId: string, actor: UserEntity, asClient: boolean, companyId?: string) {
    const r = asClient ? await this.ownOrFail(id, actor) : await this.common.loadForCompany(id, companyId as string);
    if (![RequisitionStatus.OFFER_SENT, RequisitionStatus.IN_PROGRESS].includes(r.status)) throw new BadRequestException("Aucune offre n'est à accepter sur cette demande.");
    const offer = await this.m.findOne(ClientRequisitionOffer, { where: { id: offerId, requisitionId: r.id } });
    if (!offer || offer.status !== RequisitionOfferStatus.PROPOSED) throw new BadRequestException("Cette offre n'est plus disponible.");
    if (offer.validUntil && String(offer.validUntil).slice(0, 10) < new Date().toISOString().slice(0, 10)) throw new BadRequestException('Cette offre a expiré.');
    await this.common.dataSource.transaction(async (m) => {
      await m.update(ClientRequisitionOffer, { id: offer.id }, { status: RequisitionOfferStatus.ACCEPTED, decidedAt: new Date() });
      await m
        .createQueryBuilder()
        .update(ClientRequisitionOffer)
        .set({ status: RequisitionOfferStatus.DECLINED, decidedAt: new Date(), declineReason: 'Une autre offre a été acceptée.' })
        .where('requisitionId = :r AND id <> :o AND status = :s', { r: r.id, o: offer.id, s: RequisitionOfferStatus.PROPOSED })
        .execute();
      await m.update(ClientRequisition, { id: r.id }, { status: RequisitionStatus.ACCEPTED, acceptedOfferId: offer.id, amountDue: offer.total });
    });
    await this.common.event(r.id, 'OFFER_ACCEPTED', `Offre ${offer.reference} acceptée (${r2(offer.total)} USD)${asClient ? '' : ' pour le client'}.`, actor.id);
    const fresh = await this.common.load(r.id);
    if (asClient) void this.common.notifyCompany(fresh, 'Offre acceptée par le client', `${r.reference} : offre ${offer.reference} acceptée (${r2(offer.total)} USD).`, 'offer_accepted');
    if (!asClient) void this.common.notifyClient(fresh, 'Offre acceptée', `L'offre ${offer.reference} (${r2(offer.total)} USD) a été acceptée. Vous pouvez payer.`, 'offer_accepted');
    return { message: `Offre acceptée. Montant à payer : ${r2(offer.total)} USD.`, data: await this.detailData(fresh, asClient, asClient ? undefined : companyId) };
  }

  async declineOffer(id: string, offerId: string, reason: string | undefined, user: UserEntity) {
    const r = await this.ownOrFail(id, user);
    const offer = await this.m.findOne(ClientRequisitionOffer, { where: { id: offerId, requisitionId: r.id } });
    if (!offer || offer.status !== RequisitionOfferStatus.PROPOSED) throw new BadRequestException("Cette offre n'est plus disponible.");
    await this.m.update(ClientRequisitionOffer, { id: offer.id }, { status: RequisitionOfferStatus.DECLINED, decidedAt: new Date(), declineReason: reason?.trim() || null });
    const still = await this.m.count(ClientRequisitionOffer, { where: { requisitionId: r.id, status: RequisitionOfferStatus.PROPOSED } });
    if (!still && r.status === RequisitionStatus.OFFER_SENT) await this.m.update(ClientRequisition, { id: r.id }, { status: RequisitionStatus.IN_PROGRESS });
    await this.common.event(r.id, 'OFFER_DECLINED', `Offre ${offer.reference} refusée${reason ? ` : ${reason}` : '.'}`, user.id);
    void this.common.notifyCompany(r, 'Offre refusée par le client', `${r.reference} : offre ${offer.reference} refusée${reason ? ` (${reason})` : ''}.`, 'offer_declined');
    return { message: 'Offre refusée. Nous pouvons vous proposer une autre offre.', data: await this.detailData(await this.common.load(r.id), true) };
  }

  // ============================================================
  // BACK-OFFICE
  // ============================================================
  async adminCreate(dto: AdminCreateRequisitionDto, staff: UserEntity) {
    let client: any = null;
    if (dto.clientUserId) {
      client = (await this.common.dataSource.query('SELECT id, fullName, phone, email FROM users WHERE id = ? LIMIT 1', [dto.clientUserId]))[0];
      if (!client) throw new NotFoundException('Client introuvable.');
    } else if (!dto.clientName?.trim() || !dto.clientPhone) {
      throw new BadRequestException('Indiquez le client : son compte (clientUserId), ou son nom et son téléphone.');
    }
    const r = await this.m.save(
      ClientRequisition,
      this.m.create(ClientRequisition, {
        reference: reqReference('REQ'),
        clientUserId: client?.id ?? null,
        clientName: dto.clientName?.trim() || client?.fullName || null,
        clientPhone: dto.clientPhone || client?.phone || null,
        clientEmail: dto.clientEmail?.trim().toLowerCase() || client?.email || null,
        title: dto.title?.trim() || null,
        deliveryCity: dto.deliveryCity?.trim() || null,
        deliveryAddress: dto.deliveryAddress?.trim() || null,
        budgetMax: dto.budgetMax ?? null,
        neededBy: dto.neededBy ? dto.neededBy.slice(0, 10) : null,
        note: dto.note?.trim() || null,
        channel: dto.channel ?? RequisitionChannel.BACK_OFFICE,
        status: RequisitionStatus.IN_PROGRESS,
        assignedToId: dto.assignedToId || staff.id,
        createdById: staff.id,
      }),
    );
    await this.m.save(ClientRequisitionItem, this.cleanItems(dto.items, r.id));
    await this.common.event(r.id, 'CREATED', `Demande enregistrée par le back-office (${r.channel}, ${dto.items.length} produit(s)).`, staff.id);
    void this.common.notifyClient(r, 'Demande enregistrée', `Votre demande ${r.reference} est enregistrée. Nous recherchons vos produits.`, 'created');
    return { message: 'Demande enregistrée.', data: await this.detailData(r, false) };
  }

  async adminList(q: AdminRequisitionsQueryDto, staff: UserEntity) {
    const { page, limit, skip } = reqPage(q.page, q.limit);
    const qb = this.m.createQueryBuilder(ClientRequisition, 'r');
    const st = this.statuses(q.status);
    if (st.length) qb.andWhere('r.status IN (:...st)', { st });
    if (q.channel) qb.andWhere('r.channel = :ch', { ch: q.channel });
    if (q.mine) qb.andWhere('r.assignedToId = :me', { me: staff.id });
    else if (q.assignedToId) qb.andWhere('r.assignedToId = :a', { a: q.assignedToId });
    if (q.unassigned) qb.andWhere('r.assignedToId IS NULL');
    if (q.deliveryCity?.trim()) qb.andWhere('r.deliveryCity LIKE :city', { city: `%${q.deliveryCity.trim()}%` });
    if (q.from) qb.andWhere('r.createdAt >= :from', { from: new Date(q.from) });
    if (q.to) qb.andWhere('r.createdAt <= :to', { to: new Date(q.to.length <= 10 ? `${q.to}T23:59:59.999` : q.to) });
    if (q.search?.trim()) {
      const s = `%${q.search.trim()}%`;
      qb.andWhere(
        `(r.reference LIKE :s OR r.clientName LIKE :s OR r.clientPhone LIKE :s OR r.title LIKE :s
          OR r.id IN (SELECT i.requisitionId FROM client_requisition_items i WHERE i.name LIKE :s))`,
        { s },
      );
    }
    const [rows, total] = await qb.orderBy('r.createdAt', 'DESC').skip(skip).take(limit).getManyAndCount();
    const ids = rows.map((r) => r.id);
    const [counts, offers] = ids.length
      ? await Promise.all([
          this.common.dataSource.query(`SELECT requisitionId, COUNT(*) AS items FROM client_requisition_items WHERE requisitionId IN (?) GROUP BY requisitionId`, [ids]),
          this.common.dataSource.query(`SELECT requisitionId, COUNT(*) AS offers FROM client_requisition_offers WHERE requisitionId IN (?) GROUP BY requisitionId`, [ids]),
        ])
      : [[], []];
    const itemsBy = new Map((counts as any[]).map((c) => [String(c.requisitionId), Number(c.items)]));
    const offersBy = new Map((offers as any[]).map((c) => [String(c.requisitionId), Number(c.offers)]));
    const names = await this.common.userNames(rows.map((r) => r.assignedToId));
    const data = rows.map((r) => ({
      ...r,
      statusLabel: STATUS_LABEL[r.status],
      items: itemsBy.get(r.id) || 0,
      offers: offersBy.get(r.id) || 0,
      assignedToName: r.assignedToId ? names.get(r.assignedToId)?.fullName ?? null : null,
    }));
    return { message: 'Réquisitions des clients.', data, meta: { page, limit, total, hasMore: skip + data.length < total } };
  }

  /** Help : lecture seule, avec l'entreprise qui gère */
  async adminDetail(id: string) {
    const r = await this.common.load(id);
    const c: any[] = r.releasedToCommercialCompanyId
      ? await this.common.dataSource.query('SELECT id, companyName FROM company WHERE id = ? LIMIT 1', [r.releasedToCommercialCompanyId])
      : [];
    return {
      message: 'Réquisition.',
      data: { ...(await this.detailData(r, false)), managedBy: c[0] ? { id: c[0].id, name: c[0].companyName } : null, closed: !!r.commercialClosedAt },
    };
  }

  async adminUpdate(id: string, dto: AdminUpdateRequisitionDto, staff: UserEntity) {
    const r = await this.common.load(id);
    if (!REQ_EDITABLE.includes(r.status)) throw new BadRequestException('Cette demande ne peut plus être modifiée (offre acceptée ou demande close).');
    this.applyInfo(r, dto);
    await this.m.save(ClientRequisition, r);
    if (dto.items) await this.replaceItems(r, dto.items);
    await this.common.event(r.id, 'UPDATED', 'Demande modifiée par le back-office.', staff.id, false);
    return { message: 'Demande modifiée.', data: await this.detailData(r, false) };
  }

  async assign(id: string, dto: AssignRequisitionDto, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (!REQ_OPEN.includes(r.status) && r.status !== RequisitionStatus.PAID) throw new BadRequestException('Cette demande est close.');
    const userId = dto.userId || null;
    if (userId) {
      // Seulement un membre de l'entreprise qui gère la réquisition
      const u = await this.common.dataSource.query('SELECT userId FROM user_has_company WHERE userId = ? AND companyId = ? LIMIT 1', [userId, companyId]);
      if (!u[0]) throw new NotFoundException("Cet utilisateur n'est pas membre de votre entreprise.");
    }
    r.assignedToId = userId;
    if (userId && r.status === RequisitionStatus.NEW) r.status = RequisitionStatus.IN_PROGRESS;
    await this.m.save(ClientRequisition, r);
    const names = await this.common.userNames([userId]);
    await this.common.event(r.id, 'ASSIGNED', userId ? `Demande confiée à ${names.get(userId)?.fullName ?? 'un agent'}.` : 'Demande retirée à son agent.', staff.id, false);
    if (userId && r.status === RequisitionStatus.IN_PROGRESS) await this.common.event(r.id, 'STATUS', 'Recherche en cours.', staff.id, true);
    return { message: userId ? 'Demande attribuée.' : 'Attribution retirée.', data: { id: r.id, assignedToId: userId, status: r.status } };
  }

  async updateItem(id: string, itemId: string, dto: UpdateRequisitionItemDto, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    const item = await this.m.findOne(ClientRequisitionItem, { where: { id: itemId, requisitionId: r.id } });
    if (!item) throw new NotFoundException('Produit introuvable dans cette demande.');
    if (dto.status !== undefined) item.status = dto.status;
    if (dto.staffNote !== undefined) item.staffNote = dto.staffNote?.trim() || null;
    const saved = await this.m.save(ClientRequisitionItem, item);
    if (dto.status) await this.common.event(r.id, 'ITEM', `« ${item.name} » : ${dto.status === 'FOUND' ? 'trouvé' : dto.status === 'NOT_FOUND' ? 'introuvable' : 'à chercher'}.`, staff.id, false);
    return { message: 'Produit mis à jour.', data: saved };
  }

  /** Envoyer une offre au client (prix par ligne, frais) — tout en USD */
  async createOffer(id: string, dto: CreateOfferDto, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (![RequisitionStatus.NEW, RequisitionStatus.IN_PROGRESS, RequisitionStatus.OFFER_SENT].includes(r.status)) {
      throw new BadRequestException("On ne peut plus envoyer d'offre sur cette demande.");
    }
    const items = await this.m.find(ClientRequisitionItem, { where: { requisitionId: r.id } });
    const byId = new Map(items.map((i) => [i.id, i]));
    const sup = await this.suppliers.byIds(dto.lines.map((l) => l.supplierId as string));
    const lines: RequisitionOfferLine[] = dto.lines.map((l, i) => {
      const item = l.itemId ? byId.get(l.itemId) : undefined;
      if (l.itemId && !item) throw new BadRequestException(`Ligne ${i + 1} : produit introuvable dans cette demande.`);
      const name = l.name?.trim() || item?.name;
      if (!name) throw new BadRequestException(`Ligne ${i + 1} : indiquez le nom du produit.`);
      const supplier = l.supplierId ? sup.get(l.supplierId) : undefined;
      if (l.supplierId && (!supplier || supplier.ownerCompanyId !== companyId)) throw new BadRequestException(`Ligne ${i + 1} : fournisseur introuvable dans le carnet de votre entreprise.`);
      return {
        itemId: item?.id ?? null, name, quantity: l.quantity, unitPrice: r2(l.unitPrice), total: r2(l.quantity * l.unitPrice),
        supplierId: supplier?.id ?? null, supplierName: supplier?.name ?? (l.supplierName?.trim() || null), note: l.note?.trim() || null,
      };
    });
    const itemsTotal = r2(lines.reduce((s, l) => s + l.total, 0));
    const deliveryFee = r2(dto.deliveryFee ?? 0);
    const serviceFee = r2(dto.serviceFee ?? 0);
    const total = r2(itemsTotal + deliveryFee + serviceFee);
    if (total <= 0) throw new BadRequestException("Le total de l'offre doit être supérieur à 0.");
    const offer = await this.m.save(
      ClientRequisitionOffer,
      this.m.create(ClientRequisitionOffer, {
        requisitionId: r.id,
        reference: reqReference('OFR'),
        lines, itemsTotal, deliveryFee, serviceFee, total,
        deliveryDays: dto.deliveryDays ?? null,
        validUntil: dto.validUntil ? dto.validUntil.slice(0, 10) : null,
        note: dto.note?.trim() || null,
        status: RequisitionOfferStatus.PROPOSED,
        createdById: staff.id,
      }),
    );
    // Produits mentionnés dans l'offre : trouvés
    const found = lines.map((l) => l.itemId).filter(Boolean) as string[];
    if (found.length) await this.m.update(ClientRequisitionItem, { id: In(found), status: RequisitionItemStatus.PENDING }, { status: RequisitionItemStatus.FOUND });
    if (!r.assignedToId) r.assignedToId = staff.id;
    r.status = RequisitionStatus.OFFER_SENT;
    await this.m.save(ClientRequisition, r);
    await this.common.event(r.id, 'OFFER_SENT', `Offre ${offer.reference} envoyée : ${total} USD${dto.deliveryDays != null ? `, livraison en ${dto.deliveryDays} jour(s)` : ''}.`, staff.id);
    void this.common.notifyClient(r, 'Nouvelle offre pour votre demande', `Offre ${offer.reference} : ${total} USD. Consultez-la et acceptez-la pour payer.`, 'offer_sent', { offerId: offer.id });
    return { message: 'Offre envoyée au client.', data: offer };
  }

  async withdrawOffer(id: string, offerId: string, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    const offer = await this.m.findOne(ClientRequisitionOffer, { where: { id: offerId, requisitionId: r.id } });
    if (!offer || offer.status !== RequisitionOfferStatus.PROPOSED) throw new BadRequestException('Seule une offre en attente peut être retirée.');
    await this.m.update(ClientRequisitionOffer, { id: offer.id }, { status: RequisitionOfferStatus.WITHDRAWN, decidedAt: new Date() });
    const still = await this.m.count(ClientRequisitionOffer, { where: { requisitionId: r.id, status: RequisitionOfferStatus.PROPOSED } });
    if (!still && r.status === RequisitionStatus.OFFER_SENT) await this.m.update(ClientRequisition, { id: r.id }, { status: RequisitionStatus.IN_PROGRESS });
    await this.common.event(r.id, 'OFFER_WITHDRAWN', `Offre ${offer.reference} retirée.`, staff.id);
    return { message: 'Offre retirée.', data: { offerId, status: RequisitionOfferStatus.WITHDRAWN } };
  }

  async closeNotFound(id: string, reason: string | undefined, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (![RequisitionStatus.NEW, RequisitionStatus.IN_PROGRESS, RequisitionStatus.OFFER_SENT].includes(r.status)) throw new BadRequestException('Cette demande ne peut pas être clôturée ainsi.');
    r.status = RequisitionStatus.NOT_FOUND;
    r.closeReason = reason?.trim() || null;
    r.closedAt = new Date();
    await this.m.save(ClientRequisition, r);
    await this.m.update(ClientRequisitionItem, { requisitionId: r.id, status: RequisitionItemStatus.PENDING }, { status: RequisitionItemStatus.NOT_FOUND });
    await this.m.update(ClientRequisitionOffer, { requisitionId: r.id, status: RequisitionOfferStatus.PROPOSED }, { status: RequisitionOfferStatus.WITHDRAWN });
    await this.common.event(r.id, 'NOT_FOUND', `Produits introuvables${reason ? ` : ${reason}` : '.'}`, staff.id);
    void this.common.notifyClient(r, 'Produits introuvables', `Nous n'avons pas trouvé les produits de votre demande ${r.reference}.${reason ? ` ${reason}` : ''}`, 'not_found');
    return { message: 'Demande clôturée : produits introuvables.', data: { id: r.id, status: r.status } };
  }

  async companyCancel(id: string, reason: string | undefined, staff: UserEntity, companyId: string) {
    return this.cancel(await this.common.loadForCompany(id, companyId), reason, staff.id, 'staff');
  }

  async deliver(id: string, dto: DeliverRequisitionDto, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (r.status !== RequisitionStatus.PAID) throw new BadRequestException('Seule une demande payée peut être marquée livrée.');
    r.status = RequisitionStatus.DELIVERED;
    r.deliveredAt = new Date();
    r.closedAt = new Date();
    if (dto.linkedOrderId !== undefined) r.linkedOrderId = dto.linkedOrderId || null;
    if (dto.linkedShipmentId !== undefined) r.linkedShipmentId = dto.linkedShipmentId || null;
    await this.m.save(ClientRequisition, r);
    await this.common.event(r.id, 'DELIVERED', `Demande livrée.${dto.note ? ` ${dto.note}` : ''}`, staff.id);
    void this.common.notifyClient(r, 'Demande livrée', `Votre demande ${r.reference} a été livrée. Merci !`, 'delivered');
    return { message: 'Demande marquée livrée.', data: { id: r.id, status: r.status } };
  }

  async comment(id: string, dto: RequisitionCommentDto, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    const visible = dto.visibleToClient ?? false;
    await this.common.event(r.id, 'COMMENT', dto.message.trim(), staff.id, visible);
    if (visible) void this.common.notifyClient(r, 'Message sur votre demande', dto.message.trim().slice(0, 180), 'comment');
    return { message: 'Commentaire ajouté.', data: { requisitionId: r.id, visibleToClient: visible } };
  }

  /** 📊 Statistiques : demandes par statut, taux de conversion, produits les plus demandés / introuvables, lieux de recherche */
  async stats(q: RequisitionStatsQueryDto) {
    const from = q.from ? new Date(q.from) : new Date(Date.now() - 30 * 86400000);
    const to = q.to ? new Date(q.to.length <= 10 ? `${q.to}T23:59:59.999` : q.to) : new Date();
    const query = (sql: string, p: any[] = []) => this.common.dataSource.query(sql, p);
    const [byStatus, byChannel, revenue, topItems, notFound, places] = await Promise.all([
      query(`SELECT status, COUNT(*) AS n FROM client_requisitions WHERE createdAt BETWEEN ? AND ? GROUP BY status`, [from, to]),
      query(`SELECT channel, COUNT(*) AS n FROM client_requisitions WHERE createdAt BETWEEN ? AND ? GROUP BY channel`, [from, to]),
      query(`SELECT COUNT(*) AS payments, COALESCE(SUM(amount), 0) AS revenue FROM client_requisition_payments WHERE status = 'SUCCESS' AND paidAt BETWEEN ? AND ?`, [from, to]),
      query(
        `SELECT LOWER(TRIM(i.name)) AS name, COUNT(*) AS requests, SUM(i.quantity) AS quantity
           FROM client_requisition_items i JOIN client_requisitions r ON r.id = i.requisitionId
          WHERE r.createdAt BETWEEN ? AND ? GROUP BY LOWER(TRIM(i.name)) ORDER BY requests DESC LIMIT 20`,
        [from, to],
      ),
      query(
        `SELECT LOWER(TRIM(i.name)) AS name, COUNT(*) AS requests
           FROM client_requisition_items i JOIN client_requisitions r ON r.id = i.requisitionId
          WHERE r.createdAt BETWEEN ? AND ? AND i.status = 'NOT_FOUND' GROUP BY LOWER(TRIM(i.name)) ORDER BY requests DESC LIMIT 20`,
        [from, to],
      ),
      query(
        `SELECT TRIM(i.searchLocation) AS place, COUNT(*) AS requests
           FROM client_requisition_items i JOIN client_requisitions r ON r.id = i.requisitionId
          WHERE r.createdAt BETWEEN ? AND ? AND i.searchLocation IS NOT NULL AND i.searchLocation <> ''
          GROUP BY TRIM(i.searchLocation) ORDER BY requests DESC LIMIT 20`,
        [from, to],
      ),
    ]);
    const total = (byStatus as any[]).reduce((s, x) => s + Number(x.n), 0);
    const converted = (byStatus as any[]).filter((x) => ['PAID', 'DELIVERED'].includes(x.status)).reduce((s, x) => s + Number(x.n), 0);
    return {
      message: 'Statistiques des réquisitions.',
      data: {
        period: { from, to },
        total,
        conversionPercent: total ? Math.round((converted / total) * 1000) / 10 : 0,
        byStatus: (byStatus as any[]).map((x) => ({ status: x.status, label: STATUS_LABEL[x.status], count: Number(x.n) })),
        byChannel: (byChannel as any[]).map((x) => ({ channel: x.channel, count: Number(x.n) })),
        paid: { payments: Number(revenue[0]?.payments || 0), revenue: r2(revenue[0]?.revenue), currency: 'USD' },
        mostRequested: (topItems as any[]).map((x) => ({ name: x.name, requests: Number(x.requests), quantity: Number(x.quantity) })),
        notFound: (notFound as any[]).map((x) => ({ name: x.name, requests: Number(x.requests) })),
        searchPlaces: (places as any[]).map((x) => ({ place: x.place, requests: Number(x.requests) })),
      },
    };
  }

  // ============================================================
  // 🏭 FOURNISSEURS TROUVÉS POUR CHAQUE PRODUIT (admin qui peut modifier la réquisition)
  // ============================================================
  /**
   * Fournisseurs trouvés d'une réquisition. `companyId` absent → tous (vue Help, avec l'entreprise qui les a trouvés) ;
   * `companyId` donné → seulement ceux de cette entreprise.
   */
  private async itemSuppliersOf(requisitionId: string, companyId?: string) {
    const qb = this.m.createQueryBuilder(ClientRequisitionItemSupplier, 'l').where('l.requisitionId = :r', { r: requisitionId });
    if (companyId) qb.andWhere('l.companyId = :c', { c: companyId });
    const rows = await qb.orderBy('l.isSelected', 'DESC').addOrderBy('l.createdAt', 'ASC').getMany();
    if (!rows.length) return [];
    const sup = await this.m.createQueryBuilder(RequisitionSupplier, 's').where('s.id IN (:...ids)', { ids: [...new Set(rows.map((x) => x.supplierId))] }).getMany();
    const byId = new Map(sup.map((x) => [x.id, x]));
    const companies = companyId
      ? new Map<string, string>()
      : new Map<string, string>(
          (
            await (async () => {
              const ids = [...new Set(rows.map((x) => x.companyId).filter(Boolean))] as string[];
              return ids.length ? this.common.dataSource.query(`SELECT id, companyName FROM company WHERE id IN (?)`, [ids]) : [];
            })()
          ).map((c: any) => [String(c.id), c.companyName]),
        );
    return rows.map((x) => {
      const sp = byId.get(x.supplierId);
      return {
        ...x,
        /** null = trouvé par l'équipe Favor Help */
        foundByCompany: x.companyId ? { id: x.companyId, name: companies.get(x.companyId) ?? null } : null,
        supplier: sp ? { id: sp.id, name: sp.name, contactName: sp.contactName, phone: sp.phone, whatsapp: sp.whatsapp, city: sp.city, country: sp.country, rating: sp.rating } : null,
      };
    });
  }

  /**
   * Accès au produit d'une réquisition OUVERTE.
   * scope.companyId absent → équipe Help (toutes les réquisitions) ;
   * présent → service commercial : seulement une réquisition disponibilisée à CETTE entreprise.
   */
  private async openItem(id: string, itemId: string, scope: { companyId: string | null }) {
    const r = await this.common.load(id);
    if (scope.companyId && !(r.availableToCommercial && r.releasedToCommercialCompanyId === scope.companyId)) {
      throw new NotFoundException("Réquisition introuvable ou non disponibilisée à votre entreprise.");
    }
    if (r.commercialClosedAt) throw new BadRequestException('Traitement terminé : cette réquisition est en lecture seule.');
    if (!REQ_OPEN.includes(r.status)) throw new BadRequestException('Cette réquisition est close : ses fournisseurs ne peuvent plus être modifiés.');
    const item = await this.m.findOne(ClientRequisitionItem, { where: { id: itemId, requisitionId: r.id } });
    if (!item) throw new NotFoundException('Produit introuvable dans cette réquisition.');
    return { r, item };
  }

  /** Un seul fournisseur retenu par produit et par équipe / entreprise */
  private async unselectOthers(itemId: string, companyId: string | null) {
    const qb = this.m.createQueryBuilder().update(ClientRequisitionItemSupplier).set({ isSelected: false }).where('itemId = :i', { i: itemId });
    if (companyId) qb.andWhere('companyId = :c', { c: companyId });
    else qb.andWhere('companyId IS NULL');
    await qb.execute();
  }

  async addItemSupplier(id: string, itemId: string, dto: AddItemSupplierDto, staff: UserEntity, scope: { companyId: string | null } = { companyId: null }) {
    const { r, item } = await this.openItem(id, itemId, scope);
    // Le fournisseur doit venir du carnet de celui qui l'ajoute (Help ou l'entreprise)
    const supplier = await this.suppliers.find(dto.supplierId, scope.companyId);
    if (!supplier.isActive) throw new BadRequestException('Ce fournisseur est désactivé dans le carnet.');
    const exists = await this.m.findOne(ClientRequisitionItemSupplier, { where: { itemId: item.id, supplierId: supplier.id } });
    if (exists) throw new BadRequestException('Ce fournisseur est déjà enregistré pour ce produit : modifiez-le.');
    if (dto.isSelected) await this.unselectOthers(item.id, scope.companyId);
    const saved = await this.m.save(
      ClientRequisitionItemSupplier,
      this.m.create(ClientRequisitionItemSupplier, {
        requisitionId: r.id, itemId: item.id, supplierId: supplier.id, companyId: scope.companyId,
        unitCost: dto.unitCost ?? null, availableQuantity: dto.availableQuantity ?? null, deliveryDays: dto.deliveryDays ?? supplier.usualDeliveryDays ?? null,
        note: dto.note?.trim() || null, isSelected: !!dto.isSelected, createdById: staff.id,
      }),
    );
    if (item.status === RequisitionItemStatus.PENDING) await this.m.update(ClientRequisitionItem, { id: item.id }, { status: RequisitionItemStatus.FOUND });
    if (r.status === RequisitionStatus.NEW) {
      await this.m.update(ClientRequisition, { id: r.id }, { status: RequisitionStatus.IN_PROGRESS, ...(scope.companyId ? {} : { assignedToId: r.assignedToId ?? staff.id }) });
    }
    const who = scope.companyId ? ' (service commercial partenaire)' : '';
    await this.common.event(r.id, 'SUPPLIER_FOUND', `« ${item.name} » : fournisseur trouvé${who}, ${supplier.name}${dto.unitCost != null ? ` (${r2(dto.unitCost)} USD/u)` : ''}.`, staff.id, false, { itemId: item.id, supplierId: supplier.id, companyId: scope.companyId });
    return { message: 'Fournisseur enregistré pour ce produit.', data: { ...saved, supplier: { id: supplier.id, name: supplier.name } } };
  }

  /** Lien modifiable : l'équipe Help modifie tous les liens ; une entreprise seulement les siens */
  private async ownLink(itemId: string, linkId: string, scope: { companyId: string | null }) {
    const link = await this.m.findOne(ClientRequisitionItemSupplier, { where: { id: linkId, itemId } });
    if (!link || (scope.companyId && link.companyId !== scope.companyId)) throw new NotFoundException('Fournisseur introuvable pour ce produit.');
    return link;
  }

  async updateItemSupplier(id: string, itemId: string, linkId: string, dto: UpdateItemSupplierDto, staff: UserEntity, scope: { companyId: string | null } = { companyId: null }) {
    const { r, item } = await this.openItem(id, itemId, scope);
    const link = await this.ownLink(item.id, linkId, scope);
    if (dto.unitCost !== undefined) link.unitCost = dto.unitCost;
    if (dto.availableQuantity !== undefined) link.availableQuantity = dto.availableQuantity;
    if (dto.deliveryDays !== undefined) link.deliveryDays = dto.deliveryDays;
    if (dto.note !== undefined) link.note = dto.note?.trim() || null;
    if (dto.isSelected !== undefined) {
      if (dto.isSelected) await this.unselectOthers(item.id, link.companyId ?? null);
      link.isSelected = dto.isSelected;
    }
    const saved = await this.m.save(ClientRequisitionItemSupplier, link);
    if (dto.isSelected) await this.common.event(r.id, 'SUPPLIER_SELECTED', `« ${item.name} » : fournisseur retenu${link.companyId ? ' (service commercial partenaire)' : ''}.`, staff.id, false, { itemId: item.id, supplierId: link.supplierId, companyId: link.companyId });
    return { message: 'Fournisseur du produit modifié.', data: saved };
  }

  async removeItemSupplier(id: string, itemId: string, linkId: string, staff: UserEntity, scope: { companyId: string | null } = { companyId: null }) {
    const { r, item } = await this.openItem(id, itemId, scope);
    const link = await this.ownLink(item.id, linkId, scope);
    await this.m.delete(ClientRequisitionItemSupplier, { id: link.id });
    await this.common.event(r.id, 'SUPPLIER_REMOVED', `« ${item.name} » : fournisseur retiré.`, staff.id, false, { itemId: item.id, supplierId: link.supplierId, companyId: link.companyId });
    return { message: 'Fournisseur retiré de ce produit.', data: { id: linkId } };
  }

  // ============================================================
  // 📤 DISPONIBILISATION AU SERVICE COMMERCIAL (comme les LTA au service client)
  // ============================================================
  /** Disponibiliser (companyId obligatoire) ou retirer une réquisition du service commercial d'une entreprise */
  async releaseToCommercial(id: string, staff: UserEntity, release: boolean, companyId?: string) {
    const r = await this.common.load(id);
    if (r.commercialClosedAt) throw new BadRequestException("Le service commercial a terminé le traitement : la mise à disposition ne peut plus changer.");
    if (release) {
      if (!companyId) throw new BadRequestException("Précisez l'entreprise (companyId) à laquelle disponibiliser la réquisition.");
      // Nouvelle entreprise : l'agent attribué par l'ancienne ne la suit plus
      if (r.releasedToCommercialCompanyId && r.releasedToCommercialCompanyId !== companyId) r.assignedToId = null;
      const c = await this.common.dataSource.query('SELECT id, companyName FROM company WHERE id = ? LIMIT 1', [companyId]);
      if (!c[0]) throw new NotFoundException('Entreprise introuvable.');
      r.availableToCommercial = true;
      r.releasedToCommercialById = staff.id;
      r.releasedToCommercialAt = new Date();
      r.releasedToCommercialCompanyId = companyId;
      await this.m.save(ClientRequisition, r);
      await this.common.event(r.id, 'RELEASED', `Disponibilisée au service commercial de ${c[0].companyName ?? "l'entreprise"}.`, staff.id, false, { companyId });
      void this.common.notifyCompany(r, 'Nouvelle réquisition à traiter', `La réquisition ${r.reference} est mise à disposition de votre entreprise.`, 'released');
    } else {
      r.availableToCommercial = false;
      r.releasedToCommercialById = null;
      r.releasedToCommercialAt = null;
      r.releasedToCommercialCompanyId = null;
      r.assignedToId = null;
      await this.m.save(ClientRequisition, r);
      await this.common.event(r.id, 'UNRELEASED', 'Retirée du service commercial.', staff.id, false);
    }
    return {
      message: release ? 'Réquisition disponibilisée au service commercial.' : 'Réquisition retirée du service commercial.',
      data: { id: r.id, reference: r.reference, availableToCommercial: r.availableToCommercial, releasedToCommercialCompanyId: r.releasedToCommercialCompanyId },
    };
  }

  /** Réquisitions disponibilisées à une entreprise (seule la permission compte, pas la branche) */
  private availableQb(companyId: string) {
    return this.m
      .createQueryBuilder(ClientRequisition, 'r')
      .where('r.availableToCommercial = 1')
      .andWhere('r.releasedToCommercialCompanyId = :cid', { cid: companyId });
  }

  async availableForCommercial(q: AvailableRequisitionsQueryDto, user: UserEntity) {
    const companyId = (user as any).activeCompanyId;
    if (!companyId) throw new BadRequestException('Aucune entreprise active.');
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 20));
    const qb = this.availableQb(companyId);
    if (q.closed === true) qb.andWhere('r.commercialClosedAt IS NOT NULL');
    if (q.closed === false) qb.andWhere('r.commercialClosedAt IS NULL');
    if (q.mine) qb.andWhere('r.assignedToId = :me', { me: user.id });
    const st = this.statuses(q.status);
    if (st.length) qb.andWhere('r.status IN (:...st)', { st });
    if (q.deliveryCity?.trim()) qb.andWhere('r.deliveryCity LIKE :dc', { dc: `%${q.deliveryCity.trim()}%` });
    if (q.search?.trim()) {
      const sr = `%${q.search.trim()}%`;
      qb.andWhere(
        `(r.reference LIKE :sr OR r.clientName LIKE :sr OR r.clientPhone LIKE :sr OR r.title LIKE :sr
          OR r.id IN (SELECT i.requisitionId FROM client_requisition_items i WHERE i.name LIKE :sr))`,
        { sr },
      );
    }
    const [rows, total] = await qb.orderBy('r.releasedToCommercialAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    const ids = rows.map((r) => r.id);
    const counts: any[] = ids.length
      ? await this.common.dataSource.query(`SELECT requisitionId, COUNT(*) AS items FROM client_requisition_items WHERE requisitionId IN (?) GROUP BY requisitionId`, [ids])
      : [];
    const by = new Map(counts.map((c) => [String(c.requisitionId), Number(c.items)]));
    const data = rows.map((r) => ({ ...r, statusLabel: STATUS_LABEL[r.status], items: by.get(r.id) || 0, closed: !!r.commercialClosedAt }));
    const cnt: any[] = await this.common.dataSource.query(
      `SELECT SUM(commercialClosedAt IS NULL) AS open, SUM(commercialClosedAt IS NOT NULL) AS closed FROM client_requisitions WHERE availableToCommercial = 1 AND releasedToCommercialCompanyId = ?`,
      [companyId],
    );
    return { data, total, page, limit, counts: { open: Number(cnt[0]?.open || 0), closed: Number(cnt[0]?.closed || 0) } };
  }

  /** Détail d'une réquisition disponibilisée (vue du service commercial : sans notes internes) */
  async availableDetail(id: string, user: UserEntity) {
    const cid = (user as any).activeCompanyId;
    if (!cid) throw new BadRequestException('Aucune entreprise active.');
    const r = await this.common.loadForCompany(id, cid, false);
    // Vue de l'entreprise qui gère : tout (notes internes, offres, paiements, historique) avec SES fournisseurs trouvés
    const names = await this.common.userNames([r.commercialClosedById]);
    return {
      message: 'Réquisition mise à disposition.',
      data: { ...(await this.detailData(r, false, cid)), closed: !!r.commercialClosedAt, closedBy: r.commercialClosedById ? names.get(r.commercialClosedById) ?? null : null },
    };
  }

  /** ✅ Le service commercial valide la fin du traitement : la réquisition passe en lecture seule */
  async closeByCompany(id: string, dto: { note?: string }, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (![RequisitionStatus.DELIVERED, RequisitionStatus.NOT_FOUND, RequisitionStatus.CANCELLED].includes(r.status)) {
      throw new BadRequestException('Terminez d\'abord la réquisition (livrée, introuvable ou annulée) avant de valider la fin du traitement.');
    }
    r.commercialClosedAt = new Date();
    r.commercialClosedById = staff.id;
    r.commercialCloseNote = dto.note?.trim() || null;
    await this.m.save(ClientRequisition, r);
    await this.common.event(r.id, 'COMMERCIAL_CLOSED', `Fin du traitement validée par le service commercial.${r.commercialCloseNote ? ` ${r.commercialCloseNote}` : ''}`, staff.id, false, { companyId });
    return { message: 'Fin du traitement validée. La réquisition est en lecture seule.', data: { id: r.id, commercialClosedAt: r.commercialClosedAt, commercialCloseNote: r.commercialCloseNote } };
  }

  async companyAddItemPhotos(id: string, itemId: string, files: Express.Multer.File[], companyId: string) {
    await this.common.loadForCompany(id, companyId);
    return this.addItemPhotos(id, itemId, files, null);
  }

  async companyRemoveItemPhoto(id: string, itemId: string, url: string, companyId: string) {
    await this.common.loadForCompany(id, companyId);
    return this.removeItemPhoto(id, itemId, url, null);
  }

  /** Accès interne pour le paiement */
  async loadForPayment(id: string, user: UserEntity) {
    return this.ownOrFail(id, user);
  }
}
