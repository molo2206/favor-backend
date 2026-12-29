import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, forwardRef } from '@nestjs/common';
import { In } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { FilesService } from 'src/files/files.service';
import { ClientRequisition } from '../entities/requisition.entity';
import { ClientRequisitionItem } from '../entities/requisition-item.entity';
import { ClientRequisitionOffer, RequisitionOfferLine } from '../entities/requisition-offer.entity';
import { ClientRequisitionPayment } from '../entities/requisition-payment.entity';
import { ClientRequisitionEvent } from '../entities/requisition-event.entity';
import { ClientRequisitionAudio } from '../entities/requisition-audio.entity';
import {
  REQ_EDITABLE, REQ_OPEN, RequisitionChannel, RequisitionItemStatus, RequisitionOfferStatus, RequisitionPaymentStatus, RequisitionStatus,
} from '../requisitions.enums';
import {
  AdminCreateRequisitionDto, AdminRequisitionsQueryDto, AdminUpdateRequisitionDto, AssignRequisitionDto, CreateOfferDto, CreateRequisitionDto,
  DeliverRequisitionDto, MyRequisitionsQueryDto, REQUISITION_STATUSES, RequisitionCommentDto, RequisitionItemDto, RequisitionStatsQueryDto,
  UpdateRequisitionDto, UpdateRequisitionItemDto,
} from '../dto/requisitions.dto';
import { AvailableRequisitionsQueryDto, ResendRequisitionDto, AddItemSupplierDto, UpdateItemSupplierDto } from '../dto/requisitions.dto';
import { CreateRequisitionOrderDto, SupplierCompaniesQueryDto, SupplierProductsQueryDto } from '../dto/requisitions.dto';
import { Product } from 'src/products/entities/product.entity';
import { ProductVariation } from 'src/AttributGlobal/entities/product_variations.entity';
import { ListingType } from 'src/products/enum/listing-type.enum';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { CompanyActivity } from 'src/company/enum/activity.company.enum';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { OrderService } from 'src/order/order.service';
import { OrderStatus } from 'src/order/enum/order.status.enum';
import { ClientRequisitionItemSupplier } from '../entities/requisition-item-supplier.entity';
import { RequisitionsCommonService, r2, reqPage, reqReference } from './requisitions-common.service';
import { RequisitionSuppliersService } from './requisition-suppliers.service';

const MAX_PHOTOS_PER_ITEM = 5;

const STATUS_LABEL: Record<string, string> = {
  NEW: 'Nouvelle', IN_PROGRESS: 'En recherche', OFFER_SENT: 'Offre envoyée', ACCEPTED: 'Offre acceptée', ORDERED: 'Commande créée',
  PAID: 'Payée', DELIVERED: 'Livrée', NOT_FOUND: 'Produits introuvables', CANCELLED: 'Annulée',
};

/**
 * 🛒 RÉQUISITIONS DES CLIENTS
 * Le client (ou un agent pour lui) demande un ou plusieurs produits, en texte libre, en précisant pour chacun
 * où le chercher. Le back-office (permission de gestion des commandes) cherche, envoie une ou plusieurs offres,
 * le client accepte, paie en entier (FPay, Mobile Money ou paiement manuel), puis la demande est livrée.
 */
/** Prix du catalogue d'un produit : le premier prix > 0 parmi detail, price, gros, salePrice */
export function productCatalogPrice(p: any): number {
  for (const k of ['detail', 'price', 'gros', 'salePrice']) {
    const n = Number(p?.[k]);
    if (Number.isFinite(n) && n > 0) return r2(n);
  }
  return 0;
}

/** Prix d'une variation : prix de détail, sinon prix de gros, sinon le prix du produit */
export function variationCatalogPrice(v: any, p: any): number {
  for (const k of ['retailPrice', 'wholesalePrice']) {
    const n = Number(v?.[k]);
    if (Number.isFinite(n) && n > 0) return r2(n);
  }
  return productCatalogPrice(p);
}

@Injectable()
export class RequisitionsService {
  constructor(
    private readonly common: RequisitionsCommonService,
    private readonly files: FilesService,
    private readonly suppliers: RequisitionSuppliersService,
    @Inject(forwardRef(() => OrderService))
    private readonly orders: OrderService,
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
    const [items, offers, payments, events, audios] = await Promise.all([
      this.m.find(ClientRequisitionItem, { where: { requisitionId: r.id }, order: { position: 'ASC' } }),
      this.m.find(ClientRequisitionOffer, {
        where: forClient ? { requisitionId: r.id, status: In([RequisitionOfferStatus.PROPOSED, RequisitionOfferStatus.ACCEPTED, RequisitionOfferStatus.DECLINED]) } : { requisitionId: r.id },
        order: { createdAt: 'DESC' },
      }),
      this.m.find(ClientRequisitionPayment, { where: { requisitionId: r.id }, order: { createdAt: 'DESC' } }),
      this.m.find(ClientRequisitionEvent, { where: forClient ? { requisitionId: r.id, visibleToClient: true } : { requisitionId: r.id }, order: { createdAt: 'DESC' }, take: 200 }),
      this.m.find(ClientRequisitionAudio, { where: { requisitionId: r.id }, order: { createdAt: 'ASC' } }),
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
        lines: forClient ? (o.lines || []).map(({ supplierId, supplierName, supplierCompanyId, variationId, note, ...l }) => l) : o.lines,
        expired: o.status === RequisitionOfferStatus.PROPOSED && !!o.validUntil && String(o.validUntil).slice(0, 10) < today,
      })),
      payments: forClient
        ? payments.filter((p) => p.status !== RequisitionPaymentStatus.FAILED || p.userId === r.clientUserId).map(({ validatedById, ...p }) => p)
        : payments.map((p) => ({ ...p, validatedBy: p.validatedById ? names.get(p.validatedById)?.fullName ?? null : null })),
      isPaid: payments.some((p) => p.status === RequisitionPaymentStatus.SUCCESS),
      // 🎤 Audios envoyés par le client (à écouter par le commercial)
      audios: audios.map((a) => ({ id: a.id, url: a.url, durationSeconds: a.durationSeconds ?? null, mimeType: a.mimeType ?? null, createdAt: a.createdAt })),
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
    await this.common.event(r.id, 'OFFER_ACCEPTED', `Offre ${offer.reference} acceptée (${r2(offer.total)} ${offer.currency || 'USD'})${asClient ? '' : ' pour le client'}.`, actor.id);
    const fresh = await this.common.load(r.id);
    if (asClient) void this.common.notifyCompany(fresh, 'Offre acceptée par le client', `${r.reference} : offre ${offer.reference} acceptée (${r2(offer.total)} ${offer.currency || 'USD'}).`, 'offer_accepted');
    if (!asClient) void this.common.notifyClient(fresh, 'Offre acceptée', `L'offre ${offer.reference} (${r2(offer.total)} ${offer.currency || 'USD'}) a été acceptée. Votre commande va être créée.`, 'offer_accepted');
    return { message: `Offre acceptée (${r2(offer.total)} ${offer.currency || 'USD'}). Le service commercial va créer votre commande.`, data: await this.detailData(fresh, asClient, asClient ? undefined : companyId) };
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

  /** Envoyer une offre au client : chaque ligne = un article avec son fournisseur retenu, au PRIX DU CATALOGUE (dans sa devise) */
  async createOffer(id: string, dto: CreateOfferDto, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (![RequisitionStatus.NEW, RequisitionStatus.IN_PROGRESS, RequisitionStatus.OFFER_SENT].includes(r.status)) {
      throw new BadRequestException("On ne peut plus envoyer d'offre sur cette demande.");
    }
    const items = await this.m.find(ClientRequisitionItem, { where: { requisitionId: r.id } });
    const byId = new Map(items.map((i) => [i.id, i]));
    const links = await this.m.find(ClientRequisitionItemSupplier, { where: { requisitionId: r.id, isSelected: true } });
    const companies = await this.companyLite(links.map((l) => l.supplierCompanyId as string));
    const seen = new Set<string>();
    const lines: RequisitionOfferLine[] = [];
    let currency: string | null = null;
    for (const [i, l] of dto.lines.entries()) {
      const item = byId.get(l.itemId);
      if (!item) throw new BadRequestException(`Ligne ${i + 1} : article introuvable dans cette demande.`);
      if (seen.has(item.id)) throw new BadRequestException(`Ligne ${i + 1} : « ${item.name} » est déjà dans l'offre.`);
      seen.add(item.id);
      const link = links.find((x) => x.itemId === item.id);
      if (!link || !link.supplierCompanyId) throw new BadRequestException(`« ${item.name} » : retenez d'abord une entreprise fournisseur.`);
      if (!link.productId) throw new BadRequestException(`« ${item.name} » : choisissez le produit dans le catalogue du fournisseur.`);
      const c = await this.assertSupplierProduct(link.supplierCompanyId, link.productId, link.variationId);
      // Une offre (donc une commande) a une seule devise
      if (currency && c.currency !== currency) {
        throw new BadRequestException(`« ${item.name} » est en ${c.currency}, les autres lignes en ${currency} : une offre a une seule devise.`);
      }
      currency = c.currency;
      lines.push({
        itemId: item.id,
        name: c.label,
        quantity: l.quantity,
        unitPrice: c.price,
        total: r2(l.quantity * c.price),
        supplierId: null,
        supplierName: companies.get(link.supplierCompanyId)?.name ?? null,
        supplierCompanyId: link.supplierCompanyId,
        productId: link.productId,
        variationId: link.variationId ?? null,
        note: l.note?.trim() || null,
      });
    }
    const itemsTotal = r2(lines.reduce((s, l) => s + l.total, 0));
    const total = itemsTotal;
    if (total <= 0) throw new BadRequestException("Le total de l'offre doit être supérieur à 0.");
    const cur = currency || 'USD';
    const offer = await this.m.save(
      ClientRequisitionOffer,
      this.m.create(ClientRequisitionOffer, {
        requisitionId: r.id,
        reference: reqReference('OFR'),
        lines, itemsTotal, deliveryFee: 0, serviceFee: 0, total, currency: cur,
        deliveryDays: null,
        validUntil: null,
        note: dto.note?.trim() || null,
        status: RequisitionOfferStatus.PROPOSED,
        createdById: staff.id,
      }),
    );
    if (!r.assignedToId) r.assignedToId = staff.id;
    r.status = RequisitionStatus.OFFER_SENT;
    await this.m.save(ClientRequisition, r);
    await this.common.event(r.id, 'OFFER_SENT', `Offre ${offer.reference} envoyée : ${total} ${cur}.`, staff.id);
    void this.common.notifyClient(r, 'Nouvelle offre pour votre demande', `Offre ${offer.reference} : ${total} ${cur}. Consultez-la et acceptez-la : votre commande sera ensuite créée.`, 'offer_sent', { offerId: offer.id });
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
  // ============================================================
  // 🏢 FOURNISSEURS = ENTREPRISES (table company) · 📦 PRODUITS DU CATALOGUE
  // ============================================================

  /** Prix actuel du catalogue : la variation (prix de détail) si elle est choisie, sinon le produit */
  private async catalogOf(productId: string, variationId?: string | null) {
    const p = await this.m.findOne(Product, { where: { id: productId }, relations: ['company', 'images'] });
    if (!p) throw new NotFoundException('Produit introuvable dans le catalogue.');
    let v: ProductVariation | null = null;
    if (variationId) {
      v = await this.m.findOne(ProductVariation, { where: { id: variationId, productId } });
      if (!v || !v.isActive) throw new BadRequestException('Variation introuvable ou désactivée pour ce produit.');
    }
    const price = v ? variationCatalogPrice(v, p) : productCatalogPrice(p);
    return {
      product: p,
      variation: v,
      price,
      currency: (p.currency || 'USD').toUpperCase(),
      companyId: (p as any).company?.id ?? null,
      label: v?.name ? `${p.name} — ${v.name}` : p.name,
      image: p.image || p.images?.[0]?.url || null,
    };
  }

  /** Le produit doit appartenir à l'entreprise fournisseur, être un produit (pas une annonce) et avoir un prix (toutes devises) */
  private async assertSupplierProduct(supplierCompanyId: string, productId: string, variationId?: string | null) {
    const c = await this.catalogOf(productId, variationId);
    if (c.companyId !== supplierCompanyId) throw new BadRequestException("Ce produit n'est pas dans le catalogue de cette entreprise.");
    if ((c.product as any).listingType && String((c.product as any).listingType) !== ListingType.PRODUCT) {
      throw new BadRequestException('Une annonce ne peut pas être utilisée : choisissez un produit du catalogue.');
    }
    if (!(c.price > 0)) throw new BadRequestException("Ce produit n'a pas de prix dans le catalogue.");
    return c;
  }

  private async companyLite(ids: string[]) {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map<string, any>();
    const rows = await this.common.dataSource.query(
      `SELECT id, companyName, phone, logo, typeCompany FROM company WHERE id IN (${list.map(() => '?').join(',')})`,
      list,
    );
    return new Map<string, any>(rows.map((c: any) => [String(c.id), { id: c.id, name: c.companyName, phone: c.phone, logo: c.logo, type: c.typeCompany }]));
  }

  private async itemSuppliersOf(requisitionId: string, _companyId?: string) {
    const rows = await this.m
      .createQueryBuilder(ClientRequisitionItemSupplier, 'l')
      .where('l.requisitionId = :r', { r: requisitionId })
      .orderBy('l.isSelected', 'DESC')
      .addOrderBy('l.createdAt', 'ASC')
      .getMany();
    if (!rows.length) return [];
    const companies = await this.companyLite(rows.map((x) => x.supplierCompanyId as string));
    const out: any[] = [];
    for (const x of rows) {
      let product: any = null;
      if (x.productId) {
        try {
          const c = await this.catalogOf(x.productId, x.variationId);
          product = { id: c.product.id, variationId: c.variation?.id ?? null, name: c.label, price: c.price, currency: c.currency, image: c.image };
        } catch {
          product = { id: x.productId, variationId: x.variationId ?? null, missing: true };
        }
      }
      out.push({
        ...x,
        supplierCompany: x.supplierCompanyId ? companies.get(x.supplierCompanyId) ?? { id: x.supplierCompanyId } : null,
        product,
        /** La ligne est complète : entreprise + produit du catalogue */
        complete: !!(x.supplierCompanyId && x.productId && product && !product.missing),
      });
    }
    return out;
  }

  /** Produit d'une réquisition ouverte, vue par le service commercial de Favor Group */
  private async openItem(id: string, itemId: string, scope: { companyId: string | null }) {
    if (!scope.companyId) throw new BadRequestException('Aucune entreprise active.');
    const r = await this.common.loadForCompany(id, scope.companyId);
    if (![RequisitionStatus.NEW, RequisitionStatus.IN_PROGRESS, RequisitionStatus.OFFER_SENT].includes(r.status)) {
      throw new BadRequestException('Les fournisseurs ne se modifient plus après l\'acceptation de l\'offre.');
    }
    const item = await this.m.findOne(ClientRequisitionItem, { where: { id: itemId, requisitionId: r.id } });
    if (!item) throw new NotFoundException('Produit introuvable dans cette réquisition.');
    return { r, item };
  }

  /** Un seul fournisseur retenu par produit */
  private async unselectOthers(itemId: string) {
    await this.m.createQueryBuilder().update(ClientRequisitionItemSupplier).set({ isSelected: false }).where('itemId = :i', { i: itemId }).execute();
  }

  async addItemSupplier(id: string, itemId: string, dto: AddItemSupplierDto, staff: UserEntity, scope: { companyId: string | null } = { companyId: null }) {
    const { r, item } = await this.openItem(id, itemId, scope);
    const company = (await this.companyLite([dto.supplierCompanyId])).get(dto.supplierCompanyId);
    if (!company) throw new NotFoundException('Entreprise fournisseur introuvable.');
    let c: any = null;
    if (dto.productId) c = await this.assertSupplierProduct(dto.supplierCompanyId, dto.productId, dto.variationId);
    else if (dto.variationId) throw new BadRequestException('Choisissez d\'abord le produit.');

    const dupQb = this.m
      .createQueryBuilder(ClientRequisitionItemSupplier, 'l')
      .where('l.itemId = :i AND l.supplierCompanyId = :c', { i: item.id, c: dto.supplierCompanyId });
    if (dto.productId) dupQb.andWhere('l.productId = :p', { p: dto.productId });
    else dupQb.andWhere('l.productId IS NULL');
    if (await dupQb.getOne()) throw new BadRequestException('Cette entreprise (et ce produit) est déjà enregistrée pour cet article : modifiez la ligne.');

    if (dto.isSelected) await this.unselectOthers(item.id);
    const saved = await this.m.save(
      ClientRequisitionItemSupplier,
      this.m.create(ClientRequisitionItemSupplier, {
        requisitionId: r.id, itemId: item.id, supplierId: null, supplierCompanyId: dto.supplierCompanyId,
        productId: dto.productId ?? null, variationId: dto.variationId ?? null, companyId: scope.companyId,
        unitCost: c ? c.price : null, availableQuantity: dto.availableQuantity ?? null, deliveryDays: dto.deliveryDays ?? null,
        note: dto.note?.trim() || null, isSelected: !!dto.isSelected, createdById: staff.id,
      }),
    );
    if (item.status === RequisitionItemStatus.PENDING) await this.m.update(ClientRequisitionItem, { id: item.id }, { status: RequisitionItemStatus.FOUND });
    if (r.status === RequisitionStatus.NEW) await this.m.update(ClientRequisition, { id: r.id }, { status: RequisitionStatus.IN_PROGRESS, assignedToId: r.assignedToId ?? staff.id });
    await this.common.event(
      r.id, 'SUPPLIER_FOUND',
      `« ${item.name} » : fournisseur ${company.name ?? ''}${c ? `, produit « ${c.label} » (${c.price} ${c.currency}/u)` : ' (produit à choisir dans son catalogue)'}.`,
      staff.id, false, { itemId: item.id, supplierCompanyId: dto.supplierCompanyId, productId: dto.productId ?? null },
    );
    return { message: c ? 'Fournisseur et produit enregistrés pour cet article.' : 'Fournisseur enregistré. Choisissez son produit dans son catalogue.', data: { ...saved, supplierCompany: company } };
  }

  private async ownLink(itemId: string, linkId: string, _scope?: { companyId: string | null }) {
    const link = await this.m.findOne(ClientRequisitionItemSupplier, { where: { id: linkId, itemId } });
    if (!link) throw new NotFoundException('Fournisseur introuvable pour cet article.');
    return link;
  }

  async updateItemSupplier(id: string, itemId: string, linkId: string, dto: UpdateItemSupplierDto, staff: UserEntity, scope: { companyId: string | null } = { companyId: null }) {
    const { r, item } = await this.openItem(id, itemId, scope);
    const link = await this.ownLink(item.id, linkId);
    if (dto.productId !== undefined || dto.variationId !== undefined) {
      if (!link.supplierCompanyId) throw new BadRequestException("Cette ancienne ligne n'a pas d'entreprise fournisseur : ajoutez une nouvelle ligne.");
      const productId = dto.productId ?? link.productId;
      if (!productId) throw new BadRequestException('Choisissez le produit.');
      const variationId = dto.productId && dto.productId !== link.productId ? dto.variationId ?? null : dto.variationId ?? link.variationId ?? null;
      const c = await this.assertSupplierProduct(link.supplierCompanyId, productId, variationId);
      link.productId = productId;
      link.variationId = variationId;
      link.unitCost = c.price;
    }
    if (dto.availableQuantity !== undefined) link.availableQuantity = dto.availableQuantity;
    if (dto.deliveryDays !== undefined) link.deliveryDays = dto.deliveryDays;
    if (dto.note !== undefined) link.note = dto.note?.trim() || null;
    if (dto.isSelected !== undefined) {
      if (dto.isSelected) await this.unselectOthers(item.id);
      link.isSelected = dto.isSelected;
    }
    const saved = await this.m.save(ClientRequisitionItemSupplier, link);
    if (dto.isSelected) await this.common.event(r.id, 'SUPPLIER_SELECTED', `« ${item.name} » : fournisseur retenu.`, staff.id, false, { itemId: item.id, supplierCompanyId: link.supplierCompanyId });
    return { message: 'Fournisseur de l\'article modifié.', data: saved };
  }

  async removeItemSupplier(id: string, itemId: string, linkId: string, staff: UserEntity, scope: { companyId: string | null } = { companyId: null }) {
    const { r, item } = await this.openItem(id, itemId, scope);
    const link = await this.ownLink(item.id, linkId);
    await this.m.delete(ClientRequisitionItemSupplier, { id: link.id });
    await this.common.event(r.id, 'SUPPLIER_REMOVED', `« ${item.name} » : fournisseur retiré.`, staff.id, false, { itemId: item.id, supplierCompanyId: link.supplierCompanyId });
    return { message: 'Fournisseur retiré de cet article.', data: { id: linkId } };
  }

  // ---- Listes pour le commercial ----
  async searchSupplierCompanies(q: SupplierCompaniesQueryDto, companyId: string) {
    await this.common.assertGroupCompany(companyId);
    const { page, limit, skip } = reqPage(q.page, q.limit, 100);
    const params: any[] = [];
    let where = "WHERE (c.typePlatform IS NULL OR c.typePlatform <> 'FavorGroup')";
    if (q.search?.trim()) {
      where += ' AND (c.companyName LIKE ? OR c.phone LIKE ?)';
      params.push(`%${q.search.trim()}%`, `%${q.search.trim().replace(/[\s\-().]/g, '')}%`);
    }
    const rows = await this.common.dataSource.query(
      `SELECT c.id, c.companyName, c.phone, c.logo, c.typeCompany FROM company c ${where} ORDER BY c.companyName ASC LIMIT ? OFFSET ?`,
      [...params, limit, skip],
    );
    const cnt = await this.common.dataSource.query(`SELECT COUNT(*) AS n FROM company c ${where}`, params);
    return {
      data: rows.map((c: any) => ({ id: c.id, name: c.companyName, phone: c.phone, logo: c.logo, type: c.typeCompany })),
      total: Number(cnt[0]?.n || 0),
      page,
      limit,
    };
  }

  async supplierCatalog(supplierCompanyId: string, q: SupplierProductsQueryDto, companyId: string) {
    await this.common.assertGroupCompany(companyId);
    const { page, limit, skip } = reqPage(q.page, q.limit, 100);
    const qb = this.m
      .createQueryBuilder(Product, 'p')
      .leftJoinAndSelect('p.images', 'img')
      .where('p.companyId = :c', { c: supplierCompanyId })
      .andWhere('(p.listingType IS NULL OR p.listingType = :lt)', { lt: ListingType.PRODUCT });
    if (q.search?.trim()) qb.andWhere('p.name LIKE :s', { s: `%${q.search.trim()}%` });
    const [rows, total] = await qb.orderBy('p.name', 'ASC').skip(skip).take(limit).getManyAndCount();
    const vars = rows.length ? await this.m.find(ProductVariation, { where: { productId: In(rows.map((p) => p.id)), isActive: true } }) : [];
    return {
      data: rows.map((p) => ({
        id: p.id,
        name: p.name,
        price: productCatalogPrice(p),
        currency: (p.currency || 'USD').toUpperCase(),
        status: (p as any).status ?? null,
        image: p.image || p.images?.[0]?.url || null,
        usable: productCatalogPrice(p) > 0,
        variations: vars.filter((v) => v.productId === p.id).map((v) => ({ id: v.id, name: v.name ?? v.sku, price: variationCatalogPrice(v, p), stock: v.stock })),
      })),
      total,
      page,
      limit,
    };
  }

  /** Adresses enregistrées du client (pour la commande) */
  async clientAddresses(id: string, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId, false);
    if (!r.clientUserId) return { data: [], message: "Ce client n'a pas de compte : il doit en créer un pour passer commande." };
    const rows = await this.common.dataSource.query(
      'SELECT id, firstName, lastName, address, phone, type, isDefault FROM address_user WHERE userId = ? ORDER BY isDefault DESC',
      [r.clientUserId],
    );
    return { data: rows };
  }

  /** Réquisitions disponibilisées à une entreprise (seule la permission compte, pas la branche) */
  private availableQb(companyId: string) {
    return this.m
      .createQueryBuilder(ClientRequisition, 'r')
      .where('1 = 1');
  }

  async availableForCommercial(q: AvailableRequisitionsQueryDto, user: UserEntity) {
    const companyId = (user as any).activeCompanyId;
    if (!companyId) throw new BadRequestException('Aucune entreprise active.');
    await this.common.assertGroupCompany(companyId);
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 20));
    const qb = this.availableQb(companyId);
    if (q.closed === true) qb.andWhere('r.commercialClosedAt IS NOT NULL');
    if (q.closed === false) qb.andWhere('r.commercialClosedAt IS NULL');
    if (q.mine) qb.andWhere('r.assignedToId = :me', { me: user.id });
    if (q.toComplete !== undefined) qb.andWhere('r.needsCompletion = :nc', { nc: q.toComplete ? 1 : 0 });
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
    const [rows, total] = await qb.orderBy('r.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    const ids = rows.map((r) => r.id);
    const counts: any[] = ids.length
      ? await this.common.dataSource.query(`SELECT requisitionId, COUNT(*) AS items FROM client_requisition_items WHERE requisitionId IN (?) GROUP BY requisitionId`, [ids])
      : [];
    const by = new Map(counts.map((c) => [String(c.requisitionId), Number(c.items)]));
    const aud: any[] = ids.length
      ? await this.common.dataSource.query(`SELECT requisitionId, COUNT(*) AS n FROM client_requisition_audios WHERE requisitionId IN (?) GROUP BY requisitionId`, [ids])
      : [];
    const byAudio = new Map(aud.map((c) => [String(c.requisitionId), Number(c.n)]));
    const data = rows.map((r) => ({ ...r, statusLabel: STATUS_LABEL[r.status], items: by.get(r.id) || 0, audios: byAudio.get(r.id) || 0, closed: !!r.commercialClosedAt }));
    const cnt: any[] = await this.common.dataSource.query(
      `SELECT SUM(commercialClosedAt IS NULL) AS open, SUM(commercialClosedAt IS NOT NULL) AS closed,
              SUM(commercialClosedAt IS NULL AND needsCompletion = 1) AS toComplete FROM client_requisitions`,
    );
    return {
      data, total, page, limit,
      counts: { open: Number(cnt[0]?.open || 0), closed: Number(cnt[0]?.closed || 0), toComplete: Number(cnt[0]?.toComplete || 0) },
    };
  }

  /** Détail d'une réquisition disponibilisée (vue du service commercial : sans notes internes) */
  async availableDetail(id: string, user: UserEntity) {
    const cid = (user as any).activeCompanyId;
    if (!cid) throw new BadRequestException('Aucune entreprise active.');
    const r = await this.common.loadForCompany(id, cid, false);
    // Vue de l'entreprise qui gère : tout (notes internes, offres, paiements, historique) avec SES fournisseurs trouvés
    const names = await this.common.userNames([r.commercialClosedById]);
    return {
      message: 'Réquisition.',
      data: { ...(await this.detailData(r, false, cid)), closed: !!r.commercialClosedAt, closedBy: r.commercialClosedById ? names.get(r.commercialClosedById) ?? null : null },
    };
  }

  /** ✅ Le service commercial valide la fin du traitement : la réquisition passe en lecture seule */
  async closeByCompany(id: string, dto: { note?: string }, staff: UserEntity, companyId: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (r.status === RequisitionStatus.ORDERED && r.linkedOrderId) {
      // La commande doit être terminée : livrée (ou rejetée) par Help
      const o = await this.common.dataSource.query('SELECT status FROM orders WHERE id = ? LIMIT 1', [r.linkedOrderId]);
      const st = String(o[0]?.status ?? '');
      if (st === OrderStatus.DELIVERED) {
        r.status = RequisitionStatus.DELIVERED;
        r.deliveredAt = r.deliveredAt ?? new Date();
        r.closedAt = r.closedAt ?? new Date();
      } else if (st !== OrderStatus.REJECTED) {
        throw new BadRequestException('La commande n\'est pas encore livrée : attendez que Help la termine.');
      }
    } else if (![RequisitionStatus.DELIVERED, RequisitionStatus.NOT_FOUND, RequisitionStatus.CANCELLED].includes(r.status)) {
      throw new BadRequestException('Terminez d\'abord la réquisition (commande livrée, introuvable ou annulée) avant de valider la fin du traitement.');
    }
    r.commercialClosedAt = new Date();
    r.commercialClosedById = staff.id;
    r.commercialCloseNote = dto.note?.trim() || null;
    await this.m.save(ClientRequisition, r);
    await this.common.event(r.id, 'COMMERCIAL_CLOSED', `Fin du traitement validée par le service commercial.${r.commercialCloseNote ? ` ${r.commercialCloseNote}` : ''}`, staff.id, false, { companyId });
    return { message: 'Fin du traitement validée. La réquisition est en lecture seule.', data: { id: r.id, commercialClosedAt: r.commercialClosedAt, commercialCloseNote: r.commercialCloseNote } };
  }

  // ============================================================
  // 🛒 CRÉER LA COMMANDE (service commercial) — Help traite ensuite la commande
  // ============================================================
  async createOrderFromOffer(id: string, dto: CreateRequisitionOrderDto, staff: UserEntity, companyId: string, lang?: string) {
    const r = await this.common.loadForCompany(id, companyId);
    if (r.status !== RequisitionStatus.ACCEPTED || !r.acceptedOfferId) throw new BadRequestException("Le client doit d'abord accepter une offre.");
    if (r.linkedOrderId) throw new BadRequestException('La commande de cette réquisition est déjà créée.');
    if (!r.clientUserId) throw new BadRequestException("Ce client n'a pas de compte : il doit en créer un pour passer commande.");
    const offer = await this.m.findOne(ClientRequisitionOffer, { where: { id: r.acceptedOfferId, requisitionId: r.id } });
    if (!offer || offer.status !== RequisitionOfferStatus.ACCEPTED) throw new BadRequestException('Offre acceptée introuvable.');
    const lines = (offer.lines || []).filter((l) => l.productId);
    if (!lines.length || lines.length !== (offer.lines || []).length) {
      throw new BadRequestException("Cette offre a des lignes sans produit du catalogue : refaites une offre aux prix du catalogue.");
    }

    // Adresse : une adresse enregistrée DU client
    const addr = await this.common.dataSource.query('SELECT id FROM address_user WHERE id = ? AND userId = ? LIMIT 1', [dto.addressUserId, r.clientUserId]);
    if (!addr[0]) throw new BadRequestException("Choisissez une adresse enregistrée du client.");

    // Prix : relus dans le catalogue, ils doivent être ceux de l'offre (même devise)
    const currency = String(offer.currency || 'USD').toUpperCase();
    const changes: any[] = [];
    const companyIds = new Set<string>();
    const orderItems: { productId: string; quantity: number; price: number; variationId?: string }[] = [];
    for (const l of lines) {
      const c = await this.assertSupplierProduct(l.supplierCompanyId as string, l.productId as string, l.variationId ?? null);
      if (r2(c.price) !== r2(l.unitPrice) || c.currency !== currency) {
        changes.push({ name: l.name, offerPrice: r2(l.unitPrice), offerCurrency: currency, catalogPrice: r2(c.price), catalogCurrency: c.currency });
      }
      companyIds.add(l.supplierCompanyId as string);
      orderItems.push({ productId: l.productId as string, quantity: l.quantity, price: c.price, ...(l.variationId ? { variationId: l.variationId } : {}) });
    }
    if (changes.length) {
      throw new ConflictException({
        message: 'Des prix ont changé dans le catalogue depuis l\'offre : refaites une offre aux nouveaux prix, que le client doit accepter.',
        changes,
      });
    }

    const client = await this.m.findOne(UserEntity, { where: { id: r.clientUserId } });
    if (!client) throw new NotFoundException('Compte du client introuvable.');
    const companies = await this.companyLite([...companyIds]);
    const types = [...new Set([...companies.values()].map((c) => c.type))];
    const type = types.length === 1 && types[0] && types[0] !== CompanyType.RESTAURANT ? (types[0] as CompanyType) : CompanyType.SHOP;
    const totalAmount = r2(orderItems.reduce((s, it) => s + it.price * it.quantity, 0));

    const orderDto: any = {
      totalAmount,
      currency,
      addressUserId: dto.addressUserId,
      type,
      shopType: CompanyActivity.RETAILER,
      paymentMethod: PaymentMethod.MANUAL, // le client paie la commande ensuite (traitée par Help)
      whatsapp_number: dto.whatsappNumber || r.clientPhone || undefined,
      orderItems,
    };
    const order = await this.orders.createOrder(orderDto, client, undefined, lang);

    r.status = RequisitionStatus.ORDERED;
    r.linkedOrderId = order.id;
    await this.m.save(ClientRequisition, r);
    await this.common.event(
      r.id, 'ORDER_CREATED',
      `Commande ${order.invoiceNumber} créée (${totalAmount} ${currency}, ${companyIds.size} fournisseur(s)).`,
      staff.id, true, { orderId: order.id },
    );
    void this.common.notifyClient(r, 'Votre commande est créée', `Votre demande ${r.reference} est devenue la commande ${order.invoiceNumber} (${totalAmount} ${currency}).`, 'order_created', { orderId: order.id });
    return {
      message: 'Commande créée. Help la traite maintenant : paiement et livraison.',
      data: { requisitionId: r.id, status: r.status, orderId: order.id, invoiceNumber: order.invoiceNumber, totalAmount, currency, suppliers: companyIds.size },
    };
  }

  async assertGroup(companyId: string) {
    return this.common.assertGroupCompany(companyId);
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
