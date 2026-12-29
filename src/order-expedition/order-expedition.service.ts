// src/order-expedition/order-expedition.service.ts
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, forwardRef } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not } from 'typeorm';
import { OrderEntity } from 'src/order/entities/order.entity';
import { SubOrderEntity } from 'src/sub-order/entities/sub-order.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { BranchEntity } from 'src/branch/entity/branch.entity';
import { Shipment } from 'src/shipment/entity/shipment.entity';
import { PackageDetails } from 'src/shipment/entity/package-details.entity';
import { ShipmentTracking } from 'src/shipment/entity/shipment_tracking.entity';
import { ShipmentStatus } from 'src/shipment/enum/shipment.dto';
import { Supply } from 'src/supply/entities/supply.entity';
import { SupplyShipmentItem } from 'src/supply/entities/supply-shipment-item.entity';
import { SupplyEventType, SupplyStatus } from 'src/supply/enums/supply.enum';
import { SupplyHistoryService } from 'src/supply/supply-history.service';
import { UserEntity } from 'src/users/entities/user.entity';
import { TrackingNumberUtil } from 'src/users/utility/helpers/tracking-number.util';
import { GeneratePin } from 'src/users/utility/helpers/GeneratePin.util';
import { NotificationsService } from 'src/notification/notifications.service';
import { NotificationType } from 'src/notification/type/notification.type';
import { OrderExpeditionGroupEntity } from './order-expedition-group.entity';
import { ExpeditionChosenBy, ExpeditionConversionMode, ExpeditionGroupStatus, ExpeditionHandoverMode, ExpeditionHandoverStatus } from './order-expedition.enums';
import { ConvertGroupToShipmentDto, OrderExpeditionChoiceDto } from './order-expedition.dto';
import { OrderStatus } from 'src/order/enum/order.status.enum';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
/** Statuts où le colis est parti : refusés tant que tous les vendeurs ne sont pas reçus */
export const DEPARTED_STATUSES: string[] = [
  ShipmentStatus.SHIPPING_IN_PROGRESS,
  ShipmentStatus.TRANSIT,
  ShipmentStatus.ARRIVED_DESTINATION,
  ShipmentStatus.READY_FOR_DELIVERY,
  ShipmentStatus.DELIVERED,
  ShipmentStatus.COLLECTED,
];
/** Types d'entreprise qui peuvent expédier */
export const SHIPPING_COMPANY_TYPES: string[] = [
  CompanyType.SHIPPING,
  CompanyType.LOGISTIC_AGENCY,
  CompanyType.AGENCE,
  CompanyType.TRANSPORT_AGENCY,
];

const r2 = (n: any) => Math.round(Number(n || 0) * 100) / 100;

@Injectable()
export class OrderExpeditionService {
  private readonly logger = new Logger(OrderExpeditionService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly history: SupplyHistoryService,
    @Inject(forwardRef(() => NotificationsService))
    private readonly notifications: NotificationsService,
  ) {}

  private get m() {
    return this.dataSource.manager;
  }

  // ============================================================
  // 1) À LA COMMANDE : regrouper les vendeurs éloignés par ville de départ
  // ============================================================

  /**
   * Commande SHOP : chaque vendeur dont la ville (ou le pays) diffère de l'adresse de livraison
   * entre dans le groupe d'expédition de SA ville de départ. Les autres restent en livraison locale.
   * N'échoue jamais la création de la commande (erreurs journalisées).
   */
  async planForOrder(orderId: string, choices: OrderExpeditionChoiceDto[] | undefined, user: UserEntity | null) {
    try {
      return await this.dataSource.transaction((m) => this.plan(m, orderId, choices, user));
    } catch (e: any) {
      this.logger.warn(`Groupes d'expédition non créés pour ${orderId}: ${e?.message}`);
      return [];
    }
  }

  private async plan(m: EntityManager, orderId: string, choices: OrderExpeditionChoiceDto[] | undefined, user: UserEntity | null) {
    const order = await m.findOne(OrderEntity, { where: { id: orderId }, relations: ['addressUser', 'subOrders'] });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (String(order.type) !== CompanyType.SHOP) return [];
    const addr: any = order.addressUser;
    const destCityId: string | null = addr?.cityId ?? null;
    const destCountryId: string | null = addr?.countryId ?? null;
    if (!destCityId && !destCountryId) return []; // adresse sans ville : tout en livraison locale

    // Les groupes déjà en route ne sont plus touchés
    const existing = await m.find(OrderExpeditionGroupEntity, { where: { orderId } });
    if (existing.some((g) => g.status !== ExpeditionGroupStatus.PLANNED && g.status !== ExpeditionGroupStatus.CANCELLED)) {
      throw new ConflictException("L'expédition a déjà commencé : les groupes ne peuvent plus être recalculés.");
    }
    const keepChoice = new Map(existing.filter((g) => g.shippingCompanyId).map((g) => [`${g.originCountryId}|${g.originCityId}`, g]));

    const groups = new Map<string, { originCountryId: string | null; originCityId: string | null; subs: SubOrderEntity[] }>();
    const local: SubOrderEntity[] = [];
    for (const sub of order.subOrders ?? []) {
      const c: any = sub.company;
      const cityId = c?.cityId ?? null;
      const countryId = c?.countryId ?? null;
      const remote =
        (countryId && destCountryId && countryId !== destCountryId) ||
        (cityId && destCityId && cityId !== destCityId);
      if (!remote) {
        local.push(sub);
        continue;
      }
      const key = `${countryId}|${cityId}`;
      if (!groups.has(key)) groups.set(key, { originCountryId: countryId, originCityId: cityId, subs: [] });
      groups.get(key)!.subs.push(sub);
    }

    // On repart de zéro (seulement des groupes PLANNED)
    if (existing.length) await m.delete(OrderExpeditionGroupEntity, { orderId });
    await m.createQueryBuilder().update(SubOrderEntity)
      .set({ expeditionGroupId: null, handoverMode: null, handoverStatus: null, handoverReceivedAt: null, handoverReceivedById: null })
      .where('orderId = :o', { o: orderId }).execute();

    const created: OrderExpeditionGroupEntity[] = [];
    for (const [key, g] of groups) {
      const choice = choices?.find((x) => x.originCityId === g.originCityId);
      let shippingCompanyId: string | null = null;
      let chosenBy: ExpeditionChosenBy | null = null;
      let chosenById: string | null = null;
      if (choice?.shippingCompanyId && (await this.isShippingCompany(m, choice.shippingCompanyId))) {
        shippingCompanyId = choice.shippingCompanyId;
        chosenBy = ExpeditionChosenBy.CLIENT;
        chosenById = user?.id ?? null;
      } else if (keepChoice.get(key)) {
        const old = keepChoice.get(key)!;
        shippingCompanyId = old.shippingCompanyId ?? null;
        chosenBy = old.chosenBy ?? null;
        chosenById = old.chosenById ?? null;
      }
      const group = await m.save(
        OrderExpeditionGroupEntity,
        m.create(OrderExpeditionGroupEntity, {
          orderId,
          originCountryId: g.originCountryId,
          originCityId: g.originCityId,
          destinationCountryId: destCountryId,
          destinationCityId: destCityId,
          shippingCompanyId,
          chosenBy,
          chosenById,
          expeditionCost: 0,
          currency: order.currency ?? null,
          status: ExpeditionGroupStatus.PLANNED,
        }),
      );
      await m.update(SubOrderEntity, { id: In(g.subs.map((s) => s.id)) }, {
        expeditionGroupId: group.id,
        handoverMode: ExpeditionHandoverMode.DROP_OFF,
        handoverStatus: ExpeditionHandoverStatus.WAITING,
      });
      created.push(group);
    }
    await m.update(OrderEntity, { id: orderId }, { expeditionCost: 0 } as any);
    return created;
  }

  private async isShippingCompany(m: EntityManager, id: string) {
    const c = await m.findOne(CompanyEntity, { where: { id } });
    return !!c && SHIPPING_COMPANY_TYPES.includes(String((c as any).typeCompany));
  }

  // ============================================================
  // 2) CONSULTATION / CHOIX
  // ============================================================

  private isAdmin(u: UserEntity) {
    return ADMIN_ROLES.includes(String((u as any)?.role ?? ''));
  }

  private async memberCompanyIds(userId: string): Promise<string[]> {
    const rows = await this.dataSource.query('SELECT DISTINCT companyId FROM user_has_company WHERE userId = ?', [userId]);
    return rows.map((r: any) => String(r.companyId));
  }

  /** Client de la commande, admin, vendeur de la commande ou entreprise d'expédition d'un groupe */
  private async access(order: OrderEntity, user: UserEntity, groups: OrderExpeditionGroupEntity[], subs: SubOrderEntity[]) {
    if (this.isAdmin(user)) return 'MANAGER';
    if ((order as any).userId === user.id || order.user?.id === user.id) return 'CLIENT';
    const mine = await this.memberCompanyIds(user.id);
    if (groups.some((g) => g.shippingCompanyId && mine.includes(g.shippingCompanyId))) return 'SHIPPER';
    if (subs.some((s) => s.company?.id && mine.includes(s.company.id))) return 'VENDOR';
    throw new ForbiddenException("Vous n'avez pas accès à l'expédition de cette commande.");
  }

  private async load(orderId: string) {
    const order = await this.m.findOne(OrderEntity, { where: { id: orderId }, relations: ['user', 'subOrders'] });
    if (!order) throw new NotFoundException('Commande introuvable.');
    const groups = await this.m.find(OrderExpeditionGroupEntity, { where: { orderId }, relations: ['shippingCompany'], order: { createdAt: 'ASC' } });
    return { order, groups, subs: order.subOrders ?? [] };
  }

  async listForOrder(orderId: string, user: UserEntity) {
    const { order, groups, subs } = await this.load(orderId);
    await this.access(order, user, groups, subs);
    const cityIds = [...new Set(groups.flatMap((g) => [g.originCityId, g.destinationCityId]).filter(Boolean) as string[])];
    const cities = cityIds.length ? await this.dataSource.query(`SELECT id, name FROM cities WHERE id IN (${cityIds.map(() => '?').join(',')})`, cityIds).catch(() => []) : [];
    const cityName = (id?: string | null) => cities.find((c: any) => c.id === id)?.name ?? null;
    const shipments = groups.filter((g) => g.shipmentId).length
      ? await this.m.find(Shipment, { where: { id: In(groups.filter((g) => g.shipmentId).map((g) => g.shipmentId as string)) }, relations: ['package'] })
      : [];
    const data = groups.map((g) => {
      const sh: any = shipments.find((s) => s.id === g.shipmentId);
      const vendors = subs.filter((s) => (s as any).expeditionGroupId === g.id);
      return {
        id: g.id,
        status: g.status,
        /** null = pas encore transformé en shipment (bouton « Transformer en shipment ») */
        conversionMode: g.conversionMode ?? null,
        convertedAt: g.convertedAt ?? null,
        origin: { countryId: g.originCountryId, cityId: g.originCityId, city: cityName(g.originCityId) },
        destination: { countryId: g.destinationCountryId, cityId: g.destinationCityId, city: cityName(g.destinationCityId) },
        shippingCompany: g.shippingCompany ? { id: g.shippingCompany.id, name: (g.shippingCompany as any).companyName, phone: (g.shippingCompany as any).phone } : null,
        chosenBy: g.chosenBy ?? null,
        vendors: vendors.map((s) => ({
          subOrderId: s.id,
          company: s.company ? { id: s.company.id, name: (s.company as any).companyName, phone: (s.company as any).phone } : null,
          invoiceNumber: s.invoiceNumber,
          handoverMode: (s as any).handoverMode,
          handoverStatus: (s as any).handoverStatus,
          receivedAt: (s as any).handoverReceivedAt ?? null,
        })),
        waiting: vendors.filter((s) => (s as any).handoverStatus !== ExpeditionHandoverStatus.RECEIVED).length,
        shipment: sh
          ? {
              id: sh.id, trackingNumber: sh.trackingNumber, status: sh.status,
              weight: sh.package?.weight ?? null,
              expeditionCost: r2(sh.totalPrice), amountPaid: r2(sh.amountPaid), balanceDue: r2(sh.balanceDue ?? Number(sh.totalPrice || 0) - Number(sh.amountPaid || 0)),
              paymentStatus: sh.paymentStatus ?? null,
            }
          : null,
        expeditionCost: r2(g.expeditionCost),
        currency: g.currency ?? order.currency ?? null,
      };
    });
    const localVendors = subs.filter((s) => !(s as any).expeditionGroupId).map((s) => ({ subOrderId: s.id, company: s.company ? { id: s.company.id, name: (s.company as any).companyName } : null }));
    return {
      data: {
        orderId,
        shippingCost: r2(order.shippingCost),
        expeditionCost: r2((order as any).expeditionCost),
        localVendors,
        groups: data,
      },
    };
  }

  /** Entreprises d'expédition proposées (types SHIPPING, LOGISTIC_AGENCY, AGENCE, TRANSPORT_AGENCY) */
  async shippingCompanies(search?: string) {
    const params: any[] = [...SHIPPING_COMPANY_TYPES];
    let where = `typeCompany IN (${SHIPPING_COMPANY_TYPES.map(() => '?').join(',')})`;
    if (search?.trim()) {
      where += ' AND (companyName LIKE ? OR phone LIKE ?)';
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const rows = await this.dataSource.query(`SELECT id, companyName, phone, logo, typeCompany FROM company WHERE ${where} ORDER BY companyName ASC LIMIT 100`, params);
    return { data: rows.map((c: any) => ({ id: c.id, name: c.companyName, phone: c.phone, logo: c.logo, type: c.typeCompany })) };
  }

  /** Choisir (ou changer) l'entreprise d'expédition d'un groupe : le client ou la personne qui gère la commande */
  async chooseCompany(orderId: string, groupId: string, shippingCompanyId: string, user: UserEntity) {
    const { order, groups, subs } = await this.load(orderId);
    const role = await this.access(order, user, groups, subs);
    if (role !== 'CLIENT' && role !== 'MANAGER') throw new ForbiddenException("Seul le client ou la personne qui gère la commande peut choisir l'entreprise d'expédition.");
    const g = groups.find((x) => x.id === groupId);
    if (!g) throw new NotFoundException("Groupe d'expédition introuvable.");
    if (!(await this.isShippingCompany(this.m, shippingCompanyId))) throw new BadRequestException("Cette entreprise n'est pas une entreprise d'expédition.");
    if (g.status === ExpeditionGroupStatus.SHIPPED || g.status === ExpeditionGroupStatus.CANCELLED) {
      throw new BadRequestException("L'expédition a déjà commencé : l'entreprise ne peut plus être changée.");
    }
    if (g.shipmentId) {
      const sh = await this.m.findOne(Shipment, { where: { id: g.shipmentId } });
      if (sh && sh.status !== ShipmentStatus.PENDING) throw new BadRequestException("Le colis est déjà pris en charge : l'entreprise ne peut plus être changée.");
      if (role === 'CLIENT') throw new ForbiddenException("La commande est validée : demandez le changement à la personne qui gère la commande.");
    }
    await this.dataSource.transaction(async (m) => {
      await m.update(OrderExpeditionGroupEntity, { id: g.id }, {
        shippingCompanyId,
        chosenBy: role === 'CLIENT' ? ExpeditionChosenBy.CLIENT : ExpeditionChosenBy.MANAGER,
        chosenById: user.id,
      });
      if (g.shipmentId) {
        await m.update(Shipment, { id: g.shipmentId }, { shippingCompanyId } as any);
        await m.update(Supply, { shipmentId: g.shipmentId }, { companyId: shippingCompanyId });
        await m.update(Supply, { orderId, subOrderId: In(subs.filter((s) => (s as any).expeditionGroupId === g.id).map((s) => s.id)) }, { companyId: shippingCompanyId });
      }
    });
    return { message: "Entreprise d'expédition enregistrée.", data: (await this.listForOrder(orderId, user)).data };
  }

  /** Mode de remise d'un vendeur : il apporte (DROP_OFF) ou l'entreprise ramasse (PICKUP) */
  async setHandover(orderId: string, subOrderId: string, mode: ExpeditionHandoverMode, user: UserEntity) {
    const { order, groups, subs } = await this.load(orderId);
    const role = await this.access(order, user, groups, subs);
    const sub = subs.find((s) => s.id === subOrderId && (s as any).expeditionGroupId);
    if (!sub) throw new NotFoundException("Ce vendeur n'est pas dans un groupe d'expédition.");
    if (role === 'VENDOR') {
      const mine = await this.memberCompanyIds(user.id);
      if (!sub.company?.id || !mine.includes(sub.company.id)) throw new ForbiddenException('Vous ne pouvez changer que la remise de votre boutique.');
    }
    if ((sub as any).handoverStatus === ExpeditionHandoverStatus.RECEIVED) throw new BadRequestException('Marchandise déjà reçue.');
    await this.m.update(SubOrderEntity, { id: sub.id }, { handoverMode: mode });
    return { message: mode === ExpeditionHandoverMode.PICKUP ? "Ramassage chez le vendeur par l'entreprise d'expédition." : "Le vendeur apporte la marchandise à l'entreprise d'expédition.", data: { subOrderId: sub.id, handoverMode: mode } };
  }

  // ============================================================
  // 3) VALIDATION DE LA COMMANDE
  // ============================================================

  /** Ce dont la validation a besoin : frais de livraison seulement s'il y a des vendeurs locaux */
  async validationState(orderId: string) {
    let groups = await this.m.find(OrderExpeditionGroupEntity, { where: { orderId, status: Not(ExpeditionGroupStatus.CANCELLED) } });
    // 📦 Commande passée avant le groupage (ou groupes non créés) : on les calcule maintenant,
    //    pour que seuls les vendeurs LOCAUX demandent des frais de livraison.
    if (!groups.length) {
      const any = await this.m.count(OrderExpeditionGroupEntity, { where: { orderId } });
      if (!any) {
        await this.planForOrder(orderId, undefined, null);
        groups = await this.m.find(OrderExpeditionGroupEntity, { where: { orderId, status: Not(ExpeditionGroupStatus.CANCELLED) } });
      }
    }
    const subs = await this.m.find(SubOrderEntity, { where: { order: { id: orderId } } as any });
    const local = subs.filter((s) => !(s as any).expeditionGroupId).length;
    return {
      hasGroups: groups.length > 0,
      hasLocal: local > 0 || subs.length === 0,
      missingCompany: groups.filter((g) => !g.shippingCompanyId).length,
    };
  }

  private async trackingNumber(m: EntityManager) {
    for (let i = 0; i < 30; i++) {
      const tn = TrackingNumberUtil.generate();
      if (!(await m.count(Shipment, { where: { trackingNumber: tn } }))) return tn;
    }
    return `${Date.now()}`;
  }

  private async supplyReference(m: EntityManager) {
    const d = new Date();
    const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    for (let i = 0; i < 20; i++) {
      const ref = `SUP-${day}-${Math.floor(10000 + Math.random() * 90000)}`;
      if (!(await m.count(Supply, { where: { reference: ref } }))) return ref;
    }
    return `SUP-${day}-${Date.now()}`;
  }

  /** Branche de l'entreprise d'expédition dans une ville */
  private async companyBranch(m: EntityManager, companyId: string, cityId?: string | null) {
    if (!cityId) return null;
    return m.findOne(BranchEntity, { where: { company_id: companyId, cityId, deleted: false } as any, relations: ['city'] });
  }

  private async startGroup(
    m: EntityManager,
    groupId: string,
    user: UserEntity | null,
    opts: { mode?: ExpeditionConversionMode; weight?: number; shippingPrice?: number; note?: string } = {},
  ) {
    const mode = opts.mode ?? ExpeditionConversionMode.SUPPLY;
    const g = await m.findOne(OrderExpeditionGroupEntity, { where: { id: groupId }, lock: { mode: 'pessimistic_write' } });
    if (!g || g.status !== ExpeditionGroupStatus.PLANNED) return;
    if (!g.shippingCompanyId) throw new BadRequestException("Choisissez l'entreprise d'expédition.");
    const order = await m.findOne(OrderEntity, { where: { id: g.orderId }, relations: ['user', 'addressUser'] });
    if (!order) return;
    const subs = await m.find(SubOrderEntity, { where: { expeditionGroupId: g.id } as any, relations: ['items', 'items.product'] });
    const shipper = await m.findOne(CompanyEntity, { where: { id: g.shippingCompanyId } });
    const origin = await this.companyBranch(m, g.shippingCompanyId, g.originCityId);
    const destination = await this.companyBranch(m, g.shippingCompanyId, g.destinationCityId);
    const label = (b: any) => (b ? `${b.name}${b.city?.name ? ` (${b.city.name})` : ''}` : undefined);
    const addr: any = order.addressUser;
    const clientName = addr ? `${addr.firstName ?? ''} ${addr.lastName ?? ''}`.trim() : order.user?.fullName;
    const clientPhone = addr?.phone || order.user?.phone || order.whatsapp_number || null;
    const value = r2(subs.reduce((s, x) => s + Number(x.totalAmount || 0), 0));
    const vendorsNames = subs.map((s) => (s.company as any)?.companyName).filter(Boolean).join(', ');

    // UN shipment pour tout le groupe : sans poids et sans frais (l'entreprise d'expédition les mettra)
    // Contenu du colis : les articles de chaque vendeur du groupe
    const content = subs
      .map((s) => `${(s.company as any)?.companyName ?? 'Vendeur'} : ${(s.items ?? []).map((it: any) => `${it.product?.name ?? 'article'}${it.variationLabel ? ` (${it.variationLabel})` : ''} × ${Number(it.quantity || 0)}`).join(', ')}`)
      .join(' | ');
    const articles = subs.reduce((n, s) => n + (s.items ?? []).reduce((k, it: any) => k + Number(it.quantity || 0), 0), 0);
    const pkg = m.create(PackageDetails, {
      description: `Expédition groupée — commande ${order.invoiceNumber ?? order.id} (${subs.length} vendeur(s)) — ${content}${opts.note ? ` — ${opts.note}` : ''}`.slice(0, 2000),
      external_quantity: subs.length,
      internal_quantity: articles || subs.length,
      value,
      fragile: false,
      ...(opts.weight != null ? { weight: opts.weight } : {}),
    } as any);
    const price = opts.shippingPrice != null ? r2(opts.shippingPrice) : 0;
    const shipment = (await m.save(
      Shipment,
      m.create(Shipment, {
        trackingNumber: await this.trackingNumber(m),
        userId: (order as any).userId ?? order.user?.id ?? null,
        status: ShipmentStatus.PENDING,
        pickupEnabled: false,
        shippingEnabled: true,
        deliveryEnabled: false,
        shippingFrom: label(origin),
        shippingTo: label(destination),
        shippingCompanyId: g.shippingCompanyId,
        pickupPrice: 0,
        shippingPrice: price,
        deliveryPrice: 0,
        totalPrice: price,
        isPaid: false,
        paid: false,
        clientName: clientName || undefined,
        clientPhone: clientPhone || undefined,
        fournisseurName: vendorsNames.slice(0, 250) || undefined,
        whatsapp_number: order.whatsapp_number ?? undefined,
        pin: GeneratePin.generate(),
        package: pkg,
        orderId: order.id,
      } as any) as unknown as Shipment,
    )) as Shipment;
    await m.save(ShipmentTracking, m.create(ShipmentTracking, {
      shipmentId: shipment.id,
      shipment: { id: shipment.id } as Shipment,
      status: shipment.status,
      location: label(origin) ?? '',
      comment: `Expédition groupée créée depuis la commande ${order.invoiceNumber ?? order.id} (${mode === ExpeditionConversionMode.DIRECT ? 'directe' : 'par supply'}) — en attente de ${subs.length} vendeur(s)`,
    } as any));

    // SUPPLY : un supply par vendeur, traité par l'entreprise d'expédition — DIRECT : aucun supply
    for (const sub of mode === ExpeditionConversionMode.SUPPLY ? subs : []) {
      const exists = await m.findOne(Supply, { where: { orderId: order.id, subOrderId: sub.id, status: Not(SupplyStatus.CANCELLED) } });
      const itemsCount = (sub.items ?? []).reduce((s, it: any) => s + Number(it.quantity || 0), 0);
      const supply = exists ?? (await m.save(Supply, m.create(Supply, {
        reference: await this.supplyReference(m),
        orderId: order.id,
        subOrderId: sub.id,
        companyId: g.shippingCompanyId,
        customerId: (order as any).userId ?? order.user?.id ?? null,
        originBranchId: origin?.id ?? null,
        destinationBranchId: destination?.id ?? null,
        status: SupplyStatus.PENDING,
        invoiceNumber: sub.invoiceNumber || order.invoiceNumber || null,
        totalAmount: Number(sub.totalAmount || 0),
        currency: order.currency ?? null,
        itemsCount,
        notes: `Expédition groupée ${shipment.trackingNumber}`,
        createdById: user?.id ?? null,
      })));
      if (exists) await m.update(Supply, { id: exists.id }, { companyId: g.shippingCompanyId, originBranchId: origin?.id ?? null, destinationBranchId: destination?.id ?? null });
      await this.history.record(supply.id, {
        eventType: SupplyEventType.SUPPLY_CREATED,
        description: `Supply ${supply.reference} : ${(sub.company as any)?.companyName ?? 'vendeur'} → expédition groupée ${shipment.trackingNumber} (${shipper ? (shipper as any).companyName : ''})`,
        toStatus: SupplyStatus.PENDING,
        orderId: order.id,
        shipmentId: shipment.id,
        performedById: user?.id ?? null,
        payload: { expeditionGroupId: g.id, handoverMode: (sub as any).handoverMode },
      } as any, m);
    }

    await m.update(OrderExpeditionGroupEntity, { id: g.id }, {
      shipmentId: shipment.id,
      status: ExpeditionGroupStatus.COLLECTING,
      conversionMode: mode,
      convertedAt: new Date(),
      convertedById: user?.id ?? null,
    });
    await this.syncFromShipment(m, shipment.id); // poids et frais déjà donnés → reportés sur la commande
    return shipment;
  }

  // ============================================================
  // 3 bis) « TRANSFORMER EN SHIPMENT » (à la main) — directement ou par supply
  // ============================================================
  async convertGroup(orderId: string, groupId: string, dto: ConvertGroupToShipmentDto, user: UserEntity) {
    const { order, groups, subs } = await this.load(orderId);
    const role = await this.access(order, user, groups, subs);
    if (role !== 'MANAGER' && role !== 'SHIPPER') {
      throw new ForbiddenException("Seule la personne qui gère la commande ou l'entreprise d'expédition peut créer le shipment.");
    }
    if (![OrderStatus.VALIDATED, OrderStatus.PROCESSING, OrderStatus.COMPLETED].includes(order.status as OrderStatus)) {
      throw new BadRequestException("La commande doit d'abord être validée.");
    }
    const g = groups.find((x) => x.id === groupId);
    if (!g) throw new NotFoundException("Groupe d'expédition introuvable.");
    if (g.shipmentId) throw new BadRequestException('Le shipment de ce groupe est déjà créé.');
    if (g.status !== ExpeditionGroupStatus.PLANNED) throw new BadRequestException('Ce groupe ne peut plus être transformé.');
    if (dto.shippingCompanyId && dto.shippingCompanyId !== g.shippingCompanyId) {
      if (role !== 'MANAGER') throw new ForbiddenException("Seule la personne qui gère la commande peut changer l'entreprise d'expédition.");
      if (!(await this.isShippingCompany(this.m, dto.shippingCompanyId))) throw new BadRequestException("Cette entreprise n'est pas une entreprise d'expédition.");
      await this.m.update(OrderExpeditionGroupEntity, { id: g.id }, { shippingCompanyId: dto.shippingCompanyId, chosenBy: ExpeditionChosenBy.MANAGER, chosenById: user.id });
    }
    const mode = dto.mode ?? ExpeditionConversionMode.DIRECT;
    const shipment = await this.dataSource.transaction((m) =>
      this.startGroup(m, g.id, user, { mode, weight: dto.weight, shippingPrice: dto.shippingPrice, note: dto.note }),
    );
    if (!shipment) throw new BadRequestException("Le shipment n'a pas pu être créé.");
    return {
      message: mode === ExpeditionConversionMode.DIRECT
        ? `Shipment ${shipment.trackingNumber} créé directement depuis le groupe.`
        : `Shipment ${shipment.trackingNumber} créé, avec un supply par vendeur.`,
      data: (await this.listForOrder(orderId, user)).data,
    };
  }

  // ============================================================
  // 4) RÉCEPTION D'UN VENDEUR À LA BRANCHE DE L'ENTREPRISE D'EXPÉDITION
  // ============================================================
  async receiveVendor(orderId: string, groupId: string, subOrderId: string, user: UserEntity, note?: string) {
    const { order, groups, subs } = await this.load(orderId);
    const role = await this.access(order, user, groups, subs);
    if (role !== 'SHIPPER' && role !== 'MANAGER') throw new ForbiddenException("Seule l'entreprise d'expédition peut réceptionner la marchandise.");
    const g = groups.find((x) => x.id === groupId);
    if (!g) throw new NotFoundException("Groupe d'expédition introuvable.");
    if (g.status === ExpeditionGroupStatus.PLANNED) throw new BadRequestException("La commande n'est pas encore validée.");
    if (!g.shipmentId) throw new BadRequestException("Transformez d'abord le groupe en shipment.");
    if (g.status === ExpeditionGroupStatus.SHIPPED) throw new BadRequestException('Le colis est déjà parti.');

    const result = await this.dataSource.transaction(async (m) => {
      const sub = await m.findOne(SubOrderEntity, { where: { id: subOrderId, expeditionGroupId: g.id } as any, relations: ['items', 'items.product'] });
      if (!sub) throw new NotFoundException("Ce vendeur n'est pas dans ce groupe.");
      if ((sub as any).handoverStatus === ExpeditionHandoverStatus.RECEIVED) throw new BadRequestException('Marchandise déjà reçue.');
      // DIRECT : pas de supply — on note seulement que la marchandise du vendeur est reçue
      if (g.conversionMode === ExpeditionConversionMode.DIRECT) {
        await m.update(SubOrderEntity, { id: sub.id }, { handoverStatus: ExpeditionHandoverStatus.RECEIVED, handoverReceivedAt: new Date(), handoverReceivedById: user.id });
        await m.save(ShipmentTracking, m.create(ShipmentTracking, {
          shipmentId: g.shipmentId as string,
          shipment: { id: g.shipmentId } as Shipment,
          status: ShipmentStatus.PENDING,
          location: '',
          comment: `Marchandise de ${(sub.company as any)?.companyName ?? 'vendeur'} reçue (${(sub as any).handoverMode === ExpeditionHandoverMode.PICKUP ? 'ramassage' : 'apportée par le vendeur'})${note ? ` — ${note}` : ''}`,
        } as any));
        const left = await m.count(SubOrderEntity, { where: { expeditionGroupId: g.id, handoverStatus: ExpeditionHandoverStatus.WAITING } as any });
        if (!left) await m.update(OrderExpeditionGroupEntity, { id: g.id }, { status: ExpeditionGroupStatus.READY });
        return { waiting: left };
      }

      const supply = await m.findOne(Supply, { where: { orderId, subOrderId: sub.id, status: Not(SupplyStatus.CANCELLED) } });
      if (!supply) throw new NotFoundException('Supply du vendeur introuvable.');

      // Les articles du vendeur entrent dans le colis du groupe
      const items: any[] = sub.items ?? [];
      if (items.length) {
        await m.save(SupplyShipmentItem, items.map((it) => m.create(SupplyShipmentItem, {
          supplyId: supply.id,
          shipmentId: g.shipmentId as string,
          orderItemId: it.id,
          itemSource: 'SUB_ORDER_ITEM',
          productId: it.productId ?? it.product?.id ?? null,
          productName: it.product?.name ?? null,
          variationLabel: it.variationLabel ?? null,
          sku: it.sku ?? null,
          quantity: Number(it.quantity || 0),
          unitPrice: it.price != null ? Number(it.price) : null,
          checkedById: user.id,
        } as any)));
      }
      await m.update(Supply, { id: supply.id }, { shipmentId: g.shipmentId as string, shipmentCreatedAt: new Date() });
      await m.update(SubOrderEntity, { id: sub.id }, { handoverStatus: ExpeditionHandoverStatus.RECEIVED, handoverReceivedAt: new Date(), handoverReceivedById: user.id });
      await this.history.record(supply.id, {
        eventType: SupplyEventType.RECEIVED_AT_BRANCH,
        description: `Marchandise de ${(sub.company as any)?.companyName ?? 'vendeur'} reçue (${(sub as any).handoverMode === ExpeditionHandoverMode.PICKUP ? 'ramassage' : 'apportée par le vendeur'}) et ajoutée au colis${note ? ` — ${note}` : ''}`,
        orderId,
        shipmentId: g.shipmentId,
        performedById: user.id,
        payload: { expeditionGroupId: g.id, items: items.length },
      } as any, m);
      const fresh = await m.findOne(Supply, { where: { id: supply.id } });
      if (fresh) await this.history.advanceStatus(fresh, SupplyStatus.SHIPMENT_CREATED, 'Ajouté au colis groupé', m, { shipmentId: g.shipmentId, performedById: user.id } as any);

      const waiting = await m.count(SubOrderEntity, { where: { expeditionGroupId: g.id, handoverStatus: ExpeditionHandoverStatus.WAITING } as any });
      if (!waiting) await m.update(OrderExpeditionGroupEntity, { id: g.id }, { status: ExpeditionGroupStatus.READY });
      return { waiting };
    });

    if (!result.waiting && g.shippingCompanyId) {
      const ids = await this.dataSource.query('SELECT DISTINCT userId AS id FROM user_has_company WHERE companyId = ? LIMIT 50', [g.shippingCompanyId]);
      void this.notify(ids.map((r: any) => r.id), 'Colis complet', `Commande ${order.invoiceNumber ?? ''} : tous les vendeurs sont reçus. Mettez le poids et les frais d'expédition, puis expédiez.`, { orderId, groupId: g.id });
    }
    return {
      message: result.waiting ? `Marchandise reçue. Encore ${result.waiting} vendeur(s) attendu(s) avant le départ.` : 'Tous les vendeurs sont reçus : mettez le poids et les frais d\'expédition, puis expédiez.',
      data: (await this.listForOrder(orderId, user)).data,
    };
  }

  // ============================================================
  // 5) APPELÉ PAR LE SUBSCRIBER DES SHIPMENTS
  // ============================================================

  /** ⛔ Le colis d'un groupe ne part pas tant qu'un vendeur est attendu */
  async assertCanDepart(m: EntityManager, shipmentId: string, nextStatus: string) {
    if (!DEPARTED_STATUSES.includes(String(nextStatus))) return;
    const g = await m.findOne(OrderExpeditionGroupEntity, { where: { shipmentId } });
    if (!g || g.status === ExpeditionGroupStatus.CANCELLED) return;
    const waiting = await m.count(SubOrderEntity, { where: { expeditionGroupId: g.id, handoverStatus: ExpeditionHandoverStatus.WAITING } as any });
    if (waiting > 0) {
      throw new BadRequestException(`Le colis attend encore ${waiting} vendeur(s) : il ne peut pas partir avant d'avoir tout reçu.`);
    }
  }

  /** Montant du shipment : pickup + expédition + livraison (le total enregistré n'est pas toujours recalculé) */
  private shipmentAmount(sh: any) {
    const sum = r2(Number(sh.pickupPrice || 0) + Number(sh.shippingPrice || 0) + Number(sh.deliveryPrice || 0));
    return sum > 0 ? sum : r2(sh.totalPrice);
  }

  /** expeditionCost de la commande = groupes d'expédition + autres shipments liés à la commande (ex. créés par supply) */
  private async recomputeOrderCost(m: EntityManager, orderId: string) {
    const g = await m.query(`SELECT COALESCE(SUM(expeditionCost),0) AS total FROM order_expedition_groups WHERE orderId = ? AND status <> 'CANCELLED'`, [orderId]);
    const o = await m.query(
      `SELECT COALESCE(SUM(COALESCE(s.pickupPrice,0) + COALESCE(s.shippingPrice,0) + COALESCE(s.deliveryPrice,0)),0) AS total
         FROM shipments s
        WHERE s.orderId = ?
          AND NOT EXISTS (SELECT 1 FROM order_expedition_groups x WHERE x.shipmentId COLLATE utf8mb4_unicode_ci = s.id COLLATE utf8mb4_unicode_ci)`,
      [orderId],
    );
    const total = r2(Number(g[0]?.total || 0) + Number(o[0]?.total || 0));
    // 🧮 Le total de la commande est recalculé : articles + livraison + EXPÉDITION + frais de transaction
    const ord: any = await m.findOne(OrderEntity, { where: { id: orderId } });
    const grandTotal = ord
      ? r2(Number(ord.totalAmount || 0) + Number(ord.shippingCost || 0) + total + Number(ord.transactionFee || 0))
      : undefined;
    await m.update(OrderEntity, { id: orderId }, { expeditionCost: total, ...(grandTotal !== undefined ? { grandTotal } : {}) } as any);
    return total;
  }

  /** 💰 Reporte le poids et les frais d'expédition du shipment sur son groupe, puis sur la commande */
  async syncFromShipment(m: EntityManager, shipmentId: string) {
    const sh: any = await m.findOne(Shipment, { where: { id: shipmentId }, relations: ['package'] });
    if (!sh) return;
    const g = await m.findOne(OrderExpeditionGroupEntity, { where: { shipmentId } });
    const orderId: string | null = g?.orderId ?? sh.orderId ?? null;
    if (!orderId) return; // shipment sans commande : rien à reporter
    const cost = this.shipmentAmount(sh);
    let changed = false;
    if (g) {
      const weight = sh.package?.weight != null ? Number(sh.package.weight) : null;
      const departed = DEPARTED_STATUSES.includes(String(sh.status));
      changed = r2(g.expeditionCost) !== cost;
      await m.update(OrderExpeditionGroupEntity, { id: g.id }, {
        expeditionCost: cost,
        weight,
        ...(departed && g.status !== ExpeditionGroupStatus.CANCELLED ? { status: ExpeditionGroupStatus.SHIPPED } : {}),
      });
    }
    const before = await m.findOne(OrderEntity, { where: { id: orderId }, relations: ['user'] });
    const total = await this.recomputeOrderCost(m, orderId);
    if (!g) changed = r2((before as any)?.expeditionCost) !== total;
    if (changed && cost > 0 && before) {
      const uid = (before as any).userId ?? before.user?.id;
      if (uid) void this.notify([uid], "Frais d'expédition", `Commande ${before.invoiceNumber ?? ''} : frais d'expédition de ${cost} ${sh.currency ?? before.currency ?? ''}. Ils se paient sur l'expédition ${sh.trackingNumber}.`, { orderId, shipmentId });
    }
  }

  private async notify(ids: string[], title: string, body: string, data: Record<string, any>) {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return;
    try {
      await this.notifications.sendAndSaveNotificationToUsers(list, title, body, NotificationType.ORDER_UPDATED, { category: 'order-expedition', ...data });
    } catch (e: any) {
      this.logger.warn(`Notification expédition: ${e?.message}`);
    }
  }
}
