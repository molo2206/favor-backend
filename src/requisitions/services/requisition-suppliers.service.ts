import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { RequisitionSupplier } from '../entities/requisition-supplier.entity';
import { RequisitionSupplierReview } from '../entities/requisition-supplier-review.entity';
import { ClientRequisitionItem } from '../entities/requisition-item.entity';
import {
  CreateRequisitionSupplierDto, RateSupplierDto, RequisitionSuppliersQueryDto, SuggestSuppliersQueryDto, UpdateRequisitionSupplierDto,
} from '../dto/requisitions.dto';
import { RequisitionsCommonService, r2, reqPage } from './requisitions-common.service';

/** Mots utiles d'un texte (sans accents, ≥ 3 lettres) pour les suggestions */
const words = (s?: string | null) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

/**
 * 🏭 FOURNISSEURS TROUVÉS pour les réquisitions : carnet d'adresses, utilisation dans les offres,
 * statistiques (offres, ventes, montant acheté), évaluations et suggestions pour un produit demandé.
 * Chaque carnet a un propriétaire : `owner` = null → Favor Help (Help) ; sinon l'entreprise (service commercial).
 * Un carnet n'est jamais visible par un autre propriétaire.
 */
@Injectable()
export class RequisitionSuppliersService {
  constructor(private readonly common: RequisitionsCommonService) {}

  private get m() {
    return this.common.m;
  }

  private clean(dto: Partial<CreateRequisitionSupplierDto>) {
    const t = (v?: string) => (v === undefined ? undefined : v?.trim() || null);
    return {
      name: dto.name?.trim(),
      contactName: t(dto.contactName),
      phone: t(dto.phone),
      whatsapp: t(dto.whatsapp),
      email: dto.email === undefined ? undefined : dto.email?.trim().toLowerCase() || null,
      website: t(dto.website),
      city: t(dto.city),
      country: t(dto.country),
      address: t(dto.address),
      categories: t(dto.categories),
      usualDeliveryDays: dto.usualDeliveryDays,
      terms: t(dto.terms),
      notes: t(dto.notes),
      companyId: dto.companyId === undefined ? undefined : dto.companyId || null,
      isActive: dto.isActive,
    };
  }

  private async checkCompany(companyId?: string | null) {
    if (!companyId) return;
    const c = await this.common.dataSource.query('SELECT id FROM company WHERE id = ? LIMIT 1', [companyId]);
    if (!c[0]) throw new NotFoundException('Entreprise introuvable.');
  }

  /** Utilisation dans les offres : nombre de lignes, lignes acceptées, montant acheté (offres acceptées) */
  private async usage(ids: string[]): Promise<Map<string, any>> {
    if (!ids.length) return new Map();
    const rows: any[] = await this.common.dataSource.query(
      `SELECT jt.supplierId,
              COUNT(*) AS offerLines,
              SUM(o.status = 'ACCEPTED') AS acceptedLines,
              COALESCE(SUM(CASE WHEN o.status = 'ACCEPTED' THEN jt.total ELSE 0 END), 0) AS acceptedAmount,
              COUNT(DISTINCT o.requisitionId) AS requisitions,
              MAX(o.createdAt) AS lastUsedAt
         FROM client_requisition_offers o,
              JSON_TABLE(o.lines, '$[*]' COLUMNS (supplierId VARCHAR(36) PATH '$.supplierId', total DECIMAL(14,2) PATH '$.total')) jt
        WHERE jt.supplierId IN (?)
        GROUP BY jt.supplierId`,
      [ids],
    );
    return new Map(
      rows.map((r) => [
        String(r.supplierId),
        {
          offerLines: Number(r.offerLines || 0),
          acceptedLines: Number(r.acceptedLines || 0),
          acceptedAmount: r2(r.acceptedAmount),
          requisitions: Number(r.requisitions || 0),
          successPercent: Number(r.offerLines) ? Math.round((Number(r.acceptedLines) / Number(r.offerLines)) * 1000) / 10 : 0,
          lastUsedAt: r.lastUsedAt ?? null,
        },
      ]),
    );
  }

  private emptyUsage() {
    return { offerLines: 0, acceptedLines: 0, acceptedAmount: 0, requisitions: 0, successPercent: 0, lastUsedAt: null };
  }

  private ownerWhere(owner: string | null) {
    return owner ? { ownerCompanyId: owner } : { ownerCompanyId: IsNull() };
  }

  async list(q: RequisitionSuppliersQueryDto, owner: string | null) {
    const { page, limit, skip } = reqPage(q.page, q.limit);
    const qb = this.m.createQueryBuilder(RequisitionSupplier, 's');
    if (owner) qb.andWhere('s.ownerCompanyId = :owner', { owner });
    else qb.andWhere('s.ownerCompanyId IS NULL');
    if (q.isActive !== undefined) qb.andWhere('s.isActive = :a', { a: q.isActive ? 1 : 0 });
    if (q.city?.trim()) qb.andWhere('s.city LIKE :city', { city: `%${q.city.trim()}%` });
    if (q.country?.trim()) qb.andWhere('s.country LIKE :country', { country: `%${q.country.trim()}%` });
    if (q.category?.trim()) qb.andWhere('s.categories LIKE :cat', { cat: `%${q.category.trim()}%` });
    if (q.minRating) qb.andWhere('s.rating >= :mr', { mr: q.minRating });
    if (q.search?.trim()) {
      qb.andWhere('(s.name LIKE :s OR s.contactName LIKE :s OR s.phone LIKE :s OR s.whatsapp LIKE :s OR s.categories LIKE :s)', { s: `%${q.search.trim()}%` });
    }
    if (q.sort === 'name') qb.orderBy('s.name', 'ASC');
    else if (q.sort === 'recent') qb.orderBy('s.createdAt', 'DESC');
    else qb.orderBy('s.rating', 'DESC').addOrderBy('s.ratingCount', 'DESC').addOrderBy('s.name', 'ASC');
    let rows: RequisitionSupplier[];
    let total: number;
    if (q.sort === 'used') {
      // Les plus utilisés : tri en mémoire sur l'utilisation (carnet de taille raisonnable)
      const all = await qb.getMany();
      const u = await this.usage(all.map((s) => s.id));
      all.sort((a, b) => (u.get(b.id)?.acceptedLines || 0) - (u.get(a.id)?.acceptedLines || 0));
      total = all.length;
      rows = all.slice(skip, skip + limit);
    } else {
      [rows, total] = await qb.skip(skip).take(limit).getManyAndCount();
    }
    const u = await this.usage(rows.map((s) => s.id));
    const data = rows.map((s) => ({ ...s, usage: u.get(s.id) || this.emptyUsage() }));
    return { message: 'Fournisseurs trouvés.', data, meta: { page, limit, total, hasMore: skip + data.length < total } };
  }

  async create(dto: CreateRequisitionSupplierDto, staff: UserEntity, owner: string | null) {
    await this.checkCompany(dto.companyId);
    const c = this.clean(dto);
    const dup = c.phone ? await this.m.findOne(RequisitionSupplier, { where: { phone: c.phone, ...this.ownerWhere(owner) } as any }) : null;
    if (dup) throw new BadRequestException(`Un fournisseur avec ce téléphone existe déjà : ${dup.name}.`);
    const saved = await this.m.save(
      RequisitionSupplier,
      this.m.create(RequisitionSupplier, { ...c, name: c.name!, ownerCompanyId: owner, isActive: c.isActive ?? true, ratingCount: 0, rating: null, createdById: staff.id } as any),
    );
    return { message: 'Fournisseur enregistré.', data: saved };
  }

  /** Fournisseur du carnet de `owner` (un autre carnet → introuvable) */
  async find(id: string, owner: string | null) {
    const s = await this.m.findOne(RequisitionSupplier, { where: { id, ...this.ownerWhere(owner) } as any });
    if (!s) throw new NotFoundException('Fournisseur introuvable dans votre carnet.');
    return s;
  }

  async detail(id: string, owner: string | null) {
    const s = await this.find(id, owner);
    const [usage, reviews, lines] = await Promise.all([
      this.usage([id]),
      this.m.find(RequisitionSupplierReview, { where: { supplierId: id }, order: { createdAt: 'DESC' }, take: 50 }),
      this.common.dataSource.query(
        `SELECT o.id AS offerId, o.reference AS offerReference, o.status AS offerStatus, o.createdAt,
                r.id AS requisitionId, r.reference AS requisitionReference, r.status AS requisitionStatus,
                jt.name, jt.quantity, jt.unitPrice, jt.total
           FROM client_requisition_offers o
           JOIN client_requisitions r ON r.id = o.requisitionId,
                JSON_TABLE(o.lines, '$[*]' COLUMNS (supplierId VARCHAR(36) PATH '$.supplierId', name VARCHAR(200) PATH '$.name',
                           quantity INT PATH '$.quantity', unitPrice DECIMAL(14,2) PATH '$.unitPrice', total DECIMAL(14,2) PATH '$.total')) jt
          WHERE jt.supplierId = ?
          ORDER BY o.createdAt DESC LIMIT 100`,
        [id],
      ),
    ]);
    const names = await this.common.userNames(reviews.map((r) => r.userId));
    return {
      message: 'Fournisseur.',
      data: {
        ...s,
        usage: usage.get(id) || this.emptyUsage(),
        reviews: reviews.map((r) => ({ ...r, userName: r.userId ? names.get(r.userId)?.fullName ?? null : null })),
        /** Produits proposés par ce fournisseur dans les offres (historique des prix) */
        history: (lines as any[]).map((l) => ({ ...l, quantity: Number(l.quantity), unitPrice: r2(l.unitPrice), total: r2(l.total) })),
      },
    };
  }

  async update(id: string, dto: UpdateRequisitionSupplierDto, owner: string | null) {
    const s = await this.find(id, owner);
    if (dto.companyId) await this.checkCompany(dto.companyId);
    const c = this.clean(dto as any);
    for (const [k, v] of Object.entries(c)) if (v !== undefined && !(k === 'name' && !v)) (s as any)[k] = v;
    return { message: 'Fournisseur modifié.', data: await this.m.save(RequisitionSupplier, s) };
  }

  /** Un fournisseur déjà utilisé dans des offres est désactivé (jamais supprimé : l'historique est gardé) */
  async remove(id: string, owner: string | null) {
    const s = await this.find(id, owner);
    const links = await this.common.dataSource.query('SELECT COUNT(*) AS n FROM client_requisition_item_suppliers WHERE supplierId = ?', [id]);
    const used = ((await this.usage([id])).get(id)?.offerLines || 0) + Number(links[0]?.n || 0);
    if (used) {
      await this.m.update(RequisitionSupplier, { id }, { isActive: false });
      return { message: `Fournisseur désactivé (déjà utilisé ${used} fois dans les réquisitions).`, data: { id, deactivated: true } };
    }
    await this.m.delete(RequisitionSupplierReview, { supplierId: id });
    await this.m.delete(RequisitionSupplier, { id: s.id });
    return { message: 'Fournisseur supprimé.', data: { id, deleted: true } };
  }

  /** ⭐ Évaluer un fournisseur (1 à 5) : la note moyenne est recalculée */
  async rate(id: string, dto: RateSupplierDto, staff: UserEntity, owner: string | null) {
    const s = await this.find(id, owner);
    if (dto.requisitionId) await this.common.load(dto.requisitionId);
    await this.m.save(
      RequisitionSupplierReview,
      this.m.create(RequisitionSupplierReview, { supplierId: s.id, requisitionId: dto.requisitionId ?? null, rating: dto.rating, comment: dto.comment?.trim() || null, userId: staff.id }),
    );
    const agg = await this.common.dataSource.query('SELECT AVG(rating) AS avg, COUNT(*) AS n FROM requisition_supplier_reviews WHERE supplierId = ?', [s.id]);
    const rating = Math.round(Number(agg[0]?.avg || 0) * 100) / 100;
    const count = Number(agg[0]?.n || 0);
    await this.m.update(RequisitionSupplier, { id: s.id }, { rating, ratingCount: count });
    return { message: 'Évaluation enregistrée.', data: { supplierId: s.id, rating, ratingCount: count } };
  }

  /**
   * 💡 Suggestions de fournisseurs pour un produit demandé :
   * même ville / pays que le lieu de recherche, et ce qu'il vend proche du nom du produit ; les mieux notés d'abord.
   */
  async suggest(q: SuggestSuppliersQueryDto, owner: string | null) {
    let location = q.location;
    let product = q.product;
    if (q.itemId) {
      const item = await this.m.findOne(ClientRequisitionItem, { where: { id: q.itemId } });
      if (!item) throw new NotFoundException('Produit de réquisition introuvable.');
      location = location ?? item.searchLocation ?? undefined;
      product = product ?? item.name;
    }
    const placeWords = words(location);
    const productWords = words(product);
    const all = await this.m.find(RequisitionSupplier, { where: { isActive: true, ...this.ownerWhere(owner) } as any });
    const scored = all
      .map((s) => {
        const place = words(`${s.city ?? ''} ${s.country ?? ''} ${s.address ?? ''}`);
        const sells = words(`${s.categories ?? ''} ${s.name} ${s.notes ?? ''}`);
        const placeHits = placeWords.filter((w) => place.includes(w)).length;
        const productHits = productWords.filter((w) => sells.some((x) => x.startsWith(w) || w.startsWith(x))).length;
        const score = placeHits * 3 + productHits * 2 + (Number(s.rating) || 0) * 0.5;
        return { s, placeHits, productHits, score };
      })
      .filter((x) => x.placeHits || x.productHits)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    const u = await this.usage(scored.map((x) => x.s.id));
    return {
      message: 'Fournisseurs suggérés.',
      data: scored.map((x) => ({ ...x.s, matches: { place: x.placeHits > 0, product: x.productHits > 0 }, usage: u.get(x.s.id) || this.emptyUsage() })),
    };
  }

  /** Pour les offres : fournisseurs (actifs) par id */
  async byIds(ids: string[]): Promise<Map<string, RequisitionSupplier>> {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map();
    const rows = await this.m.createQueryBuilder(RequisitionSupplier, 's').where('s.id IN (:...ids)', { ids: list }).getMany();
    return new Map(rows.map((s) => [s.id, s]));
  }
}
