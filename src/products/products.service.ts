/* eslint-disable prefer-const */
import { cleanSearchInput, rankBySearch, searchTokens, smartFind } from 'src/common/search/smart-search';
import { ListingType } from './enum/listing-type.enum';
import { ClassifiedStatus } from 'src/classifieds/enums/classified.enums';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AdsServingService } from 'src/ads/services/ads-serving.service';
import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, EntityManager, Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { CategoryEntity } from 'src/category/entities/category.entity';
import { ImageProductEntity } from './entities/imageProduct.entity';
import { ProductMediaType, ProductVideoStatus } from 'src/product-video/enum/product-video.enum';
import { ProductDeletionHistoryEntity } from './entities/product-deletion-history.entity';
import { UserEntity } from 'src/users/entities/user.entity';
import { ProductStatus } from 'src/products/enum/product.status.enum';
import { MeasureEntity } from 'src/measure/entities/measure.entity';
import { UpdateProductStatusDto } from './dto/update-product-status.dto';
import { CompanyActivity } from 'src/company/enum/activity.company.enum';
import { FuelType } from './enum/fuelType_enum';
import { Transmission } from './enum/transmission.enum';
import { Type_rental_both_sale_car } from './enum/type_rental_both_sale_car';
import { RentalCategory } from './enum/rental-category.enum';
import { CompanyStatus } from 'src/company/enum/company-status.enum';
import { UserWithCompanyStatus } from 'src/users/interfaces/user-with-company-status.interface';
import { OrderItemEntity } from 'src/order-item/entities/order-item.entity';
import { In, DataSource } from 'typeorm';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { ProductSpecificationValueService } from 'src/specification/product-specification.service';
import { Wishlist } from './entities/wishlists.entity';
import { CreateWishlistDto } from './dto/create-wishlist.dto';
import { Service } from 'src/service/entities/service.entity';
import { Specification } from 'src/specification/entities/Specification.entity';
import { ProductAttribute } from 'src/AttributGlobal/entities/product_attributes.entity';
import { Attribute } from 'src/AttributGlobal/entities/attributes.entity';
import { ProductSpecificationValue } from 'src/specification/entities/ProductSpecificationValue.entity';
import { ProductVariation } from 'src/AttributGlobal/entities/product_variations.entity';
import { VariationAttributeValue } from 'src/AttributGlobal/entities/variation_attribute_values.entity';
import { ProductAttributeService } from 'src/AttributGlobal/product-attribute.service';
import { CreateProductAdminDto } from './dto/create-product.admin.dto';
import { Brand } from './entities/brand.entity';
import { CreateBrandDto } from './dto/create-brand.dto';
import { UpdateBrandDto } from './dto/update-brand.dto';
import { slugify } from 'src/users/utility/slug/slugify';
import { UserPlatformRoleEntity } from 'src/users/entities/user_plateform_roles.entity';
import { NotificationsService } from 'src/notification/notifications.service';
import { FcmService } from 'src/notification/fcm.service';
import { FollowNotifyQueueEntity } from 'src/company-follow/entities/follow-notify-queue.entity';
import { UserRole } from 'src/users/enum/user-role-enum';
import { convertSpecValue } from 'src/users/utility/helpers/spec-value.util';
import { RoomAvailability } from 'src/HotelRoomAvailability/entity/RoomAvailability.entity';
import { PaginatedResponseDto } from './dto/paginated-response.dto';
import { FilesService } from 'src/files/files.service';
import { ProductVideoService } from 'src/product-video/product-video.service';
import { PermissionHelper } from 'src/users/utility/helpers/permission.helper';
import { I18nService } from 'src/libs/common/src';
import { PaymentStatus } from 'src/transaction/enum/payment.status.enum';
import sharp from 'sharp';
import { computeImageSignature, computeSimilarityScore, ImageSignature } from 'src/users/utility/helpers/image-signature.util';
import { promises as fs } from 'fs';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';

// ✅ Recherche globale (products/search/all) : limites par page
const SEARCH_PRODUCT_LIMIT = 60;        // produits par page (modifiable avec ?limit=, 100 max)
const SEARCH_COMPANY_LIMIT = 30;        // entreprises par page
const SEARCH_SERVICE_LIMIT = 30;        // services par page
const SEARCH_PRODUCTS_PER_COMPANY = 10; // produits récents affichés sous chaque entreprise
const SEARCH_CANDIDATES = 500;          // résultats examinés au maximum pour le classement
const SEARCH_CACHE_TTL_MS = 60_000;     // une même recherche est gardée 60 s
const SEARCH_CACHE_MAX = 200;           // recherches gardées en mémoire au maximum

@Injectable()
export class ProductService {
  constructor(
    // ✅ Favor Ads : produits / boutiques sponsorisés dans la recherche (facultatif)
    @Optional() private readonly adsServing: AdsServingService,
    @InjectRepository(Product)
    private productRepo: Repository<Product>,
    @InjectRepository(CompanyEntity)
    private companyRepo: Repository<CompanyEntity>,
    @InjectRepository(CategoryEntity)
    private categoryRepo: Repository<CategoryEntity>,
    @InjectRepository(ImageProductEntity)
    private imageRepository: Repository<ImageProductEntity>,
    @InjectRepository(Service)
    private readonly serviceRepo: Repository<Service>,
    private readonly productSpecificationValueService: ProductSpecificationValueService,
    @InjectRepository(MeasureEntity)
    private readonly measureRepo: Repository<MeasureEntity>,
    @InjectRepository(OrderItemEntity)
    private readonly orderItemRepo: Repository<OrderItemEntity>,
    @InjectRepository(Wishlist)
    private readonly wishlistRepo: Repository<Wishlist>,
    @InjectRepository(Attribute)
    private readonly attributeRepo: Repository<Attribute>,
    @InjectRepository(ProductAttribute)
    private readonly productAttributeRepo: Repository<ProductAttribute>,
    private readonly dataSource: DataSource,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserPlatformRoleEntity)
    private readonly userPlatformRoleRepo: Repository<UserPlatformRoleEntity>,
    private readonly notificationsService: NotificationsService,
    private readonly fcmService: FcmService,
    @InjectRepository(Specification)
    private specRepo: Repository<Specification>,
    @InjectRepository(Brand)
    private readonly brandRepository: Repository<Brand>,
    private readonly filesService: FilesService,
    private readonly permissionHelper: PermissionHelper,
    private readonly i18n: I18nService,

    private readonly configService: ConfigService,
    private readonly productAttributeService: ProductAttributeService, // ✅ attributs / variations
    private readonly productVideoService: ProductVideoService, // ✅ vidéos produit (Cloudflare)
    @InjectRepository(FollowNotifyQueueEntity)
    private readonly followQueueRepo: Repository<FollowNotifyQueueEntity>, // ✅ file notif « entreprise suivie »
  ) { }

  private readonly logger = new Logger(ProductService.name);

  /**
   * ✅ Suppression d'un produit (admin OU propriétaire) + nettoyage des médias :
   *    - images : supprimées du serveur (FilesService.deleteFileByUrl)
   *    - vidéos : supprimées de Cloudflare Stream (providerUid)
   *  Refuse la suppression si le produit figure dans des commandes (historique conservé).
   */
  async remove(
    id: string,
    currentUser: UserEntity,
    lang: string,
    opts?: { asAdmin?: boolean },
  ) {
    const product = await this.productRepo.findOne({
      where: { id },
      relations: ['images', 'company'],
    });
    if (!product) {
      throw new NotFoundException(
        await this.i18n.translate('product_not_found', lang),
      );
    }

    // Droits :
    //  - Route admin (asAdmin=true) : CompanyPermissionsGuard a déjà validé → on saute le contrôle.
    //  - Sinon : SUPER_ADMIN, ou « gérer » sur la ressource du TYPE du produit
    //    (getResourceByCompanyType), sont traités comme admin ; à défaut, le produit
    //    doit appartenir à l'entreprise active de l'utilisateur.
    const isSuperAdmin = currentUser.role === UserRole.SUPER_ADMIN;
    const canManageType = product.company?.typeCompany
      ? await this.permissionHelper.hasProductManagePermissionForCompanyType(
          currentUser,
          product.company.typeCompany,
        )
      : false;
    const treatedAsAdmin = !!opts?.asAdmin || isSuperAdmin || canManageType;

    if (!treatedAsAdmin) {
      if (!currentUser.activeCompanyId) {
        throw new BadRequestException(
          await this.i18n.translate('no_active_company', lang),
        );
      }
      if (product.company?.id !== currentUser.activeCompanyId) {
        throw new ForbiddenException(
          await this.i18n.translate('delete_product_forbidden', lang),
        );
      }
    }

    // Préserver l'historique : interdit si le produit est déjà commandé
    const usedInOrders = await this.orderItemRepo.count({
      where: { product: { id } },
    });
    if (usedInOrders > 0) {
      throw new BadRequestException(
        await this.i18n.translate('product_has_orders', lang),
      );
    }

    // On mémorise les médias AVANT la suppression en base.
    const mediaToDelete = [...(product.images ?? [])];

    // 📝 Snapshot BRUT (lignes DB) pour une restauration fidèle (catégorie, marque,
    //    champs JSON, métadonnées vidéo… tout est conservé tel quel).
    const productTable = this.dataSource.getMetadata(Product).tableName;
    const imageTable = this.dataSource.getMetadata(ImageProductEntity).tableName;
    const rawProductRows = await this.dataSource.query(
      `SELECT * FROM \`${productTable}\` WHERE id = ? LIMIT 1`,
      [id],
    );
    const rawImageRows = await this.dataSource.query(
      `SELECT * FROM \`${imageTable}\` WHERE productId = ?`,
      [id],
    );
    const snapshot = JSON.stringify({
      version: 2,
      product: rawProductRows?.[0] ?? null,
      images: rawImageRows ?? [],
    });

    const deletedByName =
      (currentUser as any).fullName ||
      (currentUser as any).name ||
      currentUser.email ||
      null;

    // 1) Suppression du produit et de ses dépendances dans une transaction.
    //    (Les entrées wishlist sont supprimées automatiquement : FK onDelete CASCADE.)
    //    Si une contrainte FK bloque (ex. réservation hôtel), la transaction échoue
    //    et AUCUN média n'est touché.
    await this.dataSource.transaction(async (manager) => {
      // ✅ Historique AVANT suppression (survit à la suppression du produit)
      await manager.insert(ProductDeletionHistoryEntity, {
        productId: product.id,
        companyId: product.company?.id ?? null,
        productName: product.name ?? null,
        deletedById: currentUser.id ?? null,
        deletedByName,
        deletedByRole: treatedAsAdmin ? 'admin' : 'owner',
        snapshot,
      });

      await manager.delete(ProductVariation, { product: { id } });
      await manager.delete(ProductAttribute, { product: { id } });
      await manager.delete(ProductSpecificationValue, { product: { id } });
      await manager.delete(ImageProductEntity, { product: { id } });
      await manager.delete(Product, { id });
    });

    // 2) Le produit est supprimé → on nettoie les médias (serveur + Cloudflare).
    //    Best effort : une erreur de nettoyage ne doit pas annuler la suppression.
    for (const media of mediaToDelete) {
      try {
        await this.deleteMediaEverywhere(media);
      } catch (e: any) {
        this.logger.warn(
          `remove(${id}) média non supprimé (${media.url ?? media.providerUid}): ${e?.message}`,
        );
      }
    }

    return {
      message: await this.i18n.translate('product_deleted', lang),
    };
  }

  /**
   * Extrait l'UID Cloudflare Stream (32 hex) d'une URL
   * (ex. https://customer-xxx.cloudflarestream.com/<UID>/thumbnails/thumbnail.jpg).
   */
  private cloudflareUidFromUrl(url?: string | null): string | null {
    if (!url) return null;
    const m = String(url).match(/cloudflarestream\.com\/([0-9a-f]{32})/i);
    return m ? m[1] : null;
  }

  /**
   * Supprime un média : vidéo Cloudflare (via providerUid OU UID extrait de l'URL)
   * chez le fournisseur, sinon fichier local via deleteFileByUrl. Best effort.
   */
  private async deleteMediaEverywhere(media: {
    url?: string | null;
    mediaType?: any;
    provider?: string | null;
    providerUid?: string | null;
  }): Promise<void> {
    const cfUid =
      media.providerUid || this.cloudflareUidFromUrl(media.url);
    const looksRemoteVideo =
      media.mediaType === ProductMediaType.VIDEO ||
      String(media.provider || '').toLowerCase() === 'cloudflare' ||
      !!cfUid ||
      /cloudflarestream\.com/i.test(String(media.url || ''));

    if (looksRemoteVideo) {
      // Distant : supprimer chez Cloudflare si on a un UID. Jamais de suppression locale.
      if (cfUid) {
        await this.productVideoService.deleteVideoFromProvider(cfUid);
      }
      return;
    }
    // Fichier local (non bloquant)
    if (media.url) {
      await this.filesService.deleteFileByUrl(media.url);
    }
  }

  /**
   * ✅ Notifie TOUS les utilisateurs qu'un produit (avec vidéo Cloudflare) vient d'être validé.
   *    Le clic ouvre le produit (deepLink + entity PRODUCT).
   */
  private async notifyAllNewProductVideo(product: Product, lang: string): Promise<void> {
    const scheme = process.env.PUSH_DEEPLINK_SCHEME || 'favorhelp';
    const title =
      product.name || (await this.i18n.translate('product_video_push_title', lang));
    const body = await this.i18n.translate('product_video_push_body', lang, {
      name: product.name ?? '',
    });

    const data = {
      action: 'VIEW_PRODUCT',
      entity: 'PRODUCT',
      entityId: String(product.id),
      productId: String(product.id),
      deepLink: `${scheme}://products/${product.id}`,
    };

    // Image d'aperçu (1re image du produit, si présente)
    const previewImage = (product.images ?? []).find(
      (i) => i.mediaType === ProductMediaType.IMAGE && i.url,
    )?.url;

    // Canaux : PRODUCT_VIDEO_PUSH_CHANNELS (csv) sinon tous les appareils (hors back-office group)
    const chEnv = (process.env.PRODUCT_VIDEO_PUSH_CHANNELS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const reached = await this.fcmService.sendPushToAllDevices(title, body, data, {
      imageUrl: previewImage,
      ...(chEnv.length ? { channels: chEnv } : {}),
    });
    this.logger.log(
      `📣 Broadcast vidéo produit ${product.id} validé → ${reached} envois`,
    );
  }

  /** ✅ Liste paginée de l'historique des suppressions de produits. */
  async getDeletionHistory(query: {
    companyId?: string;
    productId?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const repo = this.dataSource.getRepository(ProductDeletionHistoryEntity);
    const where: any = {};
    if (query.companyId) where.companyId = query.companyId;
    if (query.productId) where.productId = query.productId;
    const [data, total] = await repo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total, page, limit };
  }

  /**
   * ✅ Restaure un produit supprimé à partir de son entrée d'historique.
   *    Recrée le produit (mêmes id et données) et ses lignes d'images/vidéos.
   *    ⚠️ Les FICHIERS médias (serveur + Cloudflare) ont été supprimés à la suppression :
   *    les URLs/UID sont restaurés mais pointeront vers des fichiers absents → à ré-uploader.
   */
  async restoreProduct(historyId: string, currentUser: UserEntity, lang: string) {
    const histRepo = this.dataSource.getRepository(ProductDeletionHistoryEntity);
    const entry = await histRepo.findOne({ where: { id: historyId } });
    if (!entry) {
      throw new NotFoundException(
        await this.i18n.translate('deletion_history_not_found', lang),
      );
    }
    if (entry.restoredAt) {
      throw new BadRequestException(
        await this.i18n.translate('product_already_restored', lang),
      );
    }

    const parsed = entry.snapshot ? JSON.parse(entry.snapshot) : null;
    const productRow = parsed?.product ?? null;
    const imageRows: any[] = Array.isArray(parsed?.images) ? parsed.images : [];
    if (!productRow || !productRow.id) {
      throw new BadRequestException(
        await this.i18n.translate('restore_snapshot_missing', lang),
      );
    }

    // Déjà réexistant ?
    const existing = await this.productRepo.findOne({
      where: { id: productRow.id },
    });
    if (existing) {
      throw new BadRequestException(
        await this.i18n.translate('product_already_exists', lang),
      );
    }

    const productTable = this.dataSource.getMetadata(Product).tableName;
    const imageTable = this.dataSource.getMetadata(ImageProductEntity).tableName;

    // Normalise une valeur pour l'INSERT :
    //  - Date / chaîne ISO (…T…Z) → format MySQL « YYYY-MM-DD HH:MM:SS »
    //  - objet/tableau (colonnes JSON) → chaîne JSON
    const toMysqlDateTime = (d: Date): string => {
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
    };
    const isoDateTime =
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
    const prep = (r: any) => {
      const o: any = { ...r };
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (v === null || v === undefined) continue;
        if (v instanceof Date) {
          o[k] = toMysqlDateTime(v);
        } else if (typeof v === 'string' && isoDateTime.test(v)) {
          o[k] = toMysqlDateTime(new Date(v));
        } else if (typeof v === 'object') {
          o[k] = JSON.stringify(v);
        }
      }
      return o;
    };

    // INSERT explicite (colonnes + placeholders) : fiable, contrairement à "SET ?".
    const insertRow = async (manager: any, table: string, row: any) => {
      const prepped = prep(row);
      const cols = Object.keys(prepped);
      if (!cols.length) return;
      const colList = cols.map((c) => `\`${c}\``).join(', ');
      const placeholders = cols.map(() => '?').join(', ');
      const values = cols.map((c) => prepped[c]);
      await manager.query(
        `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders})`,
        values,
      );
    };

    await this.dataSource.transaction(async (manager) => {
      await insertRow(manager, productTable, productRow);
      for (const img of imageRows) {
        await insertRow(manager, imageTable, img);
      }
      await manager.update(ProductDeletionHistoryEntity, entry.id, {
        restoredAt: new Date(),
        restoredById: currentUser.id ?? null,
      });
    });

    return {
      message: await this.i18n.translate('product_restored', lang),
      data: { id: productRow.id },
    };
  }

  /**
 * Génère une signature unique pour un produit.
 * Adaptez selon votre logique métier.
 */
  private generateSignature(product: Product): string {
    // Exemple : hash du nom + prix + companyId
    const payload = [
      product.name || '',
      product.gros || 0,
      product.price || 0,
      (product as any).companyId || '',
      (product as any).categoryId || '',
    ].join('|');

    return require('crypto').createHash('sha256').update(payload).digest('hex');
  }

  private generateSlug(name: string, existingSlugs?: string[]): string {
    let slug = name
      .toLowerCase()
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // Supprime les accents
      .replace(/[^a-z0-9\s-]/g, '') // Supprime les caractères spéciaux
      .replace(/\s+/g, '-') // Remplace les espaces par des tirets
      .replace(/-+/g, '-') // Supprime les tirets multiples
      .replace(/^-+|-+$/g, ''); // Supprime les tirets au début et à la fin

    // ✅ Si des slugs existants sont fournis, vérifier les doublons
    if (existingSlugs && existingSlugs.length > 0) {
      let counter = 1;
      let finalSlug = slug;

      // ✅ Vérifier si le slug existe déjà
      while (existingSlugs.includes(finalSlug)) {
        finalSlug = `${slug}-${counter}`;
        counter++;
      }

      return finalSlug;
    }

    return slug;
  }

  /**
   * Génère un slug unique en vérifiant s'il existe déjà
   */
  private async generateUniqueSlug(
    baseSlug: string,
    productId: string | null,
    manager?: EntityManager,
  ): Promise<string> {
    let slug = baseSlug;
    let counter = 1;
    let exists = true;

    const repo = manager ? manager.getRepository(Product) : this.productRepo;

    while (exists) {
      const existingProduct = await repo.findOne({
        where: { slug },
      });

      if (!existingProduct || existingProduct.id === productId) {
        exists = false;
      } else {
        slug = `${baseSlug}-${counter}`;
        counter++;
      }
    }

    return slug;
  }

  /**
   * ✅ Règles métier des véhicules de LOCATION (CAR RENTAL/BOTH) :
   *   - catégorie (PRIVATE/ORGANIZATION) obligatoire ;
   *   - ORGANIZATION → dailyRate obligatoire + responsabilités figées
   *     (entretien + chauffeur = propriétaire, carburant = client) et paiement après service.
   *   Ne concerne QUE les véhicules de location → aucun impact sur le reste.
   *   Mute `data` en place (les champs sont propagés via `...data` au manager.create).
   */
  private enforceCarRentalRules(data: any): void {
    const typecar = data?.typecar;
    const isRentalCar =
      typecar === Type_rental_both_sale_car.RENTAL || typecar === Type_rental_both_sale_car.BOTH;
    if (!isRentalCar) return; // vente / autre produit → inchangé

    if (!data.rentalCategory) {
      throw new BadRequestException(
        'Pour un véhicule de location (RENTAL/BOTH), précisez la catégorie : PRIVATE ou ORGANIZATION.',
      );
    }

    // ORGANIZATION ou BOTH → conditions organisation requises
    const hasOrganization =
      data.rentalCategory === RentalCategory.ORGANIZATION || data.rentalCategory === RentalCategory.BOTH;

    if (hasOrganization) {
      if (data.dailyRate === undefined || data.dailyRate === null || Number(data.dailyRate) <= 0) {
        throw new BadRequestException(
          'Location pour organisation : le prix de location journalier (dailyRate) est obligatoire.',
        );
      }
      // Responsabilités figées + paiement après prestation (visibles à la réservation / au contrat)
      data.organizationRentalTerms = {
        maintenanceAndDriverBy: 'OWNER', // entretien + charges du chauffeur
        fuelBy: 'CLIENT', // carburant pendant toute la période d'utilisation
        paymentAfterService: true, // le paiement intervient après la prestation
      };
    } else {
      // PRIVATE uniquement : structure inchangée
      data.organizationRentalTerms = null;
    }
  }

  async create(
    createProductDto: CreateProductDto,
    files: Express.Multer.File[],
    user: UserWithCompanyStatus,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Product }> {
    const {
      categoryId,
      brandId,
      status,
      measureId,
      min_quantity,
      specifications,
      attributes,
      variations,
      ...data
    } = createProductDto;

    // ✅ Règles véhicules de location (catégorie + conditions organisation)
    this.enforceCarRentalRules(data);

    // ✅ Médias déjà uploadés via les routes séparées (flux rapide type TikTok).
    const preUploadedImageUrls: string[] = Array.isArray((createProductDto as any).imageUrls)
      ? (createProductDto as any).imageUrls.filter((u: any) => typeof u === 'string' && u.trim())
      : [];
    const preVideoUid: string | undefined = (createProductDto as any).videoUid?.trim?.() || undefined;
    const preVideoId: string | undefined = (createProductDto as any).videoId?.trim?.() || undefined;
    const preVideoCaption: string | undefined = (createProductDto as any).videoCaption?.trim?.() || undefined;
    // Contexte de rattachement vidéo, rempli dans la transaction, utilisé APRÈS le commit.
    let __videoAttach: { productId: string; companyId: string } | null = null;
    const hasFiles = !!files && files.length >= 1;

    // On exige AU MOINS une image : soit des fichiers (ancien flux), soit des URLs déjà uploadées.
    if (!hasFiles && preUploadedImageUrls.length < 1) {
      throw new BadRequestException(
        await this.i18n.translate('image_count_invalid', lang),
      );
    }
    if ((files?.length ?? 0) > 30 || preUploadedImageUrls.length > 30) {
      throw new BadRequestException(
        await this.i18n.translate('image_count_invalid', lang),
      );
    }

    if (!user.activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('no_active_company', lang),
      );
    }

    const company = await this.companyRepo.findOne({
      where: { id: user.activeCompanyId },
    });
    if (!company)
      throw new NotFoundException(
        await this.i18n.translate('company_not_found', lang),
      );

    let category: CategoryEntity | null = null;
    if (categoryId) {
      category = await this.categoryRepo.findOne({ where: { id: categoryId } });
      if (!category)
        throw new NotFoundException(
          await this.i18n.translate('category_not_found', lang),
        );
    }

    let brand: Brand | null = null;
    if (brandId) {
      brand = await this.brandRepository.findOne({ where: { id: brandId } });
      if (!brand)
        throw new NotFoundException(
          await this.i18n.translate('brand_not_found', lang),
        );
    }

    let measure: MeasureEntity | null = null;
    if (measureId) {
      measure = await this.measureRepo.findOne({ where: { id: measureId } });
      if (!measure)
        throw new NotFoundException(
          await this.i18n.translate('measure_not_found', lang),
        );
    }

    if (
      (company.companyActivity === CompanyActivity.WHOLESALER ||
        company.companyActivity === CompanyActivity.WHOLESALER_RETAILER) &&
      (min_quantity === undefined || min_quantity === null)
    ) {
      throw new BadRequestException(
        await this.i18n.translate('min_quantity_required', lang),
      );
    }

    const productStatus = status || ProductStatus.PENDING;

    const __txResult = await this.dataSource.transaction(async (manager) => {
      // 🔥 Générer le slug à partir du nom
      const baseSlug = this.generateSlug(data.name);
      const uniqueSlug = await this.generateUniqueSlug(baseSlug, null, manager);

      const product = manager.create(Product, {
        ...data,
        slug: uniqueSlug,
        min_quantity: min_quantity ?? 0,
        company,
        category,
        brand,
        measure,
        type: company.typeCompany,
        status: productStatus,
        companyActivity: company.companyActivity,
      } as DeepPartial<Product>);

      const savedProduct = await manager.save(product);

      // ============================================================
      // 🖼️🎬 UPLOAD DES FICHIERS — SÉPARATION IMAGES / VIDÉOS
      // ============================================================
      const uploadedImages: string[] = [];
      const uploadedVideos: string[] = [];

      // (Ancien flux) fichiers envoyés directement → on uploade ici.
      for (const file of files || []) {
        const uploadedFile = await this.filesService.uploadFile(
          file,
          'product',
          'product',
        );

        if (typeof uploadedFile.data === 'string') {
          uploadedImages.push(uploadedFile.data);
        } else if (uploadedFile.data?.video) {
          uploadedVideos.push(uploadedFile.data.video);
        }
      }

      // (Nouveau flux rapide) images déjà uploadées via /media/product-images.
      for (const url of preUploadedImageUrls) {
        uploadedImages.push(url);
      }

      // 🔥 Ordre : vidéos (serveur, ancien flux) d'abord, puis images
      const allUrls = [...uploadedVideos, ...uploadedImages];

      const imageEntities: ImageProductEntity[] = [];
      for (const url of allUrls) {
        const imageEntity = manager.create(ImageProductEntity, {
          url,
          product: savedProduct,
        });
        const savedImage = await manager.save(imageEntity);
        imageEntities.push(savedImage);
      }

      if (imageEntities.length > 0) {
        // ✅ La vidéo est en première position si elle existe
        savedProduct.image = imageEntities[0].url;
        await manager.save(savedProduct);
      }

      // ============================================================
      // 🎬 VIDÉO : on CAPTURE seulement le contexte ici. Le rattachement
      //    (qui peut faire un appel réseau Cloudflare) se fait APRÈS le commit,
      //    pour ne pas tenir la transaction ouverte (sinon lock timeout ~50s
      //    et produit créé sans sa vidéo).
      // ============================================================
      if (preVideoUid || preVideoId) {
        __videoAttach = { productId: savedProduct.id, companyId: company.id };
      }

      // ============================================================
      // 🎨 CALCUL DE LA SIGNATURE (via FilesService)
      // ============================================================
      if (uploadedImages.length > 0) {
        try {
          const firstImageUrl = uploadedImages[0];

          // ✅ Délégation à FilesService — plus de chemin en dur
          const buffer = await this.filesService.readFileFromUrl(
            firstImageUrl,
            'product',
          );

          const sig = await computeImageSignature(buffer);
          savedProduct.imageHashPhash = sig.phash;
          savedProduct.imageHashDhash = sig.dhash;
          savedProduct.imageHashAhash = sig.ahash;
          savedProduct.imageColorHistogram = JSON.stringify(sig.histogram);

          await manager.save(savedProduct);

          this.logger.log(`🎨 Signature calculée pour ${savedProduct.id}`);
        } catch (err) {
          this.logger.warn(`Signature error: ${err.message}`);
        }
      }

      // ============================================================
      // SPECIFICATIONS
      // ============================================================
      if (specifications && Array.isArray(specifications)) {
        for (const spec of specifications) {
          const specification = await manager.findOne(Specification, {
            where: { id: spec.specificationId },
          });
          if (!specification) {
            throw new BadRequestException(
              await this.i18n.translate('specification_not_found', lang, {
                id: spec.specificationId,
              }),
            );
          }

          const specValue = manager.create(ProductSpecificationValue, {
            product: savedProduct,
            specification,
            value: spec.value ?? undefined,
          });
          await manager.save(specValue);
        }
      }

      // ============================================================
      // ATTRIBUTES (✅ ancien format ["uuid"] ou nouveau format [{ attributeId, values… }])
      // ============================================================
      await this.productAttributeService.syncProductAttributes(manager, savedProduct.id, attributes, lang, {
        replace: true,
      });

      // ============================================================
      // VARIATIONS (✅ mise à jour par id / sku : les variations déjà commandées sont conservées)
      // ============================================================
      await this.productAttributeService.syncProductVariations(manager, savedProduct.id, variations, lang, {
        replace: true,
      });

      // ============================================================
      // RELOAD
      // ============================================================
      const finalProduct = await manager.findOne(Product, {
        where: { id: savedProduct.id },
        relations: [
          'company',
          'company.country',
          'category',
          'brand',
          'measure',
          'images',
          'specificationValues',
          'specificationValues.specification',
          'attributes',
          'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
        ],
      });
      await this.attachVariations(finalProduct ? [finalProduct] : [], manager);

      if (!finalProduct) {
        throw new NotFoundException(
          await this.i18n.translate('product_not_found', lang),
        );
      }

      finalProduct.images = imageEntities;

      // ============================================================
      // ROOM AVAILABILITY (hôtel)
      // ============================================================
      if (finalProduct.category?.name?.toLowerCase() === 'hotel') {
        const DEFAULT_ROOMS = 10;
        const daysToGenerate = 90;
        const today = new Date();
        const availabilityList: RoomAvailability[] = [];

        for (let i = 0; i < daysToGenerate; i++) {
          const date = new Date(today);
          date.setDate(date.getDate() + i);
          const formattedDate = date.toISOString().split('T')[0];
          const availability = manager.create(RoomAvailability, {
            product: finalProduct,
            date: formattedDate,
            roomsAvailable: DEFAULT_ROOMS,
            roomsBooked: 0,
            roomsRemaining: DEFAULT_ROOMS,
          });
          availabilityList.push(availability);
        }
        await manager.save(availabilityList);
        this.logger.log(
          `RoomAvailability généré pour ${daysToGenerate} jours pour le produit hôtel : ${finalProduct.name}`,
        );
      }

      // ============================================================
      // NOTIFICATIONS
      // ============================================================
      const platformUsers = await this.userPlatformRoleRepo.find({
        where: { platform: { key: savedProduct.type } },
        relations: ['user'],
      });

      const superAdmins = await this.userRepository.find({
        where: { role: UserRole.SUPER_ADMIN },
      });

      // ✅ Seulement les gestionnaires de la plateforme de ce type de produit + super admins,
      //    seulement dans les back-offices (jamais dans les applications clients), sans l'auteur
      const allRecipients = [
        ...platformUsers.map((p) => p.user),
        ...superAdmins,
      ].filter(
        (usr, index, self) => !!usr && usr.isActive !== false && index === self.findIndex((u) => u?.id === usr.id),
      ).filter((usr) => usr.id !== user?.id);

      // ✅ Le titre contient aussi {{productName}} : avant, il était traduit SANS paramètre
      //    → « Nouveau produit : {{productName}} » affiché tel quel
      const productName = finalProduct?.name || savedProduct.name || savedProduct.id;
      const productTitle = await this.i18n.translate('new_product_notification_title', lang, { productName });
      const productBody = await this.i18n.translate('new_product_notification_body', lang, { productName });
      for (const recipient of allRecipients) {
        await this.notificationsService.sendNotificationToUser(
          recipient.id,
          productTitle,
          productBody,
          // ✅ Type PRODUCT (avant : COMPANY) — en majuscules, comme les autres notifications WebSocket directes
          'PRODUCT' as any,
          {
            productId: savedProduct.id,
            name: productName,
            productName,
            type: savedProduct.type,
            companyId: (finalProduct as any)?.company?.id ?? (savedProduct as any).company?.id ?? null,
            companyName: (finalProduct as any)?.company?.companyName ?? (savedProduct as any).company?.companyName ?? null,
          },
          ['admin', 'group'],
        );
      }

      this.logger.log(`Produit "${finalProduct.name}" créé avec succès.`);

      return {
        message: await this.i18n.translate('product_created', lang),
        data: finalProduct,
      };
    });

    // 🎬 Rattachement vidéo APRÈS le commit (hors transaction) : l'appel réseau
    //    Cloudflare ne tient plus la transaction ouverte → plus de lock timeout,
    //    et le produit n'est jamais créé « sans sa vidéo » à cause du délai.
    const __va = __videoAttach as { productId: string; companyId: string } | null;
    if (__va && (preVideoUid || preVideoId)) {
      try {
        await this.productVideoService.attachToProduct({
          productId: __va.productId,
          companyId: __va.companyId,
          ownerUserId: user.id,
          videoId: preVideoId ? Number(preVideoId) : undefined,
          videoUid: preVideoUid,
          caption: preVideoCaption,
        });
      } catch (e) {
        this.logger?.warn?.(`Rattachement vidéo échoué: ${(e as any)?.message}`);
      }
    }

    return __txResult;
  }

  async update(
    id: string,
    dto: CreateProductDto,
    user: UserEntity,
    files?: Express.Multer.File[],
    lang: string = 'fr',
  ): Promise<{ message: string; data: Product }> {
    const {
      categoryId,
      brandId,
      status,
      measureId,
      specifications,
      attributes,
      variations,
      ...data
    } = dto;

    const product = await this.productRepo.findOne({
      where: { id },
      relations: [
        'category',
        'images',
        'brand',
        'measure',
        'company',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
    });

    if (!product) {
      throw new NotFoundException(
        await this.i18n.translate('product_not_found', lang),
      );
    }

    return await this.dataSource.transaction(async (manager) => {
      try {
        Object.assign(product, data);

        if (categoryId) {
          const category = await manager.findOne(CategoryEntity, {
            where: { id: categoryId },
          });
          if (!category)
            throw new NotFoundException(
              await this.i18n.translate('category_not_found', lang),
            );
          product.category = category;
        } else {
          product.category = undefined;
        }

        if (brandId) {
          const brand = await manager.findOne(Brand, {
            where: { id: brandId },
          });
          if (!brand)
            throw new NotFoundException(
              await this.i18n.translate('brand_not_found', lang),
            );
          product.brand = brand;
        } else {
          product.brand = undefined;
        }

        if (measureId) {
          const measure = await manager.findOne(MeasureEntity, {
            where: { id: measureId },
          });
          if (!measure)
            throw new NotFoundException(
              await this.i18n.translate('measure_not_found', lang),
            );
          product.measure = measure;
        } else {
          product.measure = undefined;
        }

        // ============================================================
        // 🖼️🎬 UPLOAD DES NOUVEAUX FICHIERS
        // ============================================================
        if (files && files.length > 0) {
          const uploadedImages: string[] = [];
          const uploadedVideos: string[] = [];

          for (const file of files) {
            const uploadedFile = await this.filesService.uploadFile(
              file,
              'product',
              'product',
            );

            if (typeof uploadedFile.data === 'string') {
              uploadedImages.push(uploadedFile.data);
            } else if (uploadedFile.data?.video) {
              uploadedVideos.push(uploadedFile.data.video);
            }
          }

          const newUrls = [...uploadedVideos, ...uploadedImages];

          const newImages: ImageProductEntity[] = [];
          for (const url of newUrls) {
            const img = manager.create(ImageProductEntity, {
              url,
              product,
            });
            const savedImg = await manager.save(img);
            newImages.push(savedImg);
          }

          product.images = [...(product.images || []), ...newImages];

          if (uploadedVideos.length > 0) {
            product.image = uploadedVideos[0];
          } else if (!product.image && uploadedImages.length > 0) {
            product.image = uploadedImages[0];
          }

          // ============================================================
          // 🎨 CALCUL DE LA SIGNATURE (via FilesService)
          // ============================================================
          if (uploadedImages.length > 0) {
            try {
              const firstImageUrl = uploadedImages[0];

              const buffer = await this.filesService.readFileFromUrl(
                firstImageUrl,
                'product',
              );

              const sig = await computeImageSignature(buffer);
              product.imageHashPhash = sig.phash;
              product.imageHashDhash = sig.dhash;
              product.imageHashAhash = sig.ahash;
              product.imageColorHistogram = JSON.stringify(sig.histogram);

              this.logger.log(
                `🎨 Signature image mise à jour pour ${product.id}`,
              );
            } catch (err) {
              this.logger.warn(`Signature error: ${err.message}`);
            }
          }
        }

        const updatedProduct = await manager.save(product);

        // ============================================================
        // SPECIFICATIONS
        // ============================================================
        if (specifications !== undefined) {
          await manager.delete(ProductSpecificationValue, { product: { id } });

          if (Array.isArray(specifications) && specifications.length > 0) {
            const specValuesToSave: ProductSpecificationValue[] = [];

            for (const spec of specifications) {
              if (!spec.specificationId) {
                throw new BadRequestException(
                  await this.i18n.translate('specification_id_required', lang),
                );
              }

              const specExists = await manager.findOne(Specification, {
                where: { id: spec.specificationId },
              });
              if (!specExists) {
                throw new BadRequestException(
                  await this.i18n.translate('specification_not_found', lang, {
                    id: spec.specificationId,
                  }),
                );
              }

              const specValue = manager.create(ProductSpecificationValue, {
                product: { id } as Product,
                specification: specExists,
                value: spec.value || undefined,
              });
              specValuesToSave.push(specValue);
            }

            await manager.save(ProductSpecificationValue, specValuesToSave);
          }
        }

        // ============================================================
        // ATTRIBUTES (✅ ancien format ["uuid"] ou nouveau format [{ attributeId, values… }])
        // ============================================================
        await this.productAttributeService.syncProductAttributes(manager, id, attributes, lang, {
          replace: true,
        });

        // ============================================================
        // VARIATIONS (✅ mise à jour par id / sku : les variations déjà commandées sont conservées)
        // ============================================================
        await this.productAttributeService.syncProductVariations(manager, id, variations, lang, {
          replace: true,
        });

        const productWithRelations = await manager.findOne(Product, {
          where: { id: updatedProduct.id },
          relations: [
            'category',
            'brand',
            'images',
            'measure',
            'company',
            'specificationValues',
            'specificationValues.specification',
            'attributes',
            'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
          ],
        });
        await this.attachVariations(productWithRelations ? [productWithRelations] : [], manager);

        return {
          message: await this.i18n.translate('product_updated', lang),
          data: productWithRelations!,
        };
      } catch (error) {
        this.logger.error(
          `Erreur lors de la mise à jour du produit: ${error.message}`,
        );
        throw error;
      }
    });
  }

  /**
   * ✅ Création d'un produit depuis le POINT DE VENTE (caisse).
   *    Suit la MÊME logique que la création normale : slug unique, `type` = type d'entreprise,
   *    `companyActivity`, `min_quantity`, validation catégorie/marque/mesure.
   *    Différences assumées pour la caisse : image par URL (pas de fichier obligatoire) et
   *    statut PUBLISHED (immédiatement vendable). Un `id` peut être fourni (création hors-ligne).
   */
  async createForPos(
    companyId: string,
    dto: {
      id?: string;
      name: string;
      price?: number;
      detailPrice?: number;
      currency?: string;
      image?: string | null;
      description?: string | null;
      categoryId?: string;
      brandId?: string;
      measureId?: string;
      min_quantity?: number;
    },
    lang = 'fr',
  ): Promise<Product> {
    const name = (dto.name || '').trim();
    if (!name) throw new BadRequestException(await this.i18n.translate('pos.product_name_required', lang));

    const company = await this.companyRepo.findOne({ where: { id: companyId } });
    if (!company) throw new NotFoundException(await this.i18n.translate('company_not_found', lang));

    let category: CategoryEntity | null = null;
    if (dto.categoryId) {
      category = await this.categoryRepo.findOne({ where: { id: dto.categoryId } });
      if (!category) throw new NotFoundException(await this.i18n.translate('category_not_found', lang));
    }
    let brand: Brand | null = null;
    if (dto.brandId) {
      brand = await this.brandRepository.findOne({ where: { id: dto.brandId } });
      if (!brand) throw new NotFoundException(await this.i18n.translate('brand_not_found', lang));
    }
    let measure: MeasureEntity | null = null;
    if (dto.measureId) {
      measure = await this.measureRepo.findOne({ where: { id: dto.measureId } });
      if (!measure) throw new NotFoundException(await this.i18n.translate('measure_not_found', lang));
    }

    return this.dataSource.transaction(async (manager) => {
      const baseSlug = this.generateSlug(name);
      const uniqueSlug = await this.generateUniqueSlug(baseSlug, null, manager);
      const product = manager.create(Product, {
        ...(dto.id ? { id: dto.id } : {}),
        name,
        price: dto.price ?? 0,
        currency: /^[A-Z0-9]{2,10}$/.test(String(dto.currency ?? '').trim().toUpperCase())
          ? String(dto.currency).trim().toUpperCase()
          : 'USD',
        detail: dto.detailPrice ?? undefined,
        description: dto.description ?? undefined,
        image: dto.image ?? undefined,
        slug: uniqueSlug,
        min_quantity: dto.min_quantity ?? 0,
        company,
        category,
        brand,
        measure,
        type: company.typeCompany,
        status: ProductStatus.PUBLISHED, // vendable immédiatement en caisse
        companyActivity: company.companyActivity,
        listingType: ListingType.PRODUCT,
      } as DeepPartial<Product>);
      return manager.save(product);
    });
  }

  async createProduct(
    createProductAdminDto: CreateProductAdminDto,
    files: Express.Multer.File[],
    user: UserEntity,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Product }> {
    const {
      categoryId,
      brandId,
      companyId,
      status,
      measureId,
      min_quantity,
      specifications,
      attributes,
      variations,
      ...data
    } = createProductAdminDto;

    // ✅ Règles véhicules de location (catégorie + conditions organisation)
    this.enforceCarRentalRules(data);

    if (!files || files.length < 1 || files.length > 30) {
      throw new BadRequestException(
        await this.i18n.translate('image_count_invalid', lang),
      );
    }

    let targetCompanyId: string;
    let targetCompany: CompanyEntity | null = null;

    if (companyId) {
      targetCompany = await this.companyRepo.findOne({
        where: { id: companyId },
      });
      if (!targetCompany)
        throw new NotFoundException(
          await this.i18n.translate('company_not_found', lang),
        );
      targetCompanyId = companyId;
    } else {
      if (!user.activeCompanyId) {
        throw new BadRequestException(
          await this.i18n.translate('no_active_company', lang),
        );
      }
      targetCompany = await this.companyRepo.findOne({
        where: { id: user.activeCompanyId },
      });
      if (!targetCompany)
        throw new NotFoundException(
          await this.i18n.translate('company_not_found', lang),
        );
      targetCompanyId = user.activeCompanyId;
    }

    const requiredResource = this.permissionHelper.getResourceByCompanyType(
      targetCompany.typeCompany,
    );

    const hasManage = await this.permissionHelper.hasManageOnResource(
      user,
      requiredResource,
    );

    let finalCompanyId: string;

    if (hasManage) {
      if (!companyId) {
        throw new BadRequestException(
          await this.i18n.translate('company_id_required_for_manage', lang, {
            resource: requiredResource,
          }),
        );
      }
      finalCompanyId = companyId;
    } else {
      if (companyId && companyId !== user.activeCompanyId) {
        throw new ForbiddenException(
          await this.i18n.translate('create_product_forbidden', lang, {
            resource: requiredResource,
          }),
        );
      }
      if (!user.activeCompanyId) {
        throw new BadRequestException(
          await this.i18n.translate('no_active_company', lang),
        );
      }
      finalCompanyId = user.activeCompanyId;
    }

    const company = await this.companyRepo.findOne({
      where: { id: finalCompanyId },
    });
    if (!company)
      throw new NotFoundException(
        await this.i18n.translate('company_not_found', lang),
      );

    const hasCreatePermission =
      await this.permissionHelper.hasPermissionOnResource(
        user,
        requiredResource,
        'canCreate',
      );

    if (!hasCreatePermission) {
      throw new ForbiddenException(
        await this.i18n.translate('no_permission_create_product', lang, {
          type: company.typeCompany,
          resource: requiredResource,
        }),
      );
    }

    let category: CategoryEntity | null = null;
    if (categoryId) {
      category = await this.categoryRepo.findOne({ where: { id: categoryId } });
      if (!category)
        throw new NotFoundException(
          await this.i18n.translate('category_not_found', lang),
        );
    }

    let brand: Brand | null = null;
    if (brandId) {
      brand = await this.brandRepository.findOne({ where: { id: brandId } });
      if (!brand)
        throw new NotFoundException(
          await this.i18n.translate('brand_not_found', lang),
        );
    }

    let measure: MeasureEntity | null = null;
    if (measureId) {
      measure = await this.measureRepo.findOne({ where: { id: measureId } });
      if (!measure)
        throw new NotFoundException(
          await this.i18n.translate('measure_not_found', lang),
        );
    }

    if (
      (company.companyActivity === CompanyActivity.WHOLESALER ||
        company.companyActivity === CompanyActivity.WHOLESALER_RETAILER) &&
      (min_quantity === undefined || min_quantity === null)
    ) {
      throw new BadRequestException(
        await this.i18n.translate('min_quantity_required', lang),
      );
    }

    const productStatus = status || ProductStatus.PENDING;

    return await this.dataSource.transaction(async (manager) => {
      // 🔥 Générer le slug à partir du nom
      const baseSlug = this.generateSlug(data.name);
      const uniqueSlug = await this.generateUniqueSlug(baseSlug, null, manager);

      const product = manager.create(Product, {
        ...data,
        slug: uniqueSlug,
        min_quantity: min_quantity ?? 0,
        company,
        category,
        brand,
        measure,
        type: company.typeCompany,
        status: productStatus,
        companyActivity: company.companyActivity,
      } as DeepPartial<Product>);

      const savedProduct = await manager.save(product);

      // ============================================================
      // 🖼️🎬 UPLOAD DES FICHIERS — SÉPARATION IMAGES / VIDÉOS
      // ============================================================
      const uploadedImages: string[] = []; // 🖼️ images + docs
      const uploadedVideos: string[] = []; // 🎬 vidéos (URL uniquement)

      for (const file of files) {
        const uploadResult = await this.filesService.uploadFile(
          file,
          'product',
          'product',
        );

        // 🔥 Normalisation :
        //    - image/doc  → uploadResult.data est une string
        //    - vidéo      → uploadResult.data est un objet { video, thumb }
        if (typeof uploadResult.data === 'string') {
          uploadedImages.push(uploadResult.data);
        } else if (uploadResult.data?.video) {
          uploadedVideos.push(uploadResult.data.video);
        }
      }

      // 🔥 Ordre : vidéos d'abord, puis images
      const allUrls = [...uploadedVideos, ...uploadedImages];

      const imageEntities: ImageProductEntity[] = [];
      for (const url of allUrls) {
        const imageEntity = manager.create(ImageProductEntity, {
          url,
          product: savedProduct,
        });
        const savedImage = await manager.save(imageEntity);
        imageEntities.push(savedImage);
      }

      if (imageEntities.length > 0) {
        // ✅ La vidéo est en première position si elle existe
        savedProduct.image = imageEntities[0].url;
        await manager.save(savedProduct);
      }

      // ============================================================
      // 🎨 CALCUL DE LA SIGNATURE (via FilesService)
      // ============================================================
      if (uploadedImages.length > 0) {
        try {
          const firstImageUrl = uploadedImages[0];

          // ✅ Délégation à FilesService — plus de chemin en dur
          const buffer = await this.filesService.readFileFromUrl(
            firstImageUrl,
            'product',
          );

          const sig = await computeImageSignature(buffer);
          savedProduct.imageHashPhash = sig.phash;
          savedProduct.imageHashDhash = sig.dhash;
          savedProduct.imageHashAhash = sig.ahash;
          savedProduct.imageColorHistogram = JSON.stringify(sig.histogram);

          await manager.save(savedProduct);

          this.logger.log(`🎨 Signature calculée pour ${savedProduct.id}`);
        } catch (err) {
          this.logger.warn(`Signature error: ${err.message}`);
        }
      }

      // ============================================================
      // SPECIFICATIONS
      // ============================================================
      if (specifications && Array.isArray(specifications)) {
        for (const spec of specifications) {
          const specification = await manager.findOne(Specification, {
            where: { id: spec.specificationId },
          });
          if (!specification) {
            throw new BadRequestException(
              await this.i18n.translate('specification_not_found', lang, {
                id: spec.specificationId,
              }),
            );
          }
          const formattedValue = convertSpecValue(specification.type, spec.value);
          const specValue = manager.create(ProductSpecificationValue, {
            product: savedProduct,
            specification,
            value: formattedValue,
          });
          await manager.save(specValue);
        }
      }

      // ============================================================
      // ATTRIBUTES (✅ ancien format ["uuid"] ou nouveau format [{ attributeId, values… }])
      // ============================================================
      await this.productAttributeService.syncProductAttributes(manager, savedProduct.id, attributes, lang, {
        replace: true,
      });

      // ============================================================
      // VARIATIONS (✅ mise à jour par id / sku : les variations déjà commandées sont conservées)
      // ============================================================
      await this.productAttributeService.syncProductVariations(manager, savedProduct.id, variations, lang, {
        replace: true,
      });

      // ============================================================
      // RELOAD
      // ============================================================
      const finalProduct = await manager.findOne(Product, {
        where: { id: savedProduct.id },
        relations: [
          'company',
          'company.country',
          'company.city',
          'category',
          'brand',
          'measure',
          'images',
          'specificationValues',
          'specificationValues.specification',
          'attributes',
          'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
        ],
      });
      await this.attachVariations(finalProduct ? [finalProduct] : [], manager);

      if (!finalProduct) {
        throw new NotFoundException(
          await this.i18n.translate('product_not_found', lang),
        );
      }

      finalProduct.images = imageEntities;

      this.logger.log(
        `Produit "${finalProduct.name}" créé avec succès. Slug: ${finalProduct.slug}`,
      );

      return {
        message: await this.i18n.translate('product_created', lang),
        data: finalProduct,
      };
    });
  }

  async updateProduct(
    id: string,
    dto: CreateProductAdminDto,
    files: Express.Multer.File[] | undefined,
    currentUser: UserEntity,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Product }> {
    const {
      categoryId,
      brandId,
      companyId,
      measureId,
      specifications,
      attributes,
      variations,
      ...data
    } = dto;

    const product = await this.productRepo.findOne({
      where: { id },
      relations: [
        'category',
        'images',
        'measure',
        'brand',
        'company',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
    });
    if (!product)
      throw new NotFoundException(
        await this.i18n.translate('product_not_found', lang),
      );

    // ✅ Droits : SUPER_ADMIN ou « gérer » sur la ressource du TYPE du produit
    //    (au lieu de 'PRODUCTS' en dur, qui ignorait aussi le super admin).
    const isSuperAdmin = currentUser.role === UserRole.SUPER_ADMIN;
    const hasManage =
      isSuperAdmin ||
      (product.company?.typeCompany
        ? await this.permissionHelper.hasProductManagePermissionForCompanyType(
            currentUser,
            product.company.typeCompany,
          )
        : await this.permissionHelper.hasManageOnResource(currentUser, 'PRODUCTS'));

    if (!hasManage) {
      if (!currentUser.activeCompanyId) {
        throw new BadRequestException(
          await this.i18n.translate('no_active_company', lang),
        );
      }
      if (product.company?.id !== currentUser.activeCompanyId) {
        throw new ForbiddenException(
          await this.i18n.translate('update_product_forbidden', lang),
        );
      }
      if (companyId && companyId !== currentUser.activeCompanyId) {
        throw new ForbiddenException(
          await this.i18n.translate('cannot_change_company', lang),
        );
      }
    } else {
      if (companyId && (!product.company || product.company.id !== companyId)) {
        const newCompany = await this.companyRepo.findOne({
          where: { id: companyId },
        });
        if (!newCompany)
          throw new NotFoundException(
            await this.i18n.translate('company_not_found', lang),
          );
        product.company = newCompany;
      }
    }

    return await this.dataSource.transaction(async (manager) => {
      Object.assign(product, data);

      if (categoryId) {
        const category = await manager.findOne(CategoryEntity, {
          where: { id: categoryId },
        });
        if (!category)
          throw new NotFoundException(
            await this.i18n.translate('category_not_found', lang),
          );
        product.category = category;
      } else {
        product.category = undefined;
      }

      if (brandId) {
        const brand = await manager.findOne(Brand, { where: { id: brandId } });
        if (!brand)
          throw new NotFoundException(
            await this.i18n.translate('brand_not_found', lang),
          );
        product.brand = brand;
      } else {
        product.brand = undefined;
      }

      if (measureId) {
        const measure = await manager.findOne(MeasureEntity, {
          where: { id: measureId },
        });
        if (!measure)
          throw new NotFoundException(
            await this.i18n.translate('measure_not_found', lang),
          );
        product.measure = measure;
      } else {
        product.measure = undefined;
      }

      // ============================================================
      // 🖼️🎬 UPLOAD DES NOUVEAUX FICHIERS
      // ============================================================
      if (files && files.length > 0) {
        const uploadedImages: string[] = [];
        const uploadedVideos: string[] = [];

        for (const file of files) {
          const uploadedFile = await this.filesService.uploadFile(
            file,
            'product',
            'product',
          );

          if (typeof uploadedFile.data === 'string') {
            uploadedImages.push(uploadedFile.data);
          } else if (uploadedFile.data?.video) {
            uploadedVideos.push(uploadedFile.data.video);
          }
        }

        const newUrls = [...uploadedVideos, ...uploadedImages];

        const newImages: ImageProductEntity[] = [];
        for (const url of newUrls) {
          const img = manager.create(ImageProductEntity, {
            url,
            product,
          });
          const savedImg = await manager.save(img);
          newImages.push(savedImg);
        }

        product.images = [...(product.images || []), ...newImages];

        if (uploadedVideos.length > 0) {
          product.image = uploadedVideos[0];
        } else if (!product.image && uploadedImages.length > 0) {
          product.image = uploadedImages[0];
        }

        // ============================================================
        // 🎨 CALCUL DE LA SIGNATURE (via FilesService)
        // ============================================================
        if (uploadedImages.length > 0) {
          try {
            const firstImageUrl = uploadedImages[0];

            const buffer = await this.filesService.readFileFromUrl(
              firstImageUrl,
              'product',
            );

            const sig = await computeImageSignature(buffer);
            product.imageHashPhash = sig.phash;
            product.imageHashDhash = sig.dhash;
            product.imageHashAhash = sig.ahash;
            product.imageColorHistogram = JSON.stringify(sig.histogram);

            this.logger.log(
              `🎨 Signature image mise à jour pour ${product.id}`,
            );
          } catch (err) {
            this.logger.warn(`Signature error: ${err.message}`);
          }
        }
      }

      const updatedProduct = await manager.save(product);

      // ============================================================
      // SPECIFICATIONS
      // ============================================================
      if (specifications !== undefined) {
        await manager.delete(ProductSpecificationValue, { product: { id } });
        if (Array.isArray(specifications) && specifications.length > 0) {
          const specValuesToSave: ProductSpecificationValue[] = [];
          for (const spec of specifications) {
            if (!spec.specificationId) {
              throw new BadRequestException(
                await this.i18n.translate('specification_id_required', lang),
              );
            }
            const specExists = await manager.findOne(Specification, {
              where: { id: spec.specificationId },
            });
            if (!specExists) {
              throw new BadRequestException(
                await this.i18n.translate('specification_not_found', lang, {
                  id: spec.specificationId,
                }),
              );
            }
            const specValue = manager.create(ProductSpecificationValue, {
              product: updatedProduct,
              specification: specExists,
              value: spec.value || undefined,
            });
            specValuesToSave.push(specValue);
          }
          await manager.save(ProductSpecificationValue, specValuesToSave);
        }
      }

      // ============================================================
      // ATTRIBUTES (✅ ancien format ["uuid"] ou nouveau format [{ attributeId, values… }])
      // ============================================================
      await this.productAttributeService.syncProductAttributes(manager, id, attributes, lang, {
        replace: true,
      });

      // ============================================================
      // VARIATIONS (✅ mise à jour par id / sku : les variations déjà commandées sont conservées)
      // ============================================================
      await this.productAttributeService.syncProductVariations(manager, id, variations, lang, {
        replace: true,
      });

      const productWithRelations = await manager.findOne(Product, {
        where: { id: updatedProduct.id },
        relations: [
          'category',
          'images',
          'measure',
          'company',
          'brand',
          'specificationValues',
          'specificationValues.specification',
          'attributes',
          'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
        ],
      });
      await this.attachVariations(productWithRelations ? [productWithRelations] : [], manager);

      if (!productWithRelations) {
        throw new NotFoundException(
          await this.i18n.translate('product_not_found', lang),
        );
      }

      return {
        message: await this.i18n.translate('product_updated', lang),
        data: productWithRelations,
      };
    });
  }

  async findOne(id: string, lang: string = 'fr'): Promise<{ message: string; data: Product }> {
    const product = await this.productRepo.findOne({
      where: { id },
      relations: [
        'company',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'category',
        'category.parent',
        'category.children',
        'images',
        'measure',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
        'brand',
      ],
    });
    await this.attachVariations(product ? [product] : []);
    if (!product) {
      throw new NotFoundException(await this.i18n.translate('product_not_found', lang));
    }

    return {
      message: await this.i18n.translate('product_retrieved', lang),
      data: product,
    };
  }

  async findOneBySlug(
    slug: string,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Product }> {
    const product = await this.productRepo.findOne({
      where: { slug },
      relations: [
        'company',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'category',
        'category.parent',
        'category.children',
        'images',
        'measure',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
        'brand',
      ],
    });
    await this.attachVariations(product ? [product] : []);

    if (!product) {
      throw new NotFoundException(await this.i18n.translate('product_not_found', lang));
    }

    return {
      message: await this.i18n.translate('product_retrieved', lang),
      data: product,
    };
  }

  /**
   * 🏢 Ville de la branche active de l'utilisateur (pour filtrer les listes back-office).
   *   - Pas de branche active → null : l'utilisateur voit tout (comportement d'origine,
   *     comme le SUPER_ADMIN ou un responsable global sans branche).
   *   - En cas de souci (colonne absente…), on ne bloque pas : retourne null (voit tout).
   */
  private async resolveBranchCityId(user: UserEntity): Promise<string | null> {
    const branchId = (user as any)?.activeBranchId ?? null;
    if (!branchId) return null;
    try {
      const rows = await this.dataSource.query(
        'SELECT cityId FROM branches WHERE id = ? LIMIT 1',
        [branchId],
      );
      const cityId = Array.isArray(rows) && rows[0] ? rows[0].cityId : null;
      return cityId || null;
    } catch {
      return null;
    }
  }

  /**
   * ✅ Charge les variations (image + attributs) d'une liste de produits en requêtes séparées.
   * Joindre les variations dans la même requête que images / attributs / taux multiplie les lignes
   * (produit cartésien) : avec des dizaines de variations par produit, cela faisait exploser la mémoire (OOM).
   * Le résultat est identique : product.variations est rempli comme avant.
   */
  private async attachVariations(
    products: Array<{ id: string } & Record<string, any>> | null | undefined,
    manager?: EntityManager, // dans une transaction : utiliser le même manager (voit les lignes non encore validées)
  ): Promise<void> {
    const list = (products || []).filter((p) => p && p.id);
    if (!list.length) return;
    const ids = Array.from(new Set(list.map((p) => p.id)));
    const repo = (manager ?? this.productRepo.manager).getRepository(ProductVariation);
    const byProduct = new Map<string, ProductVariation[]>();
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const rows = await repo.find({
        where: { productId: In(chunk) },
        relations: ['image', 'attributeValues', 'attributeValues.attribute', 'attributeValues.attributeValue'],
        order: { position: 'ASC' },
      });
      for (const v of rows) {
        const arr = byProduct.get(v.productId);
        if (arr) arr.push(v);
        else byProduct.set(v.productId, [v]);
      }
    }
    for (const p of list) {
      (p as any).variations = byProduct.get(p.id) ?? [];
    }
  }

  async findByType(
    currentUser: UserEntity,
    type?: string,
    search?: string,
    page: number = 1,
    limit: number = 10,
    lang: string = 'fr',
    companyId?: string,   // ✅ NOUVEAU
  ): Promise<{ message: string; data: PaginatedResponseDto<Product> }> {
    const activeCompany = await this.companyRepo.findOne({
      where: { id: currentUser.activeCompanyId },
    });

    if (!activeCompany) {
      throw new NotFoundException(await this.i18n.translate('company_not_found', lang));
    }

    const queryBuilder = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('category.parent', 'categoryParent')
      .leftJoinAndSelect('category.children', 'categoryChildren')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.measure', 'measure')
      .leftJoinAndSelect('product.specificationValues', 'specificationValues')
      .leftJoinAndSelect('specificationValues.specification', 'specification')
      .leftJoinAndSelect('product.attributes', 'attributes')
      .leftJoinAndSelect('attributes.attribute', 'attribute')
      .leftJoinAndSelect('attributes.values', 'attributeAllowedValues') // ✅ valeurs autorisées du produit
      .leftJoinAndSelect('attributeAllowedValues.attributeValue', 'attributeAllowedValue');
      // ✅ variations chargées à part (attachVariations) : évite l'explosion cartésienne → OOM

    // ============================================================
    // ✅ FILTRE PAR COMPAGNIE
    // ============================================================
    if (companyId) {
      // Si un companyId explicite est fourni, il est prioritaire
      queryBuilder.andWhere('product.companyId = :companyId', { companyId });
    }

    if (type) {
      queryBuilder.andWhere('product.type = :type', { type });
    }
    if (search && search.trim() !== '') {
      queryBuilder.andWhere('product.name LIKE :search', {
        search: `%${search}%`,
      });
    }

    // ============================================================
    // 🏢 FILTRE PAR BRANCHE — MÊME LOGIQUE QUE LES COMMANDES :
    //    1) SUPER_ADMIN            → voit TOUT (aucun filtre)
    //    2) membre transversal     → voit TOUT (user_has_company.isCrossBranch = 1)
    //    3) pas de branche active  → erreur (bloqué), comme pour les commandes
    //    4) sinon                  → uniquement les produits des entreprises
    //                                de LA VILLE de sa branche active
    // ============================================================
    // 31/12/2026 : la permission « gérer » ne lève PLUS le filtre (un ADMIN avec « gérer » voyait
    //    les produits de toutes les villes). Seuls voient tout : SUPER_ADMIN et les membres
    //    « transversaux » (user_has_company.isCrossBranch = 1 sur l'entreprise active).
    const isSuperAdmin = currentUser.role === UserRole.SUPER_ADMIN;
    const isCrossBranch = !!(currentUser as any).isCrossBranch;

    if (isSuperAdmin) {
      // ✅ SUPER_ADMIN : pas de filtre
    } else if (isCrossBranch) {
      // ✅ Membre transversal (toutes branches) : pas de filtre
    } else if (!currentUser.activeBranchId) {
      // ⛔ Aucun contexte de branche : on bloque, comme pour les commandes
      throw new BadRequestException(
        await this.i18n.translate('order.no_active_branch', lang),
      );
    } else {
      // 🏙️ Produits des entreprises de la ville de la branche active.
      //    Branche sans ville : on bloque (sinon l'utilisateur verrait tous les produits).
      const branchCityId = await this.resolveBranchCityId(currentUser);
      if (!branchCityId) {
        throw new BadRequestException("Votre branche active n'a pas de ville : impossible d'afficher les produits. Ajoutez la ville de la branche.");
      }
      queryBuilder.andWhere('company.cityId = :branchCityId', { branchCityId });
    }

    const skip = (page - 1) * limit;
    queryBuilder.skip(skip).take(limit);

    // ✅ TRI DU PLUS RÉCENT AU PLUS ANCIEN
    queryBuilder.orderBy('product.createdAt', 'DESC');

    const [products, total] = await queryBuilder.getManyAndCount();
    await this.attachVariations(products);
    const paginatedData = new PaginatedResponseDto(
      products,
      total,
      page,
      limit,
    );

    return {
      message: await this.i18n.translate('products_retrieved', lang),
      data: paginatedData,
    };
  }

  async findProductPublishedByType(
    type?: string,
    lang: string = 'fr',
    filters?: {
      brandId?: string;
      shopType?: string;
      fuelType?: string;
      transmission?: string;
      typecar?: string;
      year?: string;
      yearStart?: number;
      yearEnd?: number;
      companyId?: string;
      minDailyRate?: number;
      maxDailyRate?: number;
      minSalePrice?: number;
      maxSalePrice?: number;
      cityId?: string;
      categoryId?: string;
      countryId?: string;
      page?: number;
      limit?: number;
      includeSpecifications?: boolean;
      includeVariations?: boolean;
    }
  ): Promise<{ message: string; data: Product[]; total?: number }> {
    const page = Math.max(filters?.page || 1, 1);
    const limit = Math.min(filters?.limit || 20, 100);
    const includeSpecs = filters?.includeSpecifications !== false;
    const includeVars = filters?.includeVariations !== false;

    const queryBuilder = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('category.parent', 'categoryParent')
      .leftJoinAndSelect('category.children', 'categoryChildren')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.measure', 'measure')
      .where('product.status = :status', { status: ProductStatus.PUBLISHED });

    if (includeSpecs) {
      queryBuilder
        .leftJoinAndSelect('product.specificationValues', 'specificationValues')
        .leftJoinAndSelect('specificationValues.specification', 'specification');
    }

    // ✅ includeVars : variations chargées à part après la requête (attachVariations)

    if (type) {
      queryBuilder.andWhere('product.type = :type', { type });
    }

    if (filters) {
      if (filters.categoryId) {
        queryBuilder.andWhere(
          '(category.id = :categoryId OR categoryParent.id = :categoryId OR categoryChildren.id = :categoryId)',
          { categoryId: filters.categoryId },
        );
      }
      if (filters.brandId) {
        queryBuilder.andWhere('product.brand_id = :brandId', {
          brandId: filters.brandId
        });
      }
      if (filters.companyId) {
        queryBuilder.andWhere('product.companyId = :companyId', {
          companyId: filters.companyId
        });
      }
      if (filters.countryId) {
        queryBuilder.andWhere('company.countryId = :countryId', {
          countryId: filters.countryId
        });
      }
      if (filters.cityId) {
        queryBuilder.andWhere('company.cityId = :cityId', {
          cityId: filters.cityId
        });
      }
      if (filters.shopType?.trim()) {
        const activities: string[] = [];
        if (filters.shopType === CompanyActivity.WHOLESALER) {
          activities.push(
            CompanyActivity.WHOLESALER,
            CompanyActivity.WHOLESALER_RETAILER,
          );
        }
        if (filters.shopType === CompanyActivity.RETAILER) {
          activities.push(
            CompanyActivity.RETAILER,
            CompanyActivity.WHOLESALER_RETAILER,
          );
        }
        if (filters.shopType === CompanyActivity.WHOLESALER_RETAILER) {
          activities.push(
            CompanyActivity.WHOLESALER,
            CompanyActivity.RETAILER,
            CompanyActivity.WHOLESALER_RETAILER,
          );
        }
        queryBuilder.andWhere('product.companyActivity IN (:...activities)', {
          activities,
        });

        if (filters.shopType === CompanyActivity.WHOLESALER) {
          queryBuilder.andWhere('product.gros_price_original > 0');
        }
        if (filters.shopType === CompanyActivity.RETAILER) {
          queryBuilder.andWhere('product.detail_price_original > 0');
        }
        if (filters.shopType === CompanyActivity.WHOLESALER_RETAILER) {
          queryBuilder.andWhere(
            '(product.gros_price_original > 0 OR product.detail_price_original > 0)',
          );
        }
      }
      if (filters.fuelType) {
        queryBuilder.andWhere('product.fuelType = :fuelType', {
          fuelType: filters.fuelType
        });
      }
      if (filters.transmission) {
        queryBuilder.andWhere('product.transmission = :transmission', {
          transmission: filters.transmission,
        });
      }
      if (filters.year) {
        queryBuilder.andWhere('product.year = :year', {
          year: filters.year
        });
      }
      if (filters.yearStart !== undefined || filters.yearEnd !== undefined) {
        if (filters.yearStart !== undefined && filters.yearEnd !== undefined) {
          queryBuilder.andWhere(
            'CAST(product.year AS UNSIGNED) BETWEEN :yearStart AND :yearEnd',
            { yearStart: filters.yearStart, yearEnd: filters.yearEnd },
          );
        } else if (filters.yearStart !== undefined) {
          queryBuilder.andWhere('CAST(product.year AS UNSIGNED) >= :yearStart', {
            yearStart: filters.yearStart,
          });
        } else if (filters.yearEnd !== undefined) {
          queryBuilder.andWhere('CAST(product.year AS UNSIGNED) <= :yearEnd', {
            yearEnd: filters.yearEnd,
          });
        }
      }
      if (filters.typecar) {
        const saleTypes = [
          Type_rental_both_sale_car.SALE,
          Type_rental_both_sale_car.BOTH,
        ];
        const rentalTypes = [
          Type_rental_both_sale_car.RENTAL,
          Type_rental_both_sale_car.BOTH,
        ];

        if (saleTypes.includes(filters.typecar as Type_rental_both_sale_car)) {
          if (filters.minSalePrice !== undefined) {
            queryBuilder.andWhere('product.salePrice >= :minSalePrice', {
              minSalePrice: filters.minSalePrice,
            });
          }
          if (filters.maxSalePrice !== undefined) {
            queryBuilder.andWhere('product.salePrice <= :maxSalePrice', {
              maxSalePrice: filters.maxSalePrice,
            });
          }
        }
        if (rentalTypes.includes(filters.typecar as Type_rental_both_sale_car)) {
          if (filters.minDailyRate !== undefined) {
            queryBuilder.andWhere('product.dailyRate >= :minDailyRate', {
              minDailyRate: filters.minDailyRate,
            });
          }
          if (filters.maxDailyRate !== undefined) {
            queryBuilder.andWhere('product.dailyRate <= :maxDailyRate', {
              maxDailyRate: filters.maxDailyRate,
            });
          }
        }
        queryBuilder.andWhere('product.typecar = :typecar', {
          typecar: filters.typecar
        });
      }
    }

    // ✅ ORDRE ALEATOIRE - DONNE UNE CHANCE À TOUS LES PRODUITS
    queryBuilder
      .orderBy('RAND()')
      .skip((page - 1) * limit)
      .take(limit);

    const [products, total] = await queryBuilder.getManyAndCount();
    if (includeVars) await this.attachVariations(products);

    return {
      message: await this.i18n.translate('published_products_retrieved', lang),
      data: products,
      total,
    };
  }

  async findProductPublishedByTypeByCompany(
    type?: string,
    companyId?: string,
    shopType?: string,
    fuelType?: FuelType,
    transmission?: Transmission,
    typecar?: Type_rental_both_sale_car,
    minDailyRate?: number,
    maxDailyRate?: number,
    minSalePrice?: number,
    maxSalePrice?: number,
    countryId?: string,
    cityId?: string,
    categoryId?: string,
    page = 1,
    limit = 10,
    lang: string = 'fr',
  ): Promise<{
    message: string;
    data: {
      data: any[];
      total: number;
      page: number;
      limit: number;
    };
  }> {
    const skip = (page - 1) * limit;

    const queryBuilder = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('category.parent', 'parent')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.measure', 'measure')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('product.specificationValues', 'specificationValues')
      .leftJoinAndSelect('specificationValues.specification', 'specification')
      .leftJoinAndSelect('product.attributes', 'attributes')
      // ✅ variations chargées à part (attachVariations) : évite l'explosion cartésienne → OOM
      .where('product.status = :productStatus', {
        productStatus: ProductStatus.PUBLISHED,
      })
      .andWhere('company.status = :companyStatus', {
        companyStatus: 'VALIDATED',
      });

    if (type) {
      queryBuilder.andWhere('company.typeCompany = :type', { type });
    }
    if (companyId) {
      queryBuilder.andWhere('company.id = :companyId', { companyId });
    }
    if (shopType) {
      queryBuilder.andWhere('company.companyActivity = :shopType', {
        shopType,
      });
    }
    if (countryId) {
      queryBuilder.andWhere('company.countryId = :countryId', { countryId });
    }
    if (cityId) {
      queryBuilder.andWhere('company.cityId = :cityId', { cityId });
    }
    if (categoryId) {
      queryBuilder.andWhere('product.categoryId = :categoryId', { categoryId });
    }

    if (fuelType) {
      queryBuilder.andWhere('product.fuelType = :fuelType', { fuelType });
    }
    if (transmission) {
      queryBuilder.andWhere('product.transmission = :transmission', {
        transmission,
      });
    }
    if (typecar) {
      queryBuilder.andWhere('product.typecar = :typecar', { typecar });
    }
    if (minDailyRate !== undefined) {
      queryBuilder.andWhere('product.dailyRate >= :minDailyRate', {
        minDailyRate,
      });
    }
    if (maxDailyRate !== undefined) {
      queryBuilder.andWhere('product.dailyRate <= :maxDailyRate', {
        maxDailyRate,
      });
    }
    if (minSalePrice !== undefined) {
      queryBuilder.andWhere('product.salePrice >= :minSalePrice', {
        minSalePrice,
      });
    }
    if (maxSalePrice !== undefined) {
      queryBuilder.andWhere('product.salePrice <= :maxSalePrice', {
        maxSalePrice,
      });
    }

    // ✅ ORDRE ALEATOIRE - DONNE UNE CHANCE À TOUS LES PRODUITS
    queryBuilder.orderBy('RAND()').skip(skip).take(limit);

    const [products, total] = await Promise.all([
      queryBuilder.getMany(),
      queryBuilder.getCount(),
    ]);
    await this.attachVariations(products);

    if (products.length === 0) {
      return {
        message: await this.i18n.translate('no_products_found', lang),
        data: { data: [], total: 0, page, limit },
      };
    }

    const companyIds = [
      ...new Set(products.map((p) => p.company?.id).filter(Boolean)),
    ];

    let companyStatsMap = new Map();

    if (companyIds.length > 0) {
      const companyProductsStats = await this.productRepo
        .createQueryBuilder('p')
        .select([
          'p.companyId as companyId',
          'COUNT(p.id) as totalProduct',
          'COUNT(DISTINCT p.category_id) as totalCategory',
        ])
        .where('p.companyId IN (:...companyIds)', { companyIds })
        .andWhere('p.status = :status', { status: ProductStatus.PUBLISHED })
        .groupBy('p.companyId')
        .getRawMany();

      const orderStats = await this.orderItemRepo
        .createQueryBuilder('item')
        .innerJoin('item.product', 'product')
        .select([
          'product.companyId as companyId',
          'COUNT(DISTINCT item.orderId) as totalCommande',
        ])
        .where('product.companyId IN (:...companyIds)', { companyIds })
        .groupBy('product.companyId')
        .getRawMany();

      for (const cid of companyIds) {
        const productStat = companyProductsStats.find(
          (p) => p.companyId === cid,
        );
        const orderStat = orderStats.find((o) => o.companyId === cid);

        companyStatsMap.set(cid, {
          totalProduct: Number(productStat?.totalProduct || 0),
          totalCategory: Number(productStat?.totalCategory || 0),
          totalCommande: Number(orderStat?.totalCommande || 0),
        });
      }
    }

    let companyProductsCache = new Map();

    for (const cid of companyIds) {
      if (companyStatsMap.get(cid)?.totalProduct > 0) {
        const fullCompanyProducts = await this.productRepo.find({
          where: { company: { id: cid }, status: ProductStatus.PUBLISHED },
          relations: ['category'],
          take: 100,
        });
        companyProductsCache.set(cid, fullCompanyProducts);
      } else {
        companyProductsCache.set(cid, []);
      }
    }

    const formattedProducts: any[] = [];

    for (const product of products) {
      const companyId = product.company?.id;
      const stats = companyStatsMap.get(companyId) || {
        totalProduct: 0,
        totalCategory: 0,
        totalCommande: 0,
      };

      const companyProductsForStats = companyProductsCache.get(companyId) || [];

      const catMap = new Map();
      companyProductsForStats.forEach((p) => {
        if (p.category) catMap.set(p.category.id, p.category);
      });
      const categoriesForStats = Array.from(catMap.values());

      if (product.company?.userHasCompany) {
        product.company.userHasCompany.forEach((uhc) => {
          if (uhc.user && (uhc.user as any).password) {
            delete (uhc.user as any).password;
          }
        });
      }

      const formattedProduct: any = {
        id: product.id,
        name: product.name || '',
        description: product.description || '',
        price: product.price,
        currency: product.currency ?? 'USD',
        detail_price_original: product.detail_price_original,
        gros_price_original: product.gros_price_original,
        detail: product.detail,
        gros: product.gros,
        type: product.type,
        registrationNumber: product.registrationNumber,
        model: product.model,
        year: product.year,
        typecar: product.typecar,
        dailyRate: product.dailyRate,
        salePrice: product.salePrice,
        fuelType: product.fuelType,
        transmission: product.transmission,
        color: product.color,
        dailyRate_price_original: product.dailyRate_price_original,
        ingredients: product.ingredients,
        quantity: product.quantity,
        min_quantity: product.min_quantity,
        stockAlert: product.stockAlert,
        image: product.image,
        createdAt: product.createdAt,
        updatedAt: product.updatedAt,
        status: product.status,
        companyActivity: product.companyActivity,
        localization: product.localization,
        capacityAdults: product.capacityAdults,
        capacityChildren: product.capacityChildren,
        capacityTotal: product.capacityTotal,
        bedTypes: product.bedTypes,
        category: product.category
          ? {
            id: product.category.id,
            name: product.category.name,
            image: product.category.image,
            slug: product.category.slug,
            type: product.category.type,
            color: product.category.color,
            status: product.category.status,
            deleted: product.category.deleted,
            createdAt: product.category.createdAt,
            updatedAt: product.category.updatedAt,
            parent: product.category.parent
              ? {
                id: product.category.parent.id,
                name: product.category.parent.name,
                image: product.category.parent.image,
                slug: product.category.parent.slug,
                type: product.category.parent.type,
                color: product.category.parent.color,
                status: product.category.parent.status,
                deleted: product.category.parent.deleted,
                createdAt: product.category.parent.createdAt,
                updatedAt: product.category.parent.updatedAt,
              }
              : null,
            children: [],
          }
          : null,
        images:
          product.images?.map((img) => ({
            id: img.id,
            url: img.url,
          })) || [],
        measure: product.measure
          ? {
            id: product.measure.id,
            name: product.measure.name,
            abbreviation: product.measure.abbreviation,
          }
          : null,
        company: product.company
          ? {
            id: product.company.id,
            companyName: product.company.companyName,
            companyAddress: product.company.companyAddress,
            vatNumber: product.company.vatNumber,
            registrationDocumentUrl: product.company.registrationDocumentUrl,
            warehouseLocation: product.company.warehouseLocation,
            banner: product.company.banner,
            logo: product.company.logo,
            status: product.company.status,
            typeCompany: product.company.typeCompany,
            email: product.company.email,
            phone: product.company.phone,
            website: product.company.website,
            companyActivity: product.company.companyActivity,
            delivery_minutes: product.company.delivery_minutes,
            distance_km: product.company.distance_km,
            open_time: product.company.open_time,
            address: product.company.address,
            latitude: product.company.latitude,
            longitude: product.company.longitude,
            taux: product.company.taux,
            localCurrency: product.company.localCurrency,
            countryId: product.company.countryId,
            categoryId: product.company.categoryId,
            cityId: product.company.cityId,
            createdAt: product.company.createdAt,
            country: product.company.country
              ? {
                id: product.company.country.id,
                name: product.company.country.name,
                code: product.company.country.code,
                status: product.company.country.status,
                createdAt: product.company.country.createdAt,
                updatedAt: product.company.country.updatedAt,
              }
              : null,
            city: product.company.city
              ? {
                id: product.company.city.id,
                name: product.company.city.name,
                countryId: product.company.city.countryId,
                status: product.company.city.status,
                createdAt: product.company.city.createdAt,
                updatedAt: product.company.city.updatedAt,
              }
              : null,
            tauxCompanies:
              product.company.tauxCompanies?.map((taux) => ({
                id: taux.id,
                name: taux.name,
                value: taux.value,
                currency: taux.currency,
                isActive: taux.isActive,
                companyId: taux.companyId,
                createdAt: taux.createdAt,
                updatedAt: taux.updatedAt,
              })) || [],
            start: {
              totalProduct: stats.totalProduct,
              totalCategory: stats.totalCategory,
              totalCommande: stats.totalCommande,
            },
            products: companyProductsForStats,
            categories: categoriesForStats,
          }
          : null,
        brand: product.brand,
        specificationValues:
          product.specificationValues?.map((sv) => ({
            id: sv.id,
            value: sv.value,
            specification: sv.specification
              ? {
                id: sv.specification.id,
                label: sv.specification.label,
              }
              : null,
          })) || [],
        attributes: product.attributes || [],
        variations: product.variations || [],
      };

      formattedProducts.push(formattedProduct);
    }

    // ✅ Tri par popularité pour les produits ayant le même score, puis aléatoire
    formattedProducts.sort((a, b) => {
      const commandesA = a.company?.start?.totalCommande || 0;
      const commandesB = b.company?.start?.totalCommande || 0;
      return commandesB - commandesA;
    });

    let message = await this.i18n.translate('published_products_retrieved', lang);
    const filters: string[] = [];

    if (type) filters.push(`type: ${type}`);
    if (fuelType) filters.push(`carburant: ${fuelType}`);
    if (transmission) filters.push(`transmission: ${transmission}`);
    if (typecar) filters.push(`type véhicule: ${typecar}`);
    if (shopType) filters.push(`type boutique: ${shopType}`);

    if (filters.length > 0 && total > 0) {
      message += ` avec filtres: ${filters.join(', ')}`;
    }
    if (total === 0) {
      message = await this.i18n.translate('no_products_found', lang);
      if (filters.length > 0) {
        message += ` avec les filtres: ${filters.join(', ')}`;
      }
    }

    return {
      message,
      data: {
        data: formattedProducts,
        total,
        page,
        limit,
      },
    };
  }

  async findProductPublishedByCategory(
    categoryId?: string,
    brandId?: string,
    shopType?: string,
    fuelType?: FuelType,
    transmission?: Transmission,
    typecar?: Type_rental_both_sale_car,
    year?: string,
    yearStart?: number,
    yearEnd?: number,
    type?: string,
    companyId?: string,
    minDailyRate?: number,
    maxDailyRate?: number,
    minSalePrice?: number,
    maxSalePrice?: number,
    cityId?: string,
    countryId?: string,
    page = 1,
    limit = 10,
    lang: string = 'fr',
  ): Promise<{
    message: string;
    data: { data: any[]; total: number; page: number; limit: number };
  }> {
    const skip = (page - 1) * limit;

    // ============================================================
    // ✅ BUILDER 1 : COUNT (jointures minimales)
    // ============================================================
    const countBuilder = this.productRepo
      .createQueryBuilder('product')
      .leftJoin('product.category', 'category')
      .leftJoin('category.parent', 'categoryParent')
      .leftJoin('category.children', 'categoryChildren')
      .leftJoin('product.company', 'company')
      .leftJoin('company.country', 'country')
      .leftJoin('company.city', 'city')
      .where('product.status = :status', { status: ProductStatus.PUBLISHED });

    // ============================================================
    // ✅ BUILDER 2 : DATA (toutes les jointures)
    // ============================================================
    const dataBuilder = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('category.parent', 'categoryParent')
      .leftJoinAndSelect('category.children', 'categoryChildren')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.measure', 'measure')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies')
      .leftJoinAndSelect('product.specificationValues', 'specificationValues')
      .leftJoinAndSelect('specificationValues.specification', 'specification')
      .leftJoinAndSelect('product.attributes', 'attributes')
      .leftJoinAndSelect('attributes.attribute', 'attribute')
      .leftJoinAndSelect('attributes.values', 'attributeAllowedValues') // ✅ valeurs autorisées du produit
      .leftJoinAndSelect('attributeAllowedValues.attributeValue', 'attributeAllowedValue')
      // ✅ variations chargées à part (attachVariations) : évite l'explosion cartésienne → OOM
      .where('product.status = :status', { status: ProductStatus.PUBLISHED });

    // ============================================================
    // ✅ APPLICATION DES FILTRES SUR LES DEUX BUILDERS
    // ============================================================
    const applyFilters = (qb: typeof countBuilder) => {
      if (brandId) {
        qb.andWhere('product.brand_id = :brandId', { brandId });
      }

      if (companyId) {
        qb.andWhere('product.companyId = :companyId', { companyId });
      }

      if (categoryId) {
        qb.andWhere(
          '(category.id = :categoryId OR categoryParent.id = :categoryId OR categoryChildren.id = :categoryId)',
          { categoryId },
        );
      }

      if (type) {
        qb.andWhere('product.type = :type', { type });
      }

      if (shopType?.trim()) {
        const activities: string[] = [];
        if (shopType === CompanyActivity.WHOLESALER) {
          activities.push(
            CompanyActivity.WHOLESALER,
            CompanyActivity.WHOLESALER_RETAILER,
          );
        }
        if (shopType === CompanyActivity.RETAILER) {
          activities.push(
            CompanyActivity.RETAILER,
            CompanyActivity.WHOLESALER_RETAILER,
          );
        }
        if (shopType === CompanyActivity.WHOLESALER_RETAILER) {
          activities.push(
            CompanyActivity.WHOLESALER,
            CompanyActivity.RETAILER,
            CompanyActivity.WHOLESALER_RETAILER,
          );
        }
        qb.andWhere('product.companyActivity IN (:...activities)', {
          activities,
        });

        if (shopType === CompanyActivity.WHOLESALER) {
          qb.andWhere('product.gros_price_original > 0');
        }
        if (shopType === CompanyActivity.RETAILER) {
          qb.andWhere('product.detail_price_original > 0');
        }
        if (shopType === CompanyActivity.WHOLESALER_RETAILER) {
          qb.andWhere(
            '(product.gros_price_original > 0 OR product.detail_price_original > 0)',
          );
        }
      }

      if (fuelType) {
        qb.andWhere('product.fuelType = :fuelType', { fuelType });
      }
      if (transmission) {
        qb.andWhere('product.transmission = :transmission', {
          transmission,
        });
      }
      if (year) {
        qb.andWhere('product.year = :year', { year });
      }
      if (yearStart !== undefined || yearEnd !== undefined) {
        if (yearStart !== undefined && yearEnd !== undefined) {
          qb.andWhere(
            'CAST(product.year AS UNSIGNED) BETWEEN :yearStart AND :yearEnd',
            { yearStart, yearEnd },
          );
        } else if (yearStart !== undefined) {
          qb.andWhere('CAST(product.year AS UNSIGNED) >= :yearStart', {
            yearStart,
          });
        } else if (yearEnd !== undefined) {
          qb.andWhere('CAST(product.year AS UNSIGNED) <= :yearEnd', {
            yearEnd,
          });
        }
      }

      if (cityId) {
        qb.andWhere('city.id = :cityId', { cityId });
      }

      if (countryId) {
        qb.andWhere('country.id = :countryId', { countryId });
      }

      if (typecar) {
        const normalized = String(typecar)
          .trim()
          .toUpperCase() as Type_rental_both_sale_car;

        const saleTypes: Type_rental_both_sale_car[] = [
          Type_rental_both_sale_car.SALE,
          Type_rental_both_sale_car.BOTH,
        ];
        const rentalTypes: Type_rental_both_sale_car[] = [
          Type_rental_both_sale_car.RENTAL,
          Type_rental_both_sale_car.BOTH,
        ];

        if (saleTypes.includes(normalized)) {
          if (minSalePrice !== undefined) {
            qb.andWhere('product.salePrice >= :minSalePrice', { minSalePrice });
          }
          if (maxSalePrice !== undefined) {
            qb.andWhere('product.salePrice <= :maxSalePrice', { maxSalePrice });
          }
        }
        if (rentalTypes.includes(normalized)) {
          if (minDailyRate !== undefined) {
            qb.andWhere('product.dailyRate >= :minDailyRate', { minDailyRate });
          }
          if (maxDailyRate !== undefined) {
            qb.andWhere('product.dailyRate <= :maxDailyRate', { maxDailyRate });
          }
        }

        let allowedTypes: string[] = [];

        if (normalized === Type_rental_both_sale_car.SALE) {
          allowedTypes = [
            Type_rental_both_sale_car.SALE,
            Type_rental_both_sale_car.BOTH,
          ];
        } else if (normalized === Type_rental_both_sale_car.RENTAL) {
          allowedTypes = [
            Type_rental_both_sale_car.RENTAL,
            Type_rental_both_sale_car.BOTH,
          ];
        } else if (normalized === Type_rental_both_sale_car.BOTH) {
          allowedTypes = [
            Type_rental_both_sale_car.SALE,
            Type_rental_both_sale_car.RENTAL,
            Type_rental_both_sale_car.BOTH,
          ];
        } else {
          allowedTypes = [];
        }

        if (allowedTypes.length === 1) {
          qb.andWhere('product.typecar = :typecar', {
            typecar: allowedTypes[0],
          });
        } else if (allowedTypes.length > 1) {
          qb.andWhere('product.typecar IN (:...typecars)', {
            typecars: allowedTypes,
          });
        }
      }
    };

    applyFilters(countBuilder);
    applyFilters(dataBuilder);

    // ============================================================
    // ✅ COUNT
    // ============================================================
    const totalResult = await countBuilder
      .select('COUNT(DISTINCT product.id)', 'total')
      .getRawOne();
    const total = Number(totalResult?.total || 0);

    if (total === 0) {
      const emptyFilters: string[] = [];
      if (categoryId) emptyFilters.push(`catégorie: ${categoryId}`);
      if (brandId) emptyFilters.push(`marque: ${brandId}`);
      if (type) emptyFilters.push(`type: ${type}`);
      if (shopType) emptyFilters.push(`type boutique: ${shopType}`);
      if (fuelType) emptyFilters.push(`carburant: ${fuelType}`);
      if (transmission) emptyFilters.push(`transmission: ${transmission}`);
      if (typecar) emptyFilters.push(`type véhicule: ${typecar}`);
      if (year) emptyFilters.push(`année: ${year}`);
      if (companyId) emptyFilters.push(`entreprise: ${companyId}`);
      if (cityId) emptyFilters.push(`ville: ${cityId}`);
      if (countryId) emptyFilters.push(`pays: ${countryId}`);

      let emptyMessage = await this.i18n.translate('no_products_found', lang);
      if (emptyFilters.length > 0) {
        emptyMessage += ` avec les filtres: ${emptyFilters.join(', ')}`;
      }

      return {
        message: emptyMessage,
        data: { data: [], total: 0, page, limit },
      };
    }

    // ============================================================
    // ✅ TRI ALÉATOIRE + PAGINATION
    // ============================================================
    const products = await dataBuilder
      .orderBy('RAND()')
      .skip(skip)
      .take(limit)
      .getMany();
    await this.attachVariations(products);

    if (products.length === 0) {
      return {
        message: await this.i18n.translate('no_products_found', lang),
        data: { data: [], total: 0, page, limit },
      };
    }

    const companyIds = [
      ...new Set(products.map((p) => p.company?.id).filter(Boolean)),
    ];

    let companyStatsMap = new Map();

    if (companyIds.length > 0) {
      // ============================================================
      // ✅ OPTIMISATION : requêtes en parallèle
      // ============================================================
      const [companyProductsStats, orderStats] = await Promise.all([
        this.productRepo
          .createQueryBuilder('p')
          .select([
            'p.companyId as companyId',
            'COUNT(p.id) as totalProduct',
            'COUNT(DISTINCT p.category_id) as totalCategory',
          ])
          .where('p.companyId IN (:...companyIds)', { companyIds })
          .andWhere('p.status = :status', { status: ProductStatus.PUBLISHED })
          .groupBy('p.companyId')
          .getRawMany(),

        this.orderItemRepo
          .createQueryBuilder('item')
          .innerJoin('item.product', 'product')
          .select([
            'product.companyId as companyId',
            'COUNT(DISTINCT item.orderId) as totalCommande',
          ])
          .where('product.companyId IN (:...companyIds)', { companyIds })
          .groupBy('product.companyId')
          .getRawMany(),
      ]);

      // ✅ OPTIMISATION : Map lookup au lieu de .find() dans la boucle
      const productStatsMap = new Map<string, any>();
      for (const p of companyProductsStats) {
        productStatsMap.set(p.companyId, p);
      }

      const orderStatsMap = new Map<string, any>();
      for (const o of orderStats) {
        orderStatsMap.set(o.companyId, o);
      }

      for (const cid of companyIds) {
        const productStat = productStatsMap.get(cid);
        const orderStat = orderStatsMap.get(cid);

        companyStatsMap.set(cid, {
          totalProduct: Number(productStat?.totalProduct || 0),
          totalCategory: Number(productStat?.totalCategory || 0),
          totalCommande: Number(orderStat?.totalCommande || 0),
        });
      }
    }

    // ============================================================
    // ✅ OPTIMISATION : charger les products pour chaque company en PARALLÈLE
    // ============================================================
    const companyProductsCache = new Map();

    const companiesToLoad = companyIds.filter(
      (cid) => companyStatsMap.get(cid)?.totalProduct > 0,
    );

    if (companiesToLoad.length > 0) {
      const productsPerCompany = await Promise.all(
        companiesToLoad.map((cid) =>
          this.productRepo
            .find({
              where: {
                company: { id: cid },
                status: ProductStatus.PUBLISHED,
              },
              relations: ['category'],
              take: 50,
            })
            .then((list) => ({ cid, list })),
        ),
      );

      for (const { cid, list } of productsPerCompany) {
        companyProductsCache.set(cid, list);
      }
    }

    // ============================================================
    // ✅ FORMATAGE
    // ============================================================
    const formattedProducts = products.map((product) => {
      const companyId = product.company?.id;
      const stats = companyStatsMap.get(companyId) || {
        totalProduct: 0,
        totalCategory: 0,
        totalCommande: 0,
      };

      const companyProductsForStats = companyProductsCache.get(companyId) || [];

      const catMap = new Map();
      companyProductsForStats.forEach((p) => {
        if (p.category) catMap.set(p.category.id, p.category);
      });

      if (product.company?.userHasCompany) {
        product.company.userHasCompany.forEach((uhc) => {
          if (uhc.user && (uhc.user as any).password) {
            delete (uhc.user as any).password;
          }
        });
      }

      return {
        ...product,
        images:
          product.images?.map((img) => ({ id: img.id, url: img.url })) || [],
        specificationValues:
          product.specificationValues?.map((sv) => ({
            id: sv.id,
            value: sv.value,
            specification: sv.specification
              ? {
                id: sv.specification.id,
                label: sv.specification.label,
              }
              : null,
          })) || [],
        attributes: product.attributes || [],
        variations: product.variations || [],
        company: product.company
          ? {
            ...product.company,
            start: {
              totalProduct: stats.totalProduct,
              totalCategory: stats.totalCategory,
              totalCommande: stats.totalCommande,
            },
            products: companyProductsForStats,
            categories: Array.from(catMap.values()),
          }
          : null,
      };
    });

    let message = await this.i18n.translate('products_by_category', lang);
    const filters: string[] = [];

    if (categoryId) filters.push(`catégorie: ${categoryId}`);
    if (brandId) filters.push(`marque: ${brandId}`);
    if (type) filters.push(`type: ${type}`);
    if (shopType) filters.push(`type boutique: ${shopType}`);
    if (fuelType) filters.push(`carburant: ${fuelType}`);
    if (transmission) filters.push(`transmission: ${transmission}`);
    if (typecar) filters.push(`type véhicule: ${typecar}`);
    if (year) filters.push(`année: ${year}`);
    if (companyId) filters.push(`entreprise: ${companyId}`);
    if (cityId) filters.push(`ville: ${cityId}`);
    if (countryId) filters.push(`pays: ${countryId}`);

    if (filters.length > 0 && total > 0) {
      message += ` (filtres: ${filters.join(', ')})`;
    }

    return {
      message,
      data: {
        data: formattedProducts,
        total,
        page,
        limit,
      },
    };
  }

  async findByActiveCompanyForUser(
    user: UserEntity,
    page = 1,
    limit = 10,
    lang: string = 'fr',
  ): Promise<any> {
    if (!user.activeCompanyId) {
      throw new BadRequestException(await this.i18n.translate('no_active_company', lang));
    }

    const company = await this.companyRepo.findOne({
      where: { id: user.activeCompanyId },
    });

    if (!company) {
      throw new NotFoundException(await this.i18n.translate('company_not_found', lang));
    }

    const skip = (page - 1) * limit;

    const [products, total] = await this.productRepo.findAndCount({
      where: { company: { id: user.activeCompanyId } },
      relations: [
        'category',
        'category.parent',
        'category.children',
        'brand',
        'images',
        'measure',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
      skip,
      take: limit,
      order: { createdAt: 'DESC' },
    });
    await this.attachVariations(products);

    return {
      message: await this.i18n.translate('products_retrieved', lang),
      data: {
        data: products,
        total,
        page,
        limit,
      },
    };
  }

  async groupByType(lang: string = 'fr'): Promise<Record<string, Product[]>> {
    const products = await this.productRepo.find({
      relations: [
        'category',
        'category.parent',
        'category.children',
        'images',
        'brand',
        'measure',
        'company',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
    });
    await this.attachVariations(products);

    const grouped = products.reduce(
      (acc, product) => {
        const type = product.type;
        if (!acc[type]) {
          acc[type] = [];
        }
        acc[type].push(product);
        return acc;
      },
      {} as Record<string, Product[]>,
    );

    return grouped;
  }

  async findAllGroupedByCategory(
    categoryId?: string,
    lang: string = 'fr',
  ): Promise<{
    data: (Omit<CategoryEntity, 'products'> & { products: Product[] })[];
  }> {
    const whereCondition = categoryId ? { category: { id: categoryId } } : {};

    const products = await this.productRepo.find({
      where: whereCondition,
      relations: [
        'category.parent',
        'category.children',
        'images',
        'company',
        'brand',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
    });
    await this.attachVariations(products);

    const grouped = new Map<
      string,
      Omit<CategoryEntity, 'products'> & { products: Product[] }
    >();

    for (const product of products) {
      const category =
        product.category ||
        ({ name: 'Aucune catégorie', id: 'no-category' } as CategoryEntity);
      const categoryKey = product.category?.id || 'no-category';

      if (!grouped.has(categoryKey)) {
        const { products: _, ...categoryWithoutProducts } =
          category as CategoryEntity;
        grouped.set(categoryKey, { ...categoryWithoutProducts, products: [] });
      }

      const cleanProduct = { ...product };
      delete cleanProduct.category;

      grouped.get(categoryKey)!.products.push(cleanProduct);
    }

    const result = Array.from(grouped.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    return { data: result };
  }

  async groupByType_First_Product(lang: string = 'fr'): Promise<Record<string, Product>> {
    const products = await this.productRepo.find({
      relations: [
        'company',
        'category',
        'images',
        'brand',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
      order: { createdAt: 'ASC' },
    });
    await this.attachVariations(products);

    const grouped: Record<string, Product> = {};

    for (const product of products) {
      if (!grouped[product.type]) {
        grouped[product.type] = product;
      }
    }

    return grouped;
  }

  async searchProducts(
    search: string,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Product[] }> {
    if (!searchTokens(search).length) {
      return {
        message: await this.i18n.translate('search_no_results', lang),
        data: [],
      };
    }

    const qb = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('product.specificationValues', 'specificationValues')
      .leftJoinAndSelect('specificationValues.specification', 'specification')
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('product.attributes', 'attributes')
      .leftJoinAndSelect('attributes.attribute', 'attribute')
      .leftJoinAndSelect('attributes.values', 'attributeAllowedValues') // ✅ valeurs autorisées du produit
      .leftJoinAndSelect('attributeAllowedValues.attributeValue', 'attributeAllowedValue')
      // ✅ variations chargées à part (attachVariations) : évite l'explosion cartésienne → OOM
      .where('product.status = :status', { status: ProductStatus.PUBLISHED });

    // ✅ Recherche intelligente (ponctuation ignorée, accents, ordre des mots, pluriel, fautes)
    const { items, tokens } = await smartFind(
      qb.orderBy('product.createdAt', 'DESC'),
      ['product.name', 'product.type', 'product.model', 'product.slug', 'category.name', 'brand.name', 'company.companyName', 'product.description'],
      search,
    );
    await this.attachVariations(items);
    const results = rankBySearch(items, tokens, (p) => p.name, (p) => [p.model, (p as any).brand?.name, (p as any).category?.name]);

    if (results.length === 0) {
      throw new NotFoundException(
        await this.i18n.translate('search_no_results', lang),
      );
    }

    return {
      message: await this.i18n.translate('search_results', lang),
      data: results,
    };
  }

  async updateStatus(
    id: string,
    dto: UpdateProductStatusDto,
    user: UserEntity,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Product }> {
    const product = await this.productRepo.findOne({
      where: { id },
      relations: ['company'],
    });

    if (!product) {
      throw new NotFoundException(await this.i18n.translate('product_not_found', lang));
    }

    if (!user) {
      throw new ForbiddenException(await this.i18n.translate('user_not_authenticated', lang));
    }

    const previousStatus = product.status;
    product.status = dto.status;
    await this.productRepo.save(product);

    const updated = await this.productRepo.findOne({
      where: { id },
      relations: [
        'company',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'category',
        'category.parent',
        'category.children',
        'images',
        'measure',
        'brand',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
    });
    await this.attachVariations(updated ? [updated] : []);
    if (!updated) {
      throw new NotFoundException(await this.i18n.translate('product_not_found', lang));
    }

    // ✅ Validation (passage à PUBLISHED) d'un produit AVEC une vidéo Cloudflare prête
    //    → notification push à TOUS les utilisateurs. Un clic ouvre le produit.
    //    Best effort : n'interrompt jamais la réponse.
    try {
      const justPublished =
        dto.status === ProductStatus.PUBLISHED &&
        previousStatus !== ProductStatus.PUBLISHED;
      const hasReadyCloudflareVideo = (updated.images ?? []).some(
        (m) =>
          m.mediaType === ProductMediaType.VIDEO &&
          !!m.providerUid &&
          m.videoStatus === ProductVideoStatus.READY,
      );
      // ❌ Plus de notification « à tout le monde » : à la validation, on ne notifie
      //    QUE les abonnés de l'entreprise (via la file ci-dessous + le cron du suivi).
      void hasReadyCloudflareVideo; // (gardé pour compat éventuelle, non utilisé ici)

      // 🔔 Entreprises suivies : met le produit en file (dédoublonné). Un cron enverra
      //    une notification groupée (digest) aux abonnés non silencieux. Best effort.
      const companyId = updated.company?.id;
      if (justPublished && companyId) {
        await this.followQueueRepo
          .createQueryBuilder()
          .insert()
          .into(FollowNotifyQueueEntity)
          .values({ productId: updated.id, companyId, kind: 'product', processed: false })
          .orIgnore()
          .execute();
      }
    } catch (e: any) {
      this.logger.warn(`notification publication produit(${id}) ignorée: ${e?.message}`);
    }

    return {
      message: await this.i18n.translate('product_status_updated', lang),
      data: updated,
    };
  }

  async getBestSellingProducts(
    page = 1,
    limit = 5,
    type: string = CompanyType.SHOP,
    lang: string = 'fr',
    countryId?: string,
    cityId?: string,
  ) {
    const offset = (page - 1) * limit;

    // ============================================================
    // PRODUITS LES PLUS VENDUS (uniquement commandes PAYÉES)
    // ✅ On retire le LIMIT pour donner une chance à tous les produits
    // ============================================================
    let query = this.orderItemRepo
      .createQueryBuilder('orderItem')
      .select('orderItem.productId', 'productId')
      .addSelect('SUM(orderItem.quantity)', 'totalSold')
      .leftJoin('orderItem.product', 'product')
      .leftJoin('orderItem.order', 'order')            // ✅ AJOUT
      .leftJoin('product.company', 'company')
      .leftJoin('company.country', 'country')
      .leftJoin('company.city', 'city')
      .where('product.type = :type', { type })
      .andWhere('product.status = :status', { status: ProductStatus.PUBLISHED })
      .andWhere('order.paymentStatus = :paymentStatus', {   // ✅ AJOUT
        paymentStatus: PaymentStatus.PAID,
      });

    if (countryId) {
      query = query.andWhere('country.id = :countryId', { countryId });
    }

    if (cityId) {
      query = query.andWhere('city.id = :cityId', { cityId });
    }

    // ✅ GROUP BY + ORDER BY (sans LIMIT)
    query = query
      .groupBy('orderItem.productId')
      .orderBy('SUM(orderItem.quantity)', 'DESC')
      .addOrderBy('orderItem.productId', 'ASC');

    const results = await query.getRawMany();
    const allProductIds = results.map((r) => r.productId);

    if (allProductIds.length === 0) {
      return {
        message: await this.i18n.translate('no_products_found', lang),
        data: {
          data: [],
          total: 0,
          page,
          limit,
        },
      };
    }

    // ============================================================
    // RÉCUPÉRER LES PRODUITS
    // ============================================================
    const products = await this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.measure', 'measure')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies')
      .leftJoinAndSelect('product.specificationValues', 'specificationValues')
      .leftJoinAndSelect('specificationValues.specification', 'specification')
      .leftJoinAndSelect('product.attributes', 'attributes')
      .leftJoinAndSelect('attributes.attribute', 'attribute')
      .leftJoinAndSelect('attributes.values', 'attributeAllowedValues') // ✅ valeurs autorisées du produit
      .leftJoinAndSelect('attributeAllowedValues.attributeValue', 'attributeAllowedValue')
      // ✅ variations chargées à part (attachVariations) : évite l'explosion cartésienne → OOM
      .where('product.id IN (:...productIds)', { productIds: allProductIds })
      .getMany();
    await this.attachVariations(products);

    // ============================================================
    // MAPPER totalSold (avec Map pour lookup O(1))
    // ============================================================
    const soldMap = new Map<string, number>();
    for (const r of results) {
      soldMap.set(r.productId, Number(r.totalSold || 0));
    }

    let productsWithSales = products.map((p) => ({
      ...p,
      totalSold: soldMap.get(p.id) || 0,
    }));

    // ============================================================
    // MÉLANGE ALÉATOIRE (Fisher-Yates Shuffle)
    // ============================================================
    for (let i = productsWithSales.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [productsWithSales[i], productsWithSales[j]] = [
        productsWithSales[j],
        productsWithSales[i],
      ];
    }

    // ============================================================
    // PAGINATION APRÈS SHUFFLE
    // ============================================================
    const totalCount = productsWithSales.length;
    const paginatedProducts = productsWithSales.slice(
      offset,
      offset + limit,
    );

    // ============================================================
    // RESPONSE
    // ============================================================
    return {
      message: await this.i18n.translate('best_selling_products', lang),
      data: {
        data: paginatedProducts,
        total: totalCount,
        page,
        limit,
      },
    };
  }

  async getRestaurantProductsByDay(
    day?: string,
    lang: string = 'fr',
    filters?: {
      categoryId?: string;
      brandId?: string;
      companyId?: string;
      cityId?: string;
      countryId?: string;
      minPrice?: number;
      maxPrice?: number;
      search?: string;
      page?: number;
      limit?: number;
      includeSpecifications?: boolean;
      includeVariations?: boolean;
      type?: string;
    }
  ): Promise<{
    message: string;
    data: {
      data: (Product & { day: string; position: number })[];
      total: number;
      page: number;
      limit: number;
    };
    day?: string;
  }> {
    const page = Math.max(filters?.page || 1, 1);
    const limit = Math.min(filters?.limit || 20, 100);
    const includeSpecs = filters?.includeSpecifications !== false;
    const includeVars = filters?.includeVariations !== false;

    const daysOfWeek = [
      { key: 'monday', label: 'Lundi', order: 1 },
      { key: 'tuesday', label: 'Mardi', order: 2 },
      { key: 'wednesday', label: 'Mercredi', order: 3 },
      { key: 'thursday', label: 'Jeudi', order: 4 },
      { key: 'friday', label: 'Vendredi', order: 5 },
      { key: 'saturday', label: 'Samedi', order: 6 },
      { key: 'sunday', label: 'Dimanche', order: 7 },
    ];

    const queryBuilder = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('category.parent', 'categoryParent')
      .leftJoinAndSelect('category.children', 'categoryChildren')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.measure', 'measure')
      .andWhere('product.status = :status', { status: ProductStatus.PUBLISHED })
      .andWhere('company.status = :companyStatus', {
        companyStatus: CompanyStatus.VALIDATED,
      });

    if (filters?.type) {
      queryBuilder.andWhere('product.type = :filterType', {
        filterType: filters.type,
      });
    } else if (day) {
      queryBuilder.andWhere('product.type = :defaultType', {
        defaultType: CompanyType.RESTAURANT,
      });
    }

    if (includeSpecs) {
      queryBuilder
        .leftJoinAndSelect('product.specificationValues', 'specificationValues')
        .leftJoinAndSelect('specificationValues.specification', 'specification');
    }

    // ✅ includeVars : variations chargées à part après la requête (attachVariations)

    if (filters) {
      if (filters.categoryId) {
        queryBuilder.andWhere(
          '(category.id = :categoryId OR categoryParent.id = :categoryId OR categoryChildren.id = :categoryId)',
          { categoryId: filters.categoryId },
        );
      }
      if (filters.brandId) {
        queryBuilder.andWhere('product.brand_id = :brandId', {
          brandId: filters.brandId,
        });
      }
      if (filters.companyId) {
        queryBuilder.andWhere('product.companyId = :companyId', {
          companyId: filters.companyId,
        });
      }
      if (filters.countryId) {
        queryBuilder.andWhere('company.countryId = :countryId', {
          countryId: filters.countryId,
        });
      }
      if (filters.cityId) {
        queryBuilder.andWhere('company.cityId = :cityId', {
          cityId: filters.cityId,
        });
      }
      if (filters.minPrice !== undefined) {
        queryBuilder.andWhere('product.price >= :minPrice', {
          minPrice: filters.minPrice,
        });
      }
      if (filters.maxPrice !== undefined) {
        queryBuilder.andWhere('product.price <= :maxPrice', {
          maxPrice: filters.maxPrice,
        });
      }
      if (filters.search && filters.search.trim() !== '') {
        queryBuilder.andWhere('LOWER(product.name) LIKE :search', {
          search: `%${filters.search.toLowerCase().trim()}%`,
        });
      }
    }

    queryBuilder.orderBy('product.createdAt', 'DESC');

    const products = await queryBuilder.getMany();
    if (includeVars) await this.attachVariations(products);

    // ============================================================
    // ✅ OPTIMISATION : Tri unique (au lieu de 7 fois)
    //    1. Trier UNE SEULE FOIS par prix décroissant
    //    2. Shuffler pour chaque jour sur cette liste triée
    //    → Comportement identique à l'original
    //    → ~7× plus rapide sur la partie tri
    // ============================================================
    const sortedProducts = [...products];
    sortedProducts.sort((a, b) => (b.price || 0) - (a.price || 0));

    // ✅ Shuffle basé sur cette liste TRIÉE (une seule fois)
    const rotateProducts = (dayIndex: number): Product[] => {
      if (sortedProducts.length === 0) return [];

      const today = new Date();
      const dateSeed =
        today.getFullYear() * 10000 +
        (today.getMonth() + 1) * 100 +
        today.getDate();
      const seed = dateSeed + dayIndex;

      // ✅ On part de la liste DÉJÀ TRIÉE
      const shuffled = [...sortedProducts];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const pseudoRandom = (seed * 9301 + 49297) % 233280;
        const j = pseudoRandom % (i + 1);
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }

      return shuffled;
    };

    const seenProductIds = new Set<string>();

    if (day) {
      const dayKey = day.toLowerCase();
      const dayIndex = daysOfWeek.findIndex((d) => d.key === dayKey);

      if (dayIndex === -1) {
        throw new BadRequestException(
          await this.i18n.translate('invalid_day', lang, {
            day: day,
            available: daysOfWeek.map((d) => d.key).join(', '),
          }),
        );
      }

      const rotatedProducts = rotateProducts(dayIndex);
      const start = (page - 1) * limit;
      const paginatedProducts = rotatedProducts.slice(start, start + limit);

      const dataWithDay = paginatedProducts.map((product, index) => ({
        ...product,
        day: dayKey,
        position: start + index + 1,
      }));

      return {
        message: await this.i18n.translate('restaurant_products_by_day', lang, {
          day: daysOfWeek[dayIndex].label,
        }),
        data: {
          data: dataWithDay,
          total: rotatedProducts.length,
          page: page,
          limit: limit,
        },
        day: dayKey,
      };
    }

    // ✅ On garde la boucle de 7 shuffles
    //    (mais le TRI n'est fait qu'une seule fois)
    const allRotatedProducts: {
      product: Product;
      day: string;
      dayIndex: number;
    }[] = [];

    for (let i = 0; i < daysOfWeek.length; i++) {
      const day = daysOfWeek[i];
      const rotated = rotateProducts(i);   // ← utilise sortedProducts déjà trié

      rotated.forEach((product) => {
        if (!seenProductIds.has(product.id)) {
          seenProductIds.add(product.id);
          allRotatedProducts.push({
            product,
            day: day.key,
            dayIndex: i,
          });
        }
      });
    }

    const totalCount = allRotatedProducts.length;
    const start = (page - 1) * limit;
    const paginatedAll = allRotatedProducts.slice(start, start + limit);

    const dataWithDay = paginatedAll.map((item, index) => ({
      ...item.product,
      day: item.day,
      position: start + index + 1,
    }));

    return {
      message: await this.i18n.translate('restaurant_products_all_days', lang),
      data: {
        data: dataWithDay,
        total: totalCount,
        page: page,
        limit: limit,
      },
    };
  }

  async addToWishlist(user: UserEntity, dto: CreateWishlistDto, lang: string = 'fr') {
    if (!user || !user.id) {
      throw new BadRequestException(await this.i18n.translate('user_not_authenticated', lang));
    }

    if (!dto.productId) {
      throw new BadRequestException(await this.i18n.translate('product_id_required', lang));
    }

    const product = await this.productRepo.findOne({
      where: { id: dto.productId },
      relations: [
        'company',
        'category',
        'measure',
        'images',
        'brand',
        'company.tauxCompanies',
        'company.country',
        'company.city',
        'specificationValues',
        'specificationValues.specification',
        'attributes',
        'attributes.attribute',
          'attributes.values',
          'attributes.values.attributeValue',
      ],
    });
    await this.attachVariations(product ? [product] : []);

    if (!product) throw new NotFoundException(await this.i18n.translate('product_not_found', lang));

    const existing = await this.wishlistRepo.findOne({
      where: { user: { id: user.id }, product: { id: product.id } },
    });

    if (existing) {
      await this.wishlistRepo.remove(existing);
      return {
        message: await this.i18n.translate('wishlist_removed', lang),
        data: null,
      };
    }

    const wishlistItem = this.wishlistRepo.create({
      user,
      product,
      deleted: false,
      status: true,
      shopType: dto.shopType,
    });

    await this.wishlistRepo.save(wishlistItem);

    return {
      message: await this.i18n.translate('wishlist_added', lang),
      data: product,
    };
  }

  async getUserWishlist(user: UserEntity, lang: string = 'fr') {
    if (!user?.id) {
      throw new BadRequestException(await this.i18n.translate('user_not_authenticated', lang));
    }

    const wishlistItems = await this.wishlistRepo.find({
      where: {
        user: { id: user.id },
        deleted: false,
        status: true,
      },
      relations: [
        'user',
        'product',
        'product.images',
        'product.category',
        'product.measure',
        'product.brand',
        'product.company',
        'product.company.tauxCompanies',
        'product.company.country',
        'product.company.city',
        'product.specificationValues',
        'product.specificationValues.specification',
        'product.attributes',
        'product.attributes.attribute',
        'product.variations',
        'product.variations.image',
        'product.variations.attributeValues',
        'product.variations.attributeValues.attribute',
      ],
      order: { createdAt: 'DESC' },
    });

    return {
      message: await this.i18n.translate('wishlist_retrieved', lang),
      count: wishlistItems.length,
      data: wishlistItems.map((item) => ({
        id: item.id,
        createdAt: item.createdAt,
        shopType: item.shopType,
        product: {
          ...item.product,
        },
      })),
    };
  }

  async removeFromWishlist(user: UserEntity, productId: string, lang: string = 'fr') {
    const item = await this.wishlistRepo.findOne({
      where: {
        user: { id: user.id },
        product: { id: productId },
        deleted: false,
      },
    });

    if (!item) {
      throw new NotFoundException(await this.i18n.translate('wishlist_removed', lang));
    }

    item.deleted = true;
    item.status = false;
    await this.wishlistRepo.save(item);

    return {
      message: await this.i18n.translate('wishlist_removed', lang),
      data: null,
    };
  }

  // ============================================================
  // ✅ RECHERCHE GLOBALE — chargement du détail par petites requêtes séparées
  //    (joindre toutes les listes d'un coup multipliait les lignes : 65 s et 330 Mo pour « chemise »)
  // ============================================================
  private readonly searchCache = new Map<string, { at: number; value: any }>();

  private searchCacheGet(key: string): any | null {
    const hit = this.searchCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > SEARCH_CACHE_TTL_MS) {
      this.searchCache.delete(key);
      return null;
    }
    return hit.value;
  }

  private searchCachePut(key: string, value: any) {
    if (this.searchCache.size >= SEARCH_CACHE_MAX) {
      const oldest = this.searchCache.keys().next().value;
      if (oldest !== undefined) this.searchCache.delete(oldest);
    }
    this.searchCache.set(key, { at: Date.now(), value });
  }

  /** Taux ACTIF de chaque entreprise (au lieu de tout l'historique) : companyId → [taux] */
  private async loadActiveTaux(companyIds: string[]): Promise<Map<string, any[]>> {
    const map = new Map<string, any[]>();
    const ids = Array.from(new Set(companyIds.filter(Boolean)));
    if (!ids.length) return map;
    const rows = await this.companyRepo
      .createQueryBuilder('company')
      .select(['company.id'])
      .leftJoinAndSelect('company.tauxCompanies', 'tauxCompanies', 'tauxCompanies.isActive = 1')
      .where('company.id IN (:...ids)', { ids })
      .getMany();
    for (const c of rows) map.set(c.id, (c as any).tauxCompanies ?? []);
    return map;
  }

  /** Charge une liste liée (images, attributs…) pour des produits, en une requête, et la recopie sur chaque produit */
  private async attachProductList(products: Product[], ids: string[], prop: string, joins: [string, string][]) {
    const qb = this.productRepo.createQueryBuilder('p').select(['p.id']);
    for (const [path, alias] of joins) qb.leftJoinAndSelect(path, alias);
    const rows = await qb.where('p.id IN (:...ids)', { ids }).getMany();
    const byId = new Map<string, any>(rows.map((r) => [r.id, r] as [string, any]));
    for (const p of products) (p as any)[prop] = byId.get(p.id)?.[prop] ?? [];
  }

  private async loadSearchProductDetails(products: Product[]): Promise<void> {
    if (!products.length) return;
    const ids = products.map((p) => p.id);
    await Promise.all([
      this.attachProductList(products, ids, 'images', [['p.images', 'images']]),
      this.attachProductList(products, ids, 'specificationValues', [
        ['p.specificationValues', 'specificationValues'],
        ['specificationValues.specification', 'specification'],
      ]),
      this.attachProductList(products, ids, 'attributes', [
        ['p.attributes', 'attributes'],
        ['attributes.attribute', 'attribute'],
        ['attributes.values', 'attributeAllowedValues'],
        ['attributeAllowedValues.attributeValue', 'attributeAllowedValue'],
      ]),
    ]);
    // ✅ Variations NON envoyées dans les résultats de recherche (jusqu'à 80 tailles x couleurs par produit :
    //    c'était l'essentiel du poids de la réponse). La fiche produit (/products/one/...) les charge.
    //    Le champ reste présent (tableau vide) pour ne pas casser l'appli.
    for (const p of products) (p as any).variations = [];
    const taux = await this.loadActiveTaux(products.map((p) => (p as any).company?.id));
    for (const p of products) {
      const c = (p as any).company;
      if (c) c.tauxCompanies = taux.get(c.id) ?? [];
    }
  }

  /** Charge une liste liée pour des entreprises, en une requête par liste */
  private async attachCompanyList(companies: CompanyEntity[], ids: string[], prop: string, joins: [string, string][]) {
    const qb = this.companyRepo.createQueryBuilder('c').select(['c.id']);
    for (const [path, alias] of joins) qb.leftJoinAndSelect(path, alias);
    const rows = await qb.where('c.id IN (:...ids)', { ids }).getMany();
    const byId = new Map<string, any>(rows.map((r) => [r.id, r] as [string, any]));
    for (const c of companies) (c as any)[prop] = byId.get(c.id)?.[prop] ?? [];
  }

  private async loadSearchCompanyDetails(companies: CompanyEntity[]): Promise<void> {
    if (!companies.length) return;
    const ids = Array.from(new Set(companies.map((c) => c.id)));

    // Produits : les plus récents seulement (au lieu de TOUS les produits de chaque boutique)
    const recent: { id: string }[] = await this.productRepo.query(
      'SELECT t.id FROM (SELECT p.id, ROW_NUMBER() OVER (PARTITION BY p.companyId ORDER BY p.createdAt DESC) AS rn ' +
        'FROM products p WHERE p.companyId IN (?)) t WHERE t.rn <= ?',
      [ids, SEARCH_PRODUCTS_PER_COMPANY],
    );
    const productIds = recent.map((r) => r.id);
    const productsByCompany = new Map<string, Product[]>();
    if (productIds.length) {
      const prods = await this.productRepo
        .createQueryBuilder('product')
        .leftJoinAndSelect('product.brand', 'brand')
        .leftJoin('product.company', 'pc')
        .addSelect(['pc.id'])
        .where('product.id IN (:...productIds)', { productIds })
        .orderBy('product.createdAt', 'DESC')
        .getMany();
      for (const pr of prods) {
        const cid = (pr as any).company?.id;
        if (!cid) continue;
        delete (pr as any).company;
        const arr = productsByCompany.get(cid);
        if (arr) arr.push(pr);
        else productsByCompany.set(cid, [pr]);
      }
    }

    await Promise.all([
      this.attachCompanyList(companies, ids, 'userHasCompany', [['c.userHasCompany', 'userHasCompany']]),
      this.attachCompanyList(companies, ids, 'measures', [['c.measures', 'measures']]),
      this.attachCompanyList(companies, ids, 'services', [['c.services', 'services']]),
      this.attachCompanyList(companies, ids, 'rooms', [['c.rooms', 'rooms']]),
    ]);
    const taux = await this.loadActiveTaux(ids);
    for (const c of companies) {
      (c as any).products = productsByCompany.get(c.id) ?? [];
      (c as any).tauxCompanies = taux.get(c.id) ?? [];
    }
  }

  private async loadSearchServiceDetails(services: Service[]): Promise<void> {
    if (!services.length) return;
    const ids = services.map((s) => s.id);
    const rows = await this.serviceRepo
      .createQueryBuilder('s')
      .select(['s.id'])
      .leftJoinAndSelect('s.prestataires', 'prestataires')
      .leftJoinAndSelect('prestataires.prestataire', 'prestataire')
      .where('s.id IN (:...ids)', { ids })
      .getMany();
    const byId = new Map<string, any>(rows.map((r) => [r.id, r] as [string, any]));
    for (const sv of services) (sv as any).prestataires = byId.get(sv.id)?.prestataires ?? [];
    const taux = await this.loadActiveTaux(services.map((sv) => (sv as any).company?.id));
    for (const sv of services) {
      const c = (sv as any).company;
      if (c) c.tauxCompanies = taux.get(c.id) ?? [];
    }
  }

  async search(
    keyword?: string,
    type?: CompanyType,
    lang: string = 'fr',
    countryId?: string,
    cityId?: string,
    openNow = false, // ✅ seulement les entreprises ouvertes maintenant (annonces sans entreprise : gardées)
    page?: number,   // ✅ optionnel : page de résultats (1 par défaut)
    limit?: number,  // ✅ optionnel : nombre de produits par page (60 par défaut, 100 max)
  ) {
    if (!keyword || keyword.trim() === '') {
      return {
        data: {
          [CompanyType.RESTAURANT]: [],
          [CompanyType.GROCERY]: [],
          [CompanyType.SHOP]: [],
          [CompanyType.SERVICE]: [],
          [CompanyType.CAR]: [],
          PRODUCT: [],
          SERVICE_LIST: [],
          HOTEL_LIST: [],
        },
      };
    }

    // ✅ Recherche intelligente : ponctuation ignorée (« mol! » = « mol »), sans accents,
    //    mots dans n'importe quel ordre, pluriel toléré, fautes de frappe en dernier recours
    const cleanKeyword = cleanSearchInput(keyword).toLowerCase();
    const words = searchTokens(keyword);
    if (!words.length) {
      return {
        message: await this.i18n.translate('no_search_results', lang),
        data: {
          [CompanyType.RESTAURANT]: [],
          [CompanyType.GROCERY]: [],
          [CompanyType.SHOP]: [],
          [CompanyType.SERVICE]: [],
          [CompanyType.CAR]: [],
          PRODUCT: [],
          SERVICE_LIST: [],
          HOTEL_LIST: [],
        },
        meta: { keyword: cleanKeyword, words, total: 0, companies: 0, products: 0, classifieds: 0, services: 0 },
      };
    }

    // ✅ Pagination (optionnelle) et cache court : une même recherche répétée répond tout de suite
    const pageNum = Math.max(1, Math.floor(Number(page) || 1));
    const productLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || SEARCH_PRODUCT_LIMIT)));
    const cacheKey = JSON.stringify([cleanKeyword, type || '', countryId || '', cityId || '', openNow, pageNum, productLimit, lang]);
    const cached = this.searchCacheGet(cacheKey);
    if (cached) return cached;

    this.logger.log(`🔍 Recherche: "${cleanKeyword}" - ${words.length} mot(s) - page ${pageNum}`);

    // ============================================================
    // ✅ RECHERCHE DES ENTREPRISES
    //    1) candidats : entreprise + pays + ville seulement (aucune liste jointe → requête légère)
    //    2) détail (produits récents, services, chambres...) chargé seulement pour la page renvoyée
    // ============================================================
    const companyQuery = this.companyRepo
      .createQueryBuilder('company')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .where('company.status = :validatedStatus', { validatedStatus: CompanyStatus.VALIDATED });
    if (countryId) companyQuery.andWhere('country.id = :countryId', { countryId });
    if (cityId) companyQuery.andWhere('city.id = :cityId', { cityId });
    if (type) companyQuery.andWhere('company.typeCompany = :type', { type });

    const companyCols = ['company.companyName', 'company.address', 'company.companyAddress', 'country.name', 'city.name'];
    const { items: foundCompanies } = await smartFind(
      companyQuery.orderBy('company.createdAt', 'DESC').limit(SEARCH_CANDIDATES),
      companyCols,
      keyword,
    );
    const rankedCompanies = rankBySearch(
      openNow ? foundCompanies.filter((c) => c.isOpenNow === true) : foundCompanies,
      words,
      (c) => c.companyName,
      (c) => [c.city?.name, c.country?.name],
    );
    const companyCandidates = rankedCompanies.length;
    const companies = rankedCompanies.slice((pageNum - 1) * SEARCH_COMPANY_LIMIT, pageNum * SEARCH_COMPANY_LIMIT);

    // ============================================================
    // ✅ RECHERCHE DES PRODUITS
    //    ✅ les annonces (listingType = CLASSIFIED, sans entreprise) sont incluses — company = null, ville = adCity
    //    1) candidats : produit + relations « une seule valeur » (entreprise, catégorie, marque, ville...)
    //    2) images, caractéristiques, attributs, variations : chargés à part pour la page seulement
    // ============================================================
    const productQuery = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company') // ✅ LEFT : une annonce n'a pas d'entreprise
      .leftJoin('product.adCity', 'adCity') // ✅ ville de l'annonce
      .addSelect(['adCity.id', 'adCity.name', 'adCity.countryId'])
      .leftJoin('product.owner', 'owner') // ✅ auteur de l'annonce
      .addSelect(['owner.id', 'owner.fullName', 'owner.image'])
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .leftJoinAndSelect('product.category', 'category') // ✅ LEFT : un produit sans catégorie n'est plus exclu
      .leftJoinAndSelect('category.parent', 'parentCategory')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('product.measure', 'measure')
      .where('product.status = :productStatus', { productStatus: ProductStatus.PUBLISHED })
      // ✅ produit d'une entreprise validée OU annonce en ligne (non expirée)
      .andWhere(
        `(
          (product.listingType = :productListing AND company.status = :companyStatus)
          OR (
            product.listingType = :classifiedListing
            AND product.adStatus = :adActive
            AND product.adDeleted = 0
            AND (product.adExpiresAt IS NULL OR product.adExpiresAt > :adNow)
          )
        )`,
        {
          productListing: ListingType.PRODUCT,
          companyStatus: CompanyStatus.VALIDATED,
          classifiedListing: ListingType.CLASSIFIED,
          adActive: ClassifiedStatus.ACTIVE,
          adNow: new Date(),
        },
      );

    // ✅ pays / ville : ceux de l'entreprise, ou ceux de l'annonce
    if (countryId) {
      productQuery.andWhere('(country.id = :countryId OR adCity.countryId = :countryId)', { countryId });
    }
    if (cityId) {
      productQuery.andWhere('(city.id = :cityId OR product.adCityId = :cityId)', { cityId });
    }
    if (type) {
      // ✅ un produit sans type prend le type de son entreprise
      productQuery.andWhere(
        `(product.type = :type OR ((product.type IS NULL OR product.type = '') AND company.typeCompany = :type))`,
        { type },
      );
    } else {
      // ✅ recherche générale : SHOP / CAR / RESTAURANT (type vide = type de l'entreprise) + toutes les annonces
      productQuery.andWhere(
        `(product.type IN (:...productTypes) OR ((product.type IS NULL OR product.type = '') AND company.typeCompany IN (:...productTypes)) OR product.listingType = :classifiedListing)`,
        { productTypes: [CompanyType.SHOP, CompanyType.CAR, CompanyType.RESTAURANT], classifiedListing: ListingType.CLASSIFIED },
      );
    }

    const productCols = [
      'product.name',
      'product.description',
      'product.slug',
      'product.model',
      'parentCategory.name',
      'company.companyName',
      'category.name',
      'brand.name',
      'country.name',
      'city.name',
      'adCity.name',
    ];
    const { items: foundProducts } = await smartFind(
      productQuery.orderBy('product.createdAt', 'DESC').limit(SEARCH_CANDIDATES),
      productCols,
      keyword,
    );
    const rankedProducts = rankBySearch(
      openNow ? foundProducts.filter((p) => !p.company || (p.company as any).isOpenNow === true) : foundProducts,
      words,
      (p) => p.name,
      (p) => [p.model, (p as any).brand?.name, (p as any).category?.name, (p as any).company?.companyName],
    );
    const productCandidates = rankedProducts.length;
    const products = rankedProducts.slice((pageNum - 1) * productLimit, pageNum * productLimit);
    await this.loadSearchProductDetails(products);

    // ============================================================
    // ✅ Un RESTAURANT apparaît aussi quand un de ses PLATS correspond à la recherche
    // ============================================================
    if (!type || type === CompanyType.RESTAURANT) {
      const known = new Set(companies.map((c) => c.id));
      const restaurantIds = [
        ...new Set(
          products
            .map((p) => (p as any).company)
            .filter((c: any) => c?.id && c.typeCompany === CompanyType.RESTAURANT && !known.has(c.id))
            .map((c: any) => c.id as string),
        ),
      ].slice(0, SEARCH_COMPANY_LIMIT);
      if (restaurantIds.length) {
        const extraRestaurants = await this.companyRepo
          .createQueryBuilder('company')
          .leftJoinAndSelect('company.country', 'country')
          .leftJoinAndSelect('company.city', 'city')
          .where('company.id IN (:...restaurantIds)', { restaurantIds })
          .andWhere('company.status = :validatedStatus', { validatedStatus: CompanyStatus.VALIDATED })
          .getMany();
        // Même ordre que les plats trouvés (le plus pertinent d'abord), filtre « ouvert maintenant » respecté
        const byId = new Map<string, CompanyEntity>(extraRestaurants.map((c) => [c.id, c] as [string, CompanyEntity]));
        for (const id of restaurantIds) {
          const c = byId.get(id);
          if (c && (!openNow || c.isOpenNow === true)) companies.push(c);
        }
      }
    }
    await this.loadSearchCompanyDetails(companies);

    // ============================================================
    // ✅ RECHERCHE DES SERVICES
    // ============================================================
    const serviceQuery = this.serviceRepo
      .createQueryBuilder('service')
      .innerJoinAndSelect('service.company', 'company')
      .leftJoinAndSelect('company.country', 'country')
      .leftJoinAndSelect('company.city', 'city')
      .innerJoinAndSelect('service.category', 'category')
      .leftJoinAndSelect('category.parent', 'parentCategory')
      .leftJoinAndSelect('service.measure', 'measure')
      .where('company.status = :companyStatus', { companyStatus: CompanyStatus.VALIDATED });
    if (countryId) serviceQuery.andWhere('country.id = :countryId', { countryId });
    if (cityId) serviceQuery.andWhere('city.id = :cityId', { cityId });
    if (type) serviceQuery.andWhere('company.typeCompany = :type', { type });

    const serviceCols = ['service.name', 'service.description', 'category.name', 'parentCategory.name', 'company.companyName', 'country.name', 'city.name'];
    const { items: foundServices } = await smartFind(
      serviceQuery.orderBy('service.createdAt', 'DESC').limit(SEARCH_CANDIDATES),
      serviceCols,
      keyword,
    );
    const rankedServices = rankBySearch(
      openNow ? foundServices.filter((sv) => (sv as any).company?.isOpenNow === true) : foundServices,
      words,
      (sv) => sv.name,
      (sv) => [(sv as any).category?.name, (sv as any).company?.companyName],
    );
    const serviceCandidates = rankedServices.length;
    const services = rankedServices.slice((pageNum - 1) * SEARCH_SERVICE_LIMIT, pageNum * SEARCH_SERVICE_LIMIT);
    await this.loadSearchServiceDetails(services);

    // ============================================================
    // ✅ GROUPEMENT DES RÉSULTATS
    // ============================================================

    // ============================================================
    // ✅ FAVOR ADS : sponsorisés choisis parmi les résultats qui correspondent déjà à la recherche
    //    (page 1 seulement, au plus 2 produits et 1 boutique, marqués sponsored: true + adCampaignId)
    // ============================================================
    let sponsoredProducts: any[] = [];
    let sponsoredCompanies: any[] = [];
    if (pageNum === 1 && this.adsServing) {
      try {
        const adCtx = { cityId: cityId || null, countryId: countryId || null, words };
        const sp = await this.adsServing.pickSponsoredProducts(
          rankedProducts.filter((p) => p.listingType === ListingType.PRODUCT),
          adCtx,
        );
        if (sp.length) {
          const extra = sp.map((x) => x.item).filter((p) => !products.includes(p));
          if (extra.length) await this.loadSearchProductDetails(extra);
          sponsoredProducts = sp.map((x) => ({ ...x.item, sponsored: true, adCampaignId: x.campaignId }));
        }
        const sc = await this.adsServing.pickSponsoredCompanies(rankedCompanies, adCtx);
        if (sc.length) {
          const extraC = sc.map((x) => x.item).filter((c) => !companies.includes(c));
          if (extraC.length) await this.loadSearchCompanyDetails(extraC);
          sponsoredCompanies = sc.map((x) => ({ ...x.item, sponsored: true, adCampaignId: x.campaignId }));
        }
      } catch (e: any) {
        this.logger.warn(`Publicités ignorées dans la recherche : ${e?.message}`);
      }
    }

    const groupedResults: Record<string, any> = {
      [CompanyType.RESTAURANT]: [],
      [CompanyType.GROCERY]: [],
      [CompanyType.SHOP]: [],
      [CompanyType.SERVICE]: [],
      [CompanyType.CAR]: [],
      PRODUCT: [],
      SERVICE_LIST: [],
      HOTEL_LIST: [],
      SPONSORED_PRODUCTS: sponsoredProducts, // ✅ Favor Ads
      SPONSORED_COMPANIES: sponsoredCompanies, // ✅ Favor Ads
    };

    for (const company of companies) {
      if (groupedResults[company.typeCompany]) {
        groupedResults[company.typeCompany].push(company);
      }
      if (company.typeCompany === CompanyType.HOTEL) {
        groupedResults.HOTEL_LIST.push(company);
      }
    }

    let classifiedsCount = 0;
    for (const prod of products) {
      // ✅ annonce : numéro masqué si l'annonceur l'a choisi, champs internes retirés
      if (prod.listingType === ListingType.CLASSIFIED) {
        classifiedsCount++;
        const {
          adRejectionReason,
          adReviewedById,
          adPendingDays,
          adPendingFeatured,
          adReminderSent,
          ...publicAd
        } = prod as any;
        if (!prod.adShowPhone) {
          publicAd.adContactPhone = null;
          publicAd.adWhatsapp = null;
        }
        publicAd.isFeatured = !!prod.adFeaturedUntil && new Date(prod.adFeaturedUntil) > new Date();
        groupedResults.PRODUCT.push(publicAd);
        continue;
      }
      groupedResults.PRODUCT.push(prod);
    }

    for (const serv of services) {
      groupedResults.SERVICE_LIST.push(serv);
    }

    const totalResults = companies.length + products.length + services.length;
    this.logger.log(`✅ Résultats: ${companies.length} entreprises, ${products.length} produits, ${services.length} services`);

    const response = {
      message:
        totalResults === 0
          ? await this.i18n.translate('no_search_results', lang)
          : await this.i18n.translate('search_results', lang),
      data: groupedResults,
      meta: {
        keyword: cleanKeyword,
        words: words,
        total: totalResults,
        companies: companies.length,
        products: products.length,
        classifieds: classifiedsCount, // ✅ dont annonces (incluses dans products)
        sponsored: sponsoredProducts.length + sponsoredCompanies.length, // ✅ Favor Ads
        services: services.length,
        page: pageNum,
        limit: productLimit,
        hasMore: productCandidates > pageNum * productLimit || companyCandidates > pageNum * SEARCH_COMPANY_LIMIT || serviceCandidates > pageNum * SEARCH_SERVICE_LIMIT,
      },
    };
    this.searchCachePut(cacheKey, response);
    return response;
  }

  async createBrand(
    createBrandDto: CreateBrandDto,
    file: Express.Multer.File,
    lang: string = 'fr',
  ): Promise<{ message: string; data?: Brand }> {
    const { name, type, status } = createBrandDto;

    if (!file) {
      throw new BadRequestException(await this.i18n.translate('image_required', lang));
    }

    const existingBrand = await this.brandRepository.findOne({
      where: { name },
    });
    if (existingBrand) {
      return {
        message: await this.i18n.translate('brand_already_exists', lang, { name }),
      };
    }

    const slug = slugify(name, { lower: true, strict: true });

    const uploadedFile = await this.filesService.uploadFile(
      file,
      'brand',
      'avatar',
    );
    const imageUrl = uploadedFile.data;

    const brand = this.brandRepository.create({
      name,
      type,
      status: status ?? true,
      image: imageUrl,
      slug,
    });

    const savedBrand = await this.brandRepository.save(brand);

    return {
      message: await this.i18n.translate('brand_created', lang),
      data: savedBrand,
    };
  }

  async updateBrand(
    id: string,
    updateBrandDto: UpdateBrandDto,
    file?: Express.Multer.File,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Brand }> {
    const brand = await this.brandRepository.findOne({ where: { id } });
    if (!brand) {
      throw new NotFoundException(await this.i18n.translate('brand_not_found', lang));
    }

    if (file) {
      if (brand.image) {
        try {
          const oldFilename = brand.image.split('/').pop()!;
          await this.filesService.deleteFile('brand', oldFilename);
        } catch (err) {
          this.logger.warn('Impossible de supprimer l’ancienne image:', err);
        }
      }

      const uploadedFile = await this.filesService.uploadFile(
        file,
        'brand',
        'avatar',
      );
      updateBrandDto.image = uploadedFile.data;
    }

    if (updateBrandDto.name && updateBrandDto.name !== brand.name) {
      const existingBrand = await this.brandRepository.findOne({
        where: { name: updateBrandDto.name },
      });
      if (existingBrand && existingBrand.id !== id) {
        throw new ConflictException(await this.i18n.translate('brand_already_exists', lang, { name: updateBrandDto.name }));
      }
    }

    Object.assign(brand, updateBrandDto);

    const updatedBrand = await this.brandRepository.save(brand);

    return {
      message: await this.i18n.translate('brand_updated', lang),
      data: updatedBrand,
    };
  }

  async findAllBrand(
    type?: string,
    lang: string = 'fr',
  ): Promise<{ message: string; data: Brand[] }> {
    const whereCondition = type ? { type } : {};

    const brands = await this.brandRepository.find({
      where: whereCondition,
      order: { createdAt: 'DESC' },
    });

    return {
      message: await this.i18n.translate('brands_retrieved', lang),
      data: brands,
    };
  }

  async findOneBrand(id: string, lang: string = 'fr'): Promise<{ message: string; data: Brand }> {
    const brand = await this.brandRepository.findOne({ where: { id } });
    if (!brand) {
      throw new NotFoundException(await this.i18n.translate('brand_not_found', lang));
    }

    return {
      message: await this.i18n.translate('brand_retrieved', lang),
      data: brand,
    };
  }

  async deleteProductFiles(
    fileUrls: string | string[],
    lang: string = 'fr',
  ): Promise<{ message: string }> {
    if (!fileUrls || (Array.isArray(fileUrls) && fileUrls.length === 0)) {
      throw new BadRequestException(await this.i18n.translate('image_required', lang));
    }

    const filesToDelete = Array.isArray(fileUrls) ? fileUrls : [fileUrls];

    const products = await this.productRepo.find({
      where: filesToDelete.map((url) => ({ image: url })),
    });

    const images = await this.imageRepository.find({
      where: filesToDelete.map((url) => ({ url })),
    });

    if (products.length === 0 && images.length === 0) {
      return {
        message: await this.i18n.translate('images_deleted', lang),
      };
    }

    if (products.length > 0) {
      const productNames = products.map((p) => p.name || p.id).join(', ');
      throw new BadRequestException(
        await this.i18n.translate('image_used_as_main', lang, { productNames }),
      );
    }

    for (const img of images) {
      try {
        // ✅ Supprime local ET distant (vidéo Cloudflare via UID stocké ou extrait de l'URL).
        await this.deleteMediaEverywhere(img);
        await this.imageRepository.remove(img);
      } catch (error) {
        throw new BadRequestException(
          await this.i18n.translate('image_deletion_error', lang, { url: img.url, error: error.message }),
        );
      }
    }

    return {
      message: await this.i18n.translate('images_deleted', lang),
    };
  }

  async updateProductImage(
    productId: string,
    imageUrl: string,
    lang: string = 'fr',
  ): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id: productId },
    });
    if (!product) {
      throw new NotFoundException(await this.i18n.translate('product_not_found', lang));
    }

    if (product.image === imageUrl) {
      return product;
    }

    await this.productRepo
      .createQueryBuilder()
      .update(Product)
      .set({ image: imageUrl })
      .where('id = :id', { id: product.id })
      .execute();

    const updatedProduct = await this.productRepo.findOne({
      where: { id: product.id },
    });
    if (!updatedProduct) {
      throw new NotFoundException(await this.i18n.translate('product_not_found', lang));
    }

    return updatedProduct;
  }

  async processAndUploadImage(file: Express.Multer.File, lang: string = 'fr'): Promise<string> {
    if (!file) {
      throw new BadRequestException(await this.i18n.translate('image_required', lang));
    }

    const uploadedFile = await this.filesService.uploadFile(
      file,
      'product-preview',
      'product',
    );

    return uploadedFile.data;
  }

  async searchByImage(
    file: Express.Multer.File,
    page: number = 1,
    limit: number = 20,
    minScore: number = 60,
    lang: string = 'fr',
  ): Promise<{
    message: string;
    data: PaginatedResponseDto<Product & { similarity: number }>;
  }> {
    // ============================================================
    // 1. Vérification du fichier
    // ============================================================
    if (!file) {
      throw new BadRequestException(
        await this.i18n.translate('image_required', lang),
      );
    }

    // ============================================================
    // 2. Lire le buffer
    // ============================================================
    let buffer: Buffer;
    if (file.buffer) {
      buffer = file.buffer;
    } else if (file.path) {
      buffer = await fs.readFile(file.path);
    } else {
      throw new BadRequestException(
        await this.i18n.translate('invalid_file', lang),
      );
    }

    // ============================================================
    // 3. Calculer la signature de l'image query
    // ============================================================
    let querySig: ImageSignature;
    try {
      querySig = await computeImageSignature(buffer);
    } catch (err) {
      this.logger.error(`Signature error: ${err.message}`);
      throw new BadRequestException(
        await this.i18n.translate('invalid_image', lang),
      );
    }

    this.logger.log(
      `🔍 Image search → phash=${querySig.phash} dhash=${querySig.dhash}`,
    );

    // ============================================================
    // 4. Récupérer les produits publiés avec signature
    //    + leurs images secondaires avec signature
    // ============================================================
    const products = await this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndSelect('product.company', 'company')
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndSelect('product.brand', 'brand')
      .leftJoinAndSelect('product.images', 'images')
      .leftJoinAndSelect('product.measure', 'measure')
      .where('product.status = :status', { status: ProductStatus.PUBLISHED })
      .andWhere(
        // ✅ Au moins une signature quelque part (produit OU image)
        `(
        product.imageHashPhash IS NOT NULL
        OR images.imageHashPhash IS NOT NULL
      )`,
      )
      .getMany();

    // ============================================================
    // 5. Scorer chaque produit en prenant le MEILLEUR score
    //    entre son image principale et ses images secondaires
    // ============================================================
    const scored = products
      .map((product) => {
        let bestSimilarity = 0;

        // ---------- 5.1 Signature principale (Product) ----------
        if (
          product.imageHashPhash &&
          product.imageHashDhash &&
          product.imageHashAhash
        ) {
          try {
            const mainSig: ImageSignature = {
              phash: product.imageHashPhash,
              dhash: product.imageHashDhash,
              ahash: product.imageHashAhash,
              histogram: product.imageColorHistogram
                ? JSON.parse(product.imageColorHistogram)
                : [],
            };
            const score = computeSimilarityScore(querySig, mainSig);
            if (score > bestSimilarity) bestSimilarity = score;
          } catch (err) {
            this.logger.warn(
              `Parse error for product ${product.id}: ${err.message}`,
            );
          }
        }

        // ---------- 5.2 Signatures secondaires (ImageProductEntity) ----------
        if (Array.isArray(product.images)) {
          for (const img of product.images) {
            const imgAny = img as any;
            if (
              !imgAny.imageHashPhash ||
              !imgAny.imageHashDhash ||
              !imgAny.imageHashAhash
            ) {
              continue;
            }

            try {
              const imgSig: ImageSignature = {
                phash: imgAny.imageHashPhash,
                dhash: imgAny.imageHashDhash,
                ahash: imgAny.imageHashAhash,
                histogram: imgAny.imageColorHistogram
                  ? JSON.parse(imgAny.imageColorHistogram)
                  : [],
              };
              const score = computeSimilarityScore(querySig, imgSig);
              if (score > bestSimilarity) bestSimilarity = score;
            } catch (err) {
              this.logger.warn(
                `Parse error for image ${imgAny.id} of product ${product.id}: ${err.message}`,
              );
            }
          }
        }

        return { product, similarity: bestSimilarity };
      })
      .filter((item) => item.similarity >= minScore)
      .sort((a, b) => b.similarity - a.similarity);

    // ============================================================
    // 6. Pagination
    // ============================================================
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(Math.max(1, Number(limit) || 20), 100);
    const total = scored.length;
    const skip = (safePage - 1) * safeLimit;
    const paginatedItems = scored.slice(skip, skip + safeLimit);

    // ============================================================
    // 7. Mapper pour exposer similarity
    // ============================================================
    const dataWithSimilarity = paginatedItems.map((s) => ({
      ...s.product,
      similarity: s.similarity,
    }));

    // ============================================================
    // 8. Réponse
    // ============================================================
    const paginatedData = new PaginatedResponseDto(
      dataWithSimilarity,
      total,
      safePage,
      safeLimit,
    );

    return {
      message:
        total > 0
          ? await this.i18n.translate('similar_products_found', lang, {
            count: total,
          })
          : await this.i18n.translate('no_similar_products', lang),
      data: paginatedData,
    };
  }
  // ============================================================
  // 🔧 BACKFILL SIGNATURES
  // ============================================================
  /**
   * Remplit les signatures manquantes pour les produits existants.
   * Traite par batch pour éviter les timeouts sur de grosses bases.
   *
   * @param batchSize Nombre de produits à traiter par appel (default: 3000)
   * @param skip      Nombre de produits à ignorer (pagination, default: 0)
   */
  async backfillSignatures(
    batchSize: number = 3000,
    skip: number = 0,
    lang: string = 'fr',
  ): Promise<{
    message: string;
    data: {
      processed: number;
      updated: number;
      skipped: number;
      errors: number;
      total: number;
      nextSkip: number | null;
      hasMore: boolean;
    };
  }> {
    // 1. Compter le total de produits
    const total = await this.productRepo.count();

    // 2. Récupérer le batch de produits sans signature
    const products = await this.productRepo.find({
      skip,
      take: batchSize,
      order: { createdAt: 'ASC' },
    });

    if (products.length === 0) {
      return {
        message: await this.i18n.translate('product.backfill_no_more', lang),
        data: {
          processed: 0,
          updated: 0,
          skipped: 0,
          errors: 0,
          total,
          nextSkip: null,
          hasMore: false,
        },
      };
    }

    let updated = 0;
    let skipped = 0;
    let errors = 0;

    // 3. Traiter chaque produit
    for (const product of products) {
      try {
        // ⚠️ Adapter selon votre logique de signature
        // Exemple : signature = hash(name + price + companyId)
        const signature = this.generateSignature(product);

        if (!signature) {
          skipped++;
          continue;
        }

        // Vérifier si la signature existe déjà
        if ((product as any).signature === signature) {
          skipped++;
          continue;
        }

        // Mettre à jour
        await this.productRepo.update(product.id, {
          signature,
        } as any);

        updated++;
      } catch (error) {
        console.error(`❌ [backfillSignatures] Produit ${product.id}:`, error.message);
        errors++;
      }
    }

    // 4. Calculer si on continue
    const nextSkip = skip + batchSize;
    const hasMore = nextSkip < total;

    return {
      message: await this.i18n.translate('product.backfill_signatures_success', lang, {
        processed: products.length,
        updated,
        total,
      }),
      data: {
        processed: products.length,
        updated,
        skipped,
        errors,
        total,
        nextSkip: hasMore ? nextSkip : null,
        hasMore,
      },
    };
  }

  // ============================================================
  // 🔧 BACKFILL IMAGE ENTITIES
  // ============================================================
  /**
   * Remplit les entités `ImageProductEntity` manquantes pour les produits
   * qui ont une ou plusieurs URLs d'images dans leur colonne JSON `images`
   * ou dans `image`, mais qui n'ont pas d'entité `ImageProductEntity` liée.
   *
   * @param batchSize Nombre de produits à traiter par appel (default: 2000)
   * @param skip      Nombre de produits à ignorer (pagination, default: 0)
   */
  async backfillImageEntities(
    batchSize: number = 2000,
    skip: number = 0,
    lang: string = 'fr',
  ): Promise<{
    message: string;
    data: {
      processed: number;
      created: number;
      skipped: number;
      errors: number;
      total: number;
      nextSkip: number | null;
      hasMore: boolean;
    };
  }> {
    // 1. Compter le total
    const total = await this.productRepo.count();

    // 2. Charger le batch avec la relation images (entités)
    const products = await this.productRepo.find({
      skip,
      take: batchSize,
      order: { createdAt: 'ASC' },
      relations: ['images'],
    });

    if (products.length === 0) {
      return {
        message: await this.i18n.translate('product.backfill_no_more', lang),
        data: {
          processed: 0,
          created: 0,
          skipped: 0,
          errors: 0,
          total,
          nextSkip: null,
          hasMore: false,
        },
      };
    }

    let created = 0;
    let skipped = 0;
    let errors = 0;

    // 3. Traiter chaque produit
    for (const product of products) {
      try {
        // Récupérer les URLs d'images
        const rawImages = (product as any).images;

        // ⚠️ Cas 1 : les images sont déjà des entités liées
        if (Array.isArray(rawImages) && rawImages.length > 0 && rawImages[0]?.url) {
          skipped++;
          continue;
        }

        // ⚠️ Cas 2 : les images sont dans une colonne JSON / string séparée par virgules
        // Adapter selon votre structure
        let imageUrls: string[] = [];

        // Si `product.image` contient une URL unique
        if ((product as any).image && typeof (product as any).image === 'string') {
          imageUrls.push((product as any).image);
        }

        // Si `product.imagesUrl` ou similaire contient un JSON / tableau
        const imagesField = (product as any).imagesUrl || (product as any).imageUrls;
        if (imagesField) {
          if (typeof imagesField === 'string') {
            try {
              const parsed = JSON.parse(imagesField);
              if (Array.isArray(parsed)) {
                imageUrls.push(...parsed.filter((u) => typeof u === 'string'));
              } else if (typeof parsed === 'string') {
                imageUrls.push(parsed);
              }
            } catch {
              // Sinon, split par virgule
              imageUrls.push(
                ...imagesField
                  .split(',')
                  .map((u: string) => u.trim())
                  .filter((u: string) => u.length > 0),
              );
            }
          } else if (Array.isArray(imagesField)) {
            imageUrls.push(...imagesField.filter((u) => typeof u === 'string'));
          }
        }

        // Dédupliquer
        imageUrls = [...new Set(imageUrls)];

        if (imageUrls.length === 0) {
          skipped++;
          continue;
        }

        // Créer les entités ImageProductEntity
        for (const url of imageUrls) {
          try {
            const imageEntity = this.imageRepository.create({
              url,
              product: { id: product.id } as any,
            } as any);

            await this.imageRepository.save(imageEntity);
            created++;
          } catch (err) {
            console.error(
              `❌ [backfillImageEntities] URL "${url}" du produit ${product.id}:`,
              err.message,
            );
            errors++;
          }
        }
      } catch (error) {
        console.error(
          `❌ [backfillImageEntities] Produit ${product.id}:`,
          error.message,
        );
        errors++;
      }
    }

    // 4. Pagination
    const nextSkip = skip + batchSize;
    const hasMore = nextSkip < total;

    return {
      message: await this.i18n.translate('product.backfill_images_success', lang, {
        processed: products.length,
        created,
        total,
      }),
      data: {
        processed: products.length,
        created,
        skipped,
        errors,
        total,
        nextSkip: hasMore ? nextSkip : null,
        hasMore,
      },
    };
  }
}
