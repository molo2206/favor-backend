import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { OrderEntity } from './entities/order.entity';
import { OrderEditHistoryEntity } from './entities/order-edit-history.entity';
import { OrderItemEntity } from 'src/order-item/entities/order-item.entity';
import { SubOrderEntity } from 'src/sub-order/entities/sub-order.entity';
import { SubOrderItemEntity } from 'src/sub-order-item/entities/sub-order-item.entity';
import { Product } from 'src/products/entities/product.entity';
import { ListingType } from 'src/products/enum/listing-type.enum';
import { UserEntity } from 'src/users/entities/user.entity';
import { UserRole } from 'src/users/enum/user-role-enum';
import { OrderStatus } from 'src/order/enum/order.status.enum';
import { PaymentStatus } from 'src/transaction/enum/payment.status.enum';
import { CompanyActivity } from 'src/company/enum/activity.company.enum';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { ItemAvailabilityStatus, availabilityRequiredFor } from './enum/availability-status.enum';
import { ProductAttributeService } from 'src/AttributGlobal/product-attribute.service';
import { PermissionHelper } from 'src/users/utility/helpers/permission.helper';
import { PushNotificationHelper } from 'src/users/utility/helpers/push-notification.helper';
import { OrderExpeditionService } from 'src/order-expedition/order-expedition.service';
import { OrderService } from './order.service';
import { EditOrderDto, EditOrderItemDto } from './dto/edit-order.dto';
import { cleanCustomerNote } from './utils/customer-note.util';

type EditMode = 'CLIENT' | 'MANAGER';

interface ItemSnap {
  orderItemId: string;
  productId: string;
  name: string | null;
  variationLabel: string | null;
  quantity: number;
  price: number;
  customerNote?: string | null;
}

/**
 * ✏️ MODIFICATION D'UNE COMMANDE EN ATTENTE (31/12/2026)
 *
 *  Qui : le client (sa propre commande) ou un gestionnaire de commande à la demande du client
 *        (SUPER_ADMIN, ou droit « modifier » / « gérer » sur la ressource commandes du type : ORDERS_SHOP…).
 *  Quand : uniquement tant que la commande est EN ATTENTE et NON payée. Après validation : refus.
 *  Quoi : quantité d'un article, retrait d'un article, ajout d'un article, adresse de livraison.
 *        Client et gestionnaire peuvent ajouter des articles de n'importe quelle boutique
 *        (une nouvelle boutique crée sa sous-commande).
 *  Recalcul : sous-commandes, total des articles, total général ; groupes d'expédition par ville.
 *        Changement de ville de livraison → frais de livraison remis à 0, à refixer par l'équipe.
 *  Trace : table order_edit_history (avant / après) ; notification au client, aux vendeurs, à l'équipe.
 */
@Injectable()
export class OrderEditService {
  private readonly logger = new Logger(OrderEditService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly productAttributeService: ProductAttributeService,
    private readonly permissionHelper: PermissionHelper,
    private readonly pushNotificationHelper: PushNotificationHelper,
    @Inject(forwardRef(() => OrderExpeditionService))
    private readonly orderExpedition: OrderExpeditionService,
    @Inject(forwardRef(() => OrderService))
    private readonly orderService: OrderService,
  ) { }

  // ============================================================
  // ROUTES
  // ============================================================

  editByClient(orderId: string, dto: EditOrderDto, user: UserEntity) {
    return this.edit(orderId, dto, user, 'CLIENT');
  }

  editByManager(orderId: string, dto: EditOrderDto, user: UserEntity) {
    return this.edit(orderId, dto, user, 'MANAGER');
  }

  async history(orderId: string, user: UserEntity) {
    const order = await this.dataSource.getRepository(OrderEntity).findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.userId !== user.id) await this.assertManager(order, user);
    const rows = await this.dataSource.getRepository(OrderEditHistoryEntity).find({
      where: { orderId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    return { message: 'Historique des modifications', data: rows };
  }

  // ============================================================
  // CŒUR
  // ============================================================

  private async edit(orderId: string, dto: EditOrderDto, user: UserEntity, mode: EditMode) {
    const lang = (user as any)?.preferredLanguage || 'fr';
    const hasItems = Array.isArray(dto.items) && dto.items.length > 0;
    const hasNote = dto.customerNote !== undefined;
    if (!hasItems && !dto.addressUserId && !hasNote) {
      throw new BadRequestException('Rien à modifier : indiquez des articles, une nouvelle adresse ou une note.');
    }
    if (mode === 'MANAGER' && String(dto.reason ?? '').trim().length < 3) {
      throw new BadRequestException('Indiquez le motif de la modification (ex. « à la demande du client par téléphone »).');
    }

    const result = await this.dataSource.transaction(async (m) => {
      await m.query('SELECT id FROM orders WHERE id = ? FOR UPDATE', [orderId]);
      const order = await m.findOne(OrderEntity, {
        where: { id: orderId },
        relations: ['orderItems', 'orderItems.product', 'orderItems.product.company', 'subOrders', 'subOrders.items', 'addressUser'],
      });
      if (!order) throw new NotFoundException('Commande introuvable.');

      // 🔐 Qui peut modifier
      if (mode === 'CLIENT') {
        if (order.userId !== user.id) throw new ForbiddenException("Vous ne pouvez modifier que vos propres commandes.");
      } else {
        await this.assertManager(order, user);
      }

      // 🔒 Seulement une commande en attente et non payée
      if (order.status !== OrderStatus.PENDING || order.paid || order.paymentStatus === PaymentStatus.PAID) {
        throw new BadRequestException(
          mode === 'CLIENT'
            ? "Cette commande est déjà validée ou payée : elle ne peut plus être modifiée. Contactez notre équipe pour toute demande."
            : "Cette commande est déjà validée ou payée : elle ne peut plus être modifiée ici.",
        );
      }

      const before = this.snapshot(order);
      const changes: string[] = [];
      const touchedCompanyIds = new Set<string>((order.subOrders ?? []).map((s) => s.company?.id).filter(Boolean) as string[]);
      const availability = availabilityRequiredFor(order.type) ? ItemAvailabilityStatus.PENDING : null;

      // ---------- Articles ----------
      if (hasItems) {
        await this.applyItems(m, order, dto.items!, mode, lang, availability, changes, touchedCompanyIds);
      }

      // ---------- Adresse ----------
      let cityChanged = false;
      if (dto.addressUserId && dto.addressUserId !== order.addressUserId) {
        const rows = await m.query(
          'SELECT a.id, a.cityId, a.countryId, c.countryId AS cityCountryId FROM address_user a LEFT JOIN cities c ON c.id = a.cityId WHERE a.id = ? AND a.userId = ? LIMIT 1',
          [dto.addressUserId, order.userId],
        );
        const addr = Array.isArray(rows) ? rows[0] : null;
        if (!addr) throw new BadRequestException("Adresse introuvable : choisissez une adresse enregistrée sur le compte du client.");
        cityChanged = (addr.cityId ?? null) !== (order.cityId ?? null);
        await m.update(OrderEntity, { id: order.id }, {
          addressUserId: addr.id,
          cityId: addr.cityId ?? null,
          countryId: addr.countryId ?? addr.cityCountryId ?? null,
        });
        order.addressUserId = addr.id;
        order.cityId = addr.cityId ?? null;
        changes.push(cityChanged ? 'Adresse de livraison changée (autre ville)' : 'Adresse de livraison changée');
      }

      // ---------- Note de la commande ----------
      if (hasNote) {
        const note = cleanCustomerNote(dto.customerNote);
        if ((note ?? null) !== ((order as any).customerNote ?? null)) {
          await m.update(OrderEntity, { id: order.id }, { customerNote: note } as any);
          changes.push(note ? `Note : « ${note} »` : 'Note retirée');
        }
      }

      if (!changes.length) throw new BadRequestException('Aucun changement : la commande est déjà ainsi.');

      // ---------- Recalcul ----------
      const totals = await this.recompute(m, order, cityChanged);

      const fresh = await m.findOne(OrderEntity, {
        where: { id: order.id },
        relations: ['orderItems', 'orderItems.product', 'subOrders', 'subOrders.items'],
      });
      const after = { ...this.snapshot(fresh!), ...totals };

      await m.save(
        OrderEditHistoryEntity,
        m.create(OrderEditHistoryEntity, {
          orderId: order.id,
          actorId: user.id,
          actorType: mode,
          reason: dto.reason?.trim() || null,
          summary: changes.join(' ; ').slice(0, 4000),
          before,
          after,
        }),
      );

      for (const s of fresh?.subOrders ?? []) if (s.company?.id) touchedCompanyIds.add(s.company.id);
      return { order: fresh!, changes, cityChanged, companyIds: [...touchedCompanyIds] };
    });

    // 📦 Groupes d'expédition par ville (commandes SHOP) : recalculés en gardant les entreprises déjà choisies
    if (String(result.order.type) === CompanyType.SHOP) {
      await this.orderExpedition.planForOrder(result.order.id, undefined, user);
    }

    this.notify(result.order, mode, user, result.changes, result.companyIds, result.cityChanged).catch((e) =>
      this.logger.warn(`Notifications de modification non envoyées (${result.order.id}) : ${e?.message ?? e}`),
    );

    const final = await this.orderService.findOne(result.order.id);
    return {
      message: result.cityChanged
        ? "Commande modifiée. La ville de livraison a changé : les frais de livraison seront recalculés par notre équipe."
        : 'Commande modifiée.',
      changes: result.changes,
      data: final.data,
    };
  }

  // ============================================================
  // ARTICLES
  // ============================================================

  private async applyItems(
    m: EntityManager,
    order: OrderEntity,
    lines: EditOrderItemDto[],
    mode: EditMode,
    lang: string,
    availability: ItemAvailabilityStatus | null,
    changes: string[],
    touchedCompanyIds: Set<string>,
  ) {
    const items = new Map((order.orderItems ?? []).map((i) => [i.id, i]));
    const removed = new Set<string>();
    const isWholesale = order.shopType === CompanyActivity.WHOLESALER || order.shopType === CompanyActivity.WHOLESALER_RETAILER;
    const checkStock = String(process.env.ORDER_CHECK_VARIATION_STOCK ?? 'false').toLowerCase() === 'true';

    for (const line of lines) {
      // ----- Article existant -----
      if (line.orderItemId) {
        const item = items.get(line.orderItemId);
        if (!item) throw new BadRequestException(`Article introuvable dans cette commande (${line.orderItemId}).`);
        const label = this.label(item);
        const qty = line.remove ? 0 : Number(line.quantity);

        // 📝 Note de l'article (ex. « sans oignon »)
        if (qty > 0 && line.customerNote !== undefined) {
          const note = cleanCustomerNote(line.customerNote);
          if ((note ?? null) !== ((item as any).customerNote ?? null)) {
            await m.update(OrderItemEntity, { id: item.id }, { customerNote: note } as any);
            const f = this.findSubItem(order, item);
            if (f) await m.update(SubOrderItemEntity, { id: f.subItem.id }, { customerNote: note } as any);
            (item as any).customerNote = note;
            changes.push(note ? `${label} : note « ${note} »` : `${label} : note retirée`);
            if (item.product?.company?.id) touchedCompanyIds.add(item.product.company.id);
          }
        }
        if (qty === Number(item.quantity)) continue;

        if (qty === 0) {
          removed.add(item.id);
          await this.removeSubItem(m, order, item);
          await m.query('DELETE FROM order_item_attributes WHERE orderItemId = ?', [item.id]);
          await m.delete(OrderItemEntity, { id: item.id });
          changes.push(`${label} retiré`);
          if (item.product?.company?.id) touchedCompanyIds.add(item.product.company.id);
          continue;
        }

        this.assertWholesale(isWholesale, item.product, qty);
        if (checkStock && item.variationId) await this.assertVariationStock(m, item.variationId, qty, label);
        await m.update(OrderItemEntity, { id: item.id }, {
          quantity: qty,
          availabilityStatus: availability,
          availabilityConfirmedAt: null,
          availabilityConfirmedById: null,
        } as any);
        await this.updateSubItemQty(m, order, item, qty);
        changes.push(`${label} : ${item.quantity} → ${qty}`);
        if (item.product?.company?.id) touchedCompanyIds.add(item.product.company.id);
        continue;
      }

      // ----- Nouvel article -----
      if (!line.productId) throw new BadRequestException('Indiquez orderItemId (article existant) ou productId (nouvel article).');
      const qty = Number(line.quantity);
      if (!qty || qty < 1 || line.remove) throw new BadRequestException('La quantité d’un nouvel article doit être au moins 1.');

      const product = await m.findOne(Product, { where: { id: line.productId }, relations: ['company'] });
      if (!product) throw new NotFoundException(`Produit introuvable (${line.productId}).`);
      if (product.listingType === ListingType.CLASSIFIED) {
        throw new BadRequestException(`« ${product.name} » est une annonce : elle ne se commande pas.`);
      }
      const companyId = product.company?.id;
      if (!companyId) throw new BadRequestException(`« ${product.name} » n'est rattaché à aucune boutique.`);
      const existingSub = (order.subOrders ?? []).find((s) => s.company?.id === companyId);
      // Client et gestionnaire : un article d'une autre boutique crée une nouvelle sous-commande pour ce vendeur
      this.assertWholesale(isWholesale, product, qty);

      const selection = await this.productAttributeService.resolveOrderItemSelection(
        m,
        product,
        { productId: product.id, quantity: qty, variationId: line.variationId ?? null, attributes: (line.attributes as any) ?? null },
        lang,
      );

      // Même article (même variation, sans attributs) déjà dans la commande → on augmente sa quantité
      const same = [...items.values()].find(
        (i) => !removed.has(i.id) && i.productId === product.id && (i.variationId ?? null) === (selection.variationId ?? null) && !(line.attributes?.length) &&
          (cleanCustomerNote(line.customerNote) ?? null) === ((i as any).customerNote ?? null),
      );
      if (same) {
        const newQty = Number(same.quantity) + qty;
        await m.update(OrderItemEntity, { id: same.id }, { quantity: newQty, availabilityStatus: availability, availabilityConfirmedAt: null, availabilityConfirmedById: null } as any);
        await this.updateSubItemQty(m, order, same, newQty);
        changes.push(`${this.label(same)} : ${same.quantity} → ${newQty}`);
        same.quantity = newQty;
        touchedCompanyIds.add(companyId);
        continue;
      }

      const price = this.newItemPrice(product, selection, line, order, mode);

      const orderItem = m.create(OrderItemEntity, {
        order: { id: order.id } as any,
        product,
        quantity: qty,
        price,
        variationId: selection.variationId ?? null,
        sku: selection.sku ?? null,
        variationLabel: selection.variationLabel ?? null,
        attributesSnapshot: selection.attributesSnapshot ?? null,
        availabilityStatus: availability,
        customerNote: cleanCustomerNote(line.customerNote),
        selectedAttributes: this.productAttributeService.buildOrderItemAttributes(m, order.id, selection.attributesSnapshot ?? null),
      } as any);
      const saved = await m.save(OrderItemEntity, orderItem);
      items.set((saved as any).id, saved as any);

      let sub = existingSub;
      if (!sub) {
        sub = await m.save(
          SubOrderEntity,
          m.create(SubOrderEntity, {
            order: { id: order.id } as any,
            company: { id: companyId } as any,
            totalAmount: 0,
            status: order.status,
            invoiceNumber: order.invoiceNumber,
          } as any),
        );
        (sub as any).items = [];
        order.subOrders = [...(order.subOrders ?? []), sub];
      }
      const subItem = await m.save(
        SubOrderItemEntity,
        m.create(SubOrderItemEntity, {
          subOrder: { id: sub.id } as any,
          product,
          quantity: qty,
          price,
          variationId: selection.variationId ?? null,
          sku: selection.sku ?? null,
          variationLabel: selection.variationLabel ?? null,
          attributesSnapshot: selection.attributesSnapshot ?? null,
          customerNote: cleanCustomerNote(line.customerNote),
        } as any),
      );
      (sub as any).items = [...((sub as any).items ?? []), subItem];
      changes.push(`${product.name}${selection.variationLabel ? ` (${selection.variationLabel})` : ''} ajouté x${qty}`);
      touchedCompanyIds.add(companyId);
    }

    const remaining = [...items.keys()].filter((id) => !removed.has(id));
    if (!remaining.length) {
      throw new BadRequestException("La commande doit garder au moins un article. Pour tout retirer, annulez la commande.");
    }
  }

  /** Prix unitaire d'un nouvel article */
  private newItemPrice(product: Product, selection: any, line: EditOrderItemDto, order: OrderEntity, mode: EditMode): number {
    const v: any = selection?.variation ?? null;
    const isWholesale = order.shopType === CompanyActivity.WHOLESALER;
    const catalog =
      (v ? Number(isWholesale ? v.wholesalePrice : v.retailPrice) || Number(v.retailPrice) || 0 : 0) ||
      Number((product as any).salePrice) ||
      Number(product.price) ||
      0;
    const reference = catalog + Number(selection?.priceAdjustment || 0);
    const sameCurrency = String(product.currency || 'USD').toUpperCase() === String(order.currency || 'USD').toUpperCase();

    if (line.price === undefined || line.price === null) {
      if (!sameCurrency) {
        throw new BadRequestException(
          `« ${product.name} » est en ${product.currency} et la commande en ${order.currency} : envoyez le prix unitaire converti (price).`,
        );
      }
      if (reference <= 0) throw new BadRequestException(`« ${product.name} » n'a pas de prix : indiquez le prix unitaire (price).`);
      return Math.round(reference * 100) / 100;
    }

    const price = Number(line.price);
    if (!(price > 0)) throw new BadRequestException(`Prix invalide pour « ${product.name} ».`);
    // 🛡️ Côté client : pas de prix anormalement bas (même devise seulement, la conversion reste côté application)
    if (mode === 'CLIENT' && sameCurrency && reference > 0 && price < reference * 0.5) {
      throw new BadRequestException(`Le prix indiqué pour « ${product.name} » ne correspond pas au prix du produit.`);
    }
    return Math.round(price * 100) / 100;
  }

  private assertWholesale(isWholesale: boolean, product: Product | undefined, qty: number) {
    if (!isWholesale || !product) return;
    const min = Number((product as any).min_quantity || 0);
    if (min && qty < min) {
      throw new BadRequestException(`« ${product.name} » : quantité minimale en gros ${min}.`);
    }
  }

  private async assertVariationStock(m: EntityManager, variationId: string, qty: number, label: string) {
    const rows = await m.query('SELECT stock FROM product_variations WHERE id = ? LIMIT 1', [variationId]).catch(() => []);
    const stock = Array.isArray(rows) && rows[0] ? Number(rows[0].stock ?? 0) : null;
    if (stock !== null && stock < qty) throw new BadRequestException(`${label} : stock insuffisant (${stock}).`);
  }

  /** La ligne du vendeur (sub_order_items) qui correspond à un article de la commande */
  private findSubItem(order: OrderEntity, item: OrderItemEntity): { sub: SubOrderEntity; subItem: SubOrderItemEntity } | null {
    const companyId = item.product?.company?.id;
    for (const sub of order.subOrders ?? []) {
      if (companyId && sub.company?.id !== companyId) continue;
      const list = (sub.items ?? []) as SubOrderItemEntity[];
      const exact = list.find(
        (si) => si.productId === item.productId && (si.variationId ?? null) === (item.variationId ?? null) && Number(si.price) === Number(item.price) && Number(si.quantity) === Number(item.quantity),
      );
      const loose = exact ?? list.find((si) => si.productId === item.productId && (si.variationId ?? null) === (item.variationId ?? null));
      if (loose) return { sub, subItem: loose };
    }
    return null;
  }

  private async removeSubItem(m: EntityManager, order: OrderEntity, item: OrderItemEntity) {
    const found = this.findSubItem(order, item);
    if (!found) return;
    await m.delete(SubOrderItemEntity, { id: found.subItem.id });
    (found.sub as any).items = (found.sub.items ?? []).filter((x) => x.id !== found.subItem.id);
  }

  private async updateSubItemQty(m: EntityManager, order: OrderEntity, item: OrderItemEntity, qty: number) {
    const found = this.findSubItem(order, item);
    if (!found) return;
    await m.update(SubOrderItemEntity, { id: found.subItem.id }, { quantity: qty });
    found.subItem.quantity = qty;
  }

  // ============================================================
  // RECALCUL
  // ============================================================

  private async recompute(m: EntityManager, order: OrderEntity, cityChanged: boolean) {
    // Sous-commandes : total de leurs lignes ; une sous-commande vide est supprimée
    const subs = await m.query(
      `SELECT s.id, COALESCE(SUM(si.price * si.quantity), 0) AS total, COUNT(si.id) AS n
         FROM sub_orders s LEFT JOIN sub_order_items si ON si.subOrderId = s.id
        WHERE s.orderId = ? GROUP BY s.id`,
      [order.id],
    );
    for (const s of subs ?? []) {
      if (Number(s.n) === 0) await m.delete(SubOrderEntity, { id: s.id });
      else await m.update(SubOrderEntity, { id: s.id }, { totalAmount: Number(s.total) });
    }

    const rows = await m.query('SELECT COALESCE(SUM(price * quantity), 0) AS total FROM order_items WHERE orderId = ?', [order.id]);
    const itemsTotal = Math.round(Number(rows?.[0]?.total || 0) * 100) / 100;

    const patch: any = { totalAmount: itemsTotal };
    if (cityChanged) {
      // Autre ville : les frais de livraison ne sont plus valables, l'équipe les refixe
      patch.shippingCost = 0;
      patch.readyToPay = false;
    }
    const shipping = cityChanged ? 0 : Number(order.shippingCost || 0);
    patch.grandTotal = Math.round((itemsTotal + shipping + Number((order as any).expeditionCost || 0) + Number(order.transactionFee || 0)) * 100) / 100;
    await m.update(OrderEntity, { id: order.id }, patch);
    return { totalAmount: patch.totalAmount, grandTotal: patch.grandTotal, shippingCost: shipping };
  }

  private snapshot(order: OrderEntity) {
    const items: ItemSnap[] = (order.orderItems ?? []).map((i) => ({
      orderItemId: i.id,
      productId: i.productId,
      name: i.product?.name ?? null,
      variationLabel: i.variationLabel ?? null,
      quantity: Number(i.quantity),
      price: Number(i.price),
      customerNote: (i as any).customerNote ?? null,
    }));
    return {
      items,
      totalAmount: Number(order.totalAmount || 0),
      grandTotal: Number(order.grandTotal || 0),
      shippingCost: Number(order.shippingCost || 0),
      addressUserId: order.addressUserId ?? null,
      cityId: order.cityId ?? null,
      customerNote: (order as any).customerNote ?? null,
    };
  }

  private label(item: OrderItemEntity) {
    return `${item.product?.name ?? 'Article'}${item.variationLabel ? ` (${item.variationLabel})` : ''}`;
  }

  // ============================================================
  // DROITS DU GESTIONNAIRE
  // ============================================================

  private async assertManager(order: OrderEntity, user: UserEntity) {
    if (user.role === UserRole.SUPER_ADMIN) return;
    const resource = this.permissionHelper.getOrderResourceByCompanyType(order.type as any) || 'ORDERS_SHOP';
    const ok =
      (await this.permissionHelper.hasPermissionOnResource(user, resource, 'canUpdate').catch(() => false)) ||
      (await this.permissionHelper.hasManageOnResource(user, resource).catch(() => false));
    if (!ok) {
      throw new ForbiddenException(`Vous n'avez pas le droit de modifier les commandes (${resource} : modifier ou gérer).`);
    }
  }

  // ============================================================
  // NOTIFICATIONS
  // ============================================================

  private async notify(order: OrderEntity, mode: EditMode, actor: UserEntity, changes: string[], companyIds: string[], cityChanged: boolean) {
    const ref = order.invoiceNumber || order.id.slice(0, 8);
    const summary = changes.slice(0, 5).join(' ; ') + (changes.length > 5 ? ' ; …' : '');
    const data = { entity: 'ORDER', entityId: order.id, action: 'ORDER_EDITED' };
    const sent = new Set<string>([actor.id]);

    // Client : prévenu quand c'est l'équipe qui a modifié
    if (mode === 'MANAGER' && order.userId && !sent.has(order.userId)) {
      sent.add(order.userId);
      await this.pushNotificationHelper.sendAll({
        userId: order.userId,
        pushTitle: `Commande ${ref} modifiée`,
        pushBody: `Votre commande a été modifiée à votre demande : ${summary}`,
        pushData: data,
      } as any).catch(() => undefined);
    }

    // Vendeurs concernés (propriétaires et membres des boutiques)
    if (companyIds.length) {
      const vendors: { userId: string }[] = await this.dataSource.query(
        `SELECT DISTINCT userId FROM user_has_company WHERE companyId IN (${companyIds.map(() => '?').join(',')})`,
        companyIds,
      ).catch(() => []);
      for (const v of vendors ?? []) {
        if (!v.userId || sent.has(v.userId)) continue;
        sent.add(v.userId);
        await this.pushNotificationHelper.sendAll({
          userId: v.userId,
          pushTitle: `Commande ${ref} modifiée`,
          pushBody: `La commande a changé avant validation : ${summary}. Préparez la nouvelle version.`,
          pushData: data,
        } as any).catch(() => undefined);
      }
    }

    // Équipe des commandes de la ville
    try {
      const resource = this.permissionHelper.getOrderResourceByCompanyType(order.type as any) || 'ORDERS_SHOP';
      const { cityIds } = await this.orderService.orderCities(order.subOrders ?? []);
      const staff = await this.orderService.orderStaffRecipients(resource, cityIds, order.userId);
      for (const s of staff) {
        if (sent.has(s.id)) continue;
        sent.add(s.id);
        await this.pushNotificationHelper.sendAll({
          userId: s.id,
          pushTitle: `Commande ${ref} modifiée ${mode === 'CLIENT' ? 'par le client' : 'par un gestionnaire'}`,
          pushBody: `${summary}${cityChanged ? '. Nouvelle ville de livraison : refixez les frais de livraison.' : ''}`,
          pushData: data,
        } as any).catch(() => undefined);
      }
    } catch (e: any) {
      this.logger.warn(`Équipe non prévenue (${order.id}) : ${e?.message ?? e}`);
    }
  }
}
