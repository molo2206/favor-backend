import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { Cron } from '@nestjs/schedule';
import { Repository, DataSource, In } from 'typeorm';
import { promises as fsp, createWriteStream } from 'fs';

import { FilesService } from '../files/files.service';
import { ImageProductEntity } from '../products/entities/imageProduct.entity';
import { ProductVideoLikeEntity } from './entities/product-video-like.entity';
import { ProductVideoCommentEntity } from './entities/product-video-comment.entity';
import { ProductVideoCommentLikeEntity } from './entities/product-video-comment-like.entity';
import { ProductVideoViewEntity } from './entities/product-video-view.entity';
import { Product } from '../products/entities/product.entity';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { UserEntity } from '../users/entities/user.entity';

import {
  ProductMediaType,
  ProductVideoStatus,
  ProductVideoVisibility,
} from './enum/product-video.enum';
import { VIDEO_PROVIDER_TOKEN } from './providers/video-provider.token';
import { VideoProvider, ProviderVideoStatus } from './providers/video-provider.interface';

@Injectable()
export class ProductVideoService {
  private readonly logger = new Logger('ProductVideoService');

  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    // Les vidéos (fichiers) sont des lignes mediaType=VIDEO de image_product_entity.
    @InjectRepository(ImageProductEntity)
    private readonly mediaRepo: Repository<ImageProductEntity>,
    @InjectRepository(ProductVideoLikeEntity)
    private readonly likeRepo: Repository<ProductVideoLikeEntity>,
    @InjectRepository(ProductVideoCommentEntity)
    private readonly commentRepo: Repository<ProductVideoCommentEntity>,
    @InjectRepository(ProductVideoCommentLikeEntity)
    private readonly commentLikeRepo: Repository<ProductVideoCommentLikeEntity>,
    @InjectRepository(ProductVideoViewEntity)
    private readonly viewRepo: Repository<ProductVideoViewEntity>,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly http: HttpService,
    private readonly files: FilesService,
    @Inject(VIDEO_PROVIDER_TOKEN) private readonly provider: VideoProvider,
  ) {}

  // ============================================================
  // Helpers config
  // ============================================================
  private get maxDuration(): number {
    return Number(this.config.get('VIDEO_MAX_DURATION_SECONDS') ?? 180) || 180;
  }
  private get feedPageSize(): number {
    return Number(this.config.get('VIDEO_FEED_PAGE_SIZE') ?? 10) || 10;
  }
  private get defaultVisibility(): ProductVideoVisibility {
    const v = String(this.config.get('VIDEO_DEFAULT_VISIBILITY') ?? 'PUBLIC').toUpperCase();
    return (ProductVideoVisibility as any)[v] ?? ProductVideoVisibility.PUBLIC;
  }
  private get allowedOrigins(): string[] {
    return String(this.config.get('VIDEO_ALLOWED_ORIGINS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private isProductOwner(user: UserEntity, product: Product): boolean {
    if (!user) return false;
    if ((user as any).role === 'SUPER_ADMIN') return true;
    if (product.ownerId && product.ownerId === user.id) return true;
    const companyId = (product as any).company?.id ?? null;
    if (companyId && (user as any).activeCompanyId === companyId) return true;
    return false;
  }

  private async loadProduct(productId: string, withCompany = false): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id: productId },
      relations: withCompany ? ['company'] : [],
    });
    if (!product) throw new NotFoundException('Produit introuvable.');
    return product;
  }

  /** Vidéo (fichier) d'un produit, si elle existe. */
  private async getProductVideo(productId: string): Promise<ImageProductEntity | null> {
    return this.mediaRepo.findOne({
      where: { product: { id: productId } as any, mediaType: ProductMediaType.VIDEO },
    });
  }

  // ============================================================
  // 1) UPLOAD VIDÉO — route séparée (ne ralentit pas la création produit)
  // ============================================================
  async createDirectUpload(
    user: UserEntity,
    opts: { productId?: string; caption?: string; visibility?: ProductVideoVisibility; fileSizeBytes?: number },
  ): Promise<{
    videoId: number | null;
    providerUid: string;
    uploadUrl: string;
    expiresAt?: string;
    hlsUrl: string | null;
    dashUrl: string | null;
    thumbnailUrl: string | null;
    playerUrl: string | null;
  }> {
    let companyId: string | null = (user as any).activeCompanyId ?? null;
    let productId: string | null = null;

    if (opts.productId) {
      const product = await this.loadProduct(opts.productId, true);
      if (!this.isProductOwner(user, product)) {
        throw new ForbiddenException("Ce produit n'est pas le vôtre.");
      }
      companyId = (product as any).company?.id ?? companyId;
      productId = opts.productId;

      const existing = await this.getProductVideo(opts.productId);
      if (existing && existing.videoStatus !== ProductVideoStatus.FAILED) {
        throw new BadRequestException('Ce produit a déjà une vidéo.');
      }
    }

    const direct = await this.provider.createDirectUpload({
      maxDurationSeconds: this.maxDuration,
      allowedOrigins: this.allowedOrigins.length ? this.allowedOrigins : undefined,
      creatorId: user.id,
      meta: { ownerUserId: user.id, productId: opts.productId || '' },
      fileSizeBytes: opts.fileSizeBytes, // > 0 → endpoint TUS résumable
      // Filigrane vidéo (profil Cloudflare) si configuré.
      watermarkUid: this.config.get<string>('CLOUDFLARE_STREAM_WATERMARK_UID') || undefined,
    });

    // On persiste la ligne vidéo seulement si le produit existe déjà.
    let videoId: number | null = null;
    if (productId) {
      const u = this.videoUrls(direct.providerUid);
      const video = this.mediaRepo.create({
        url: u.thumbnailUrl || '',
        mediaType: ProductMediaType.VIDEO,
        provider: this.provider.name,
        providerUid: direct.providerUid,
        videoStatus: ProductVideoStatus.UPLOADING,
        hlsUrl: u.hlsUrl,
        dashUrl: u.dashUrl,
        thumbnailUrl: u.thumbnailUrl,
        playerUrl: u.playerUrl,
        caption: opts.caption ?? null,
        visibility: opts.visibility ?? this.defaultVisibility,
        ownerUserId: user.id,
        companyId,
        product: { id: productId } as any,
      } as any) as unknown as ImageProductEntity;
      const saved = (await this.mediaRepo.save(video)) as ImageProductEntity;
      videoId = saved.id;
    }

    const urls = this.videoUrls(direct.providerUid);
    return {
      videoId,
      providerUid: direct.providerUid,
      uploadUrl: direct.uploadUrl,
      expiresAt: direct.expiresAt,
      ...urls,
    };
  }

  /**
   * ✅ Supprime une vidéo chez le fournisseur (Cloudflare Stream) à partir de son uid.
   *    Best effort : n'échoue jamais (le provider log en cas d'erreur).
   */
  async deleteVideoFromProvider(providerUid?: string | null): Promise<void> {
    if (!providerUid) return;
    try {
      await this.provider.deleteVideo(providerUid);
    } catch {
      /* best effort */
    }
  }

  /** URLs de lecture déterministes à partir de l'uid (disponibles avant même l'encodage). */
  private videoUrls(uid: string) {
    return {
      hlsUrl: this.provider.buildHlsUrl(uid) || null,
      dashUrl: this.provider.buildDashUrl(uid) || null,
      thumbnailUrl: this.provider.buildThumbnailUrl(uid) || null,
      playerUrl: this.provider.buildPlayerUrl(uid) || null,
    };
  }

  private applyStatus(video: ImageProductEntity, s: ProviderVideoStatus) {
    if (s.ready) {
      video.videoStatus = ProductVideoStatus.READY;
      video.hlsUrl = s.hlsUrl ?? video.hlsUrl;
      video.dashUrl = s.dashUrl ?? video.dashUrl;
      video.thumbnailUrl = s.thumbnailUrl ?? video.thumbnailUrl;
      video.playerUrl = s.playerUrl ?? video.playerUrl;
      video.duration = s.duration ?? video.duration;
      video.width = s.width ?? video.width;
      video.height = s.height ?? video.height;
      video.failureReason = null;
      video.url = video.thumbnailUrl || video.hlsUrl || video.url || '';
    } else if (s.failed) {
      video.videoStatus = ProductVideoStatus.FAILED;
      video.failureReason = s.failureReason ?? 'Encodage échoué.';
    } else if (video.videoStatus === ProductVideoStatus.UPLOADING) {
      video.videoStatus = ProductVideoStatus.PROCESSING;
    }
  }

  // ============================================================
  // 2) WEBHOOK Cloudflare
  // ============================================================
  async handleWebhook(rawBody: Buffer, payload: any, signatureHeader?: string): Promise<void> {
    if (!this.provider.verifyWebhookSignature(rawBody, signatureHeader)) {
      throw new ForbiddenException('Signature webhook invalide.');
    }
    const status = this.provider.parseWebhook(payload);
    if (!status?.providerUid) return;

    const video = await this.mediaRepo.findOne({
      where: { providerUid: status.providerUid, mediaType: ProductMediaType.VIDEO },
    });
    if (!video) {
      this.logger.warn(`Webhook: vidéo introuvable pour uid=${status.providerUid}`);
      return;
    }
    this.applyStatus(video, status);
    await this.mediaRepo.save(video);
  }

  /** Resynchronise le statut de la vidéo d'un produit depuis Cloudflare. */
  async refreshStatus(productId: string): Promise<ImageProductEntity | null> {
    const video = await this.getProductVideo(productId);
    if (!video) return null;
    if (video.providerUid && video.videoStatus !== ProductVideoStatus.READY) {
      const s = await this.provider.getStatus(video.providerUid);
      this.applyStatus(video, s);
      await this.mediaRepo.save(video);
    }
    return video;
  }

  /**
   * ✅ Filet de sécurité : si le webhook Cloudflare n'est pas reçu (secret non
   * configuré, appel manqué…), les vidéos restent bloquées en PROCESSING/UPLOADING
   * et n'apparaissent jamais dans le feed. Toutes les 2 minutes, on interroge
   * Cloudflare pour ces vidéos non finalisées et on met à jour leur statut
   * (→ READY quand l'encodage est terminé, → FAILED en cas d'échec).
   */
  // Toutes les 2 minutes (chaîne cron brute : indépendante de la version de @nestjs/schedule)
  @Cron('0 */2 * * * *')
  async reconcileProcessingVideos(): Promise<void> {
    try {
      const pending = await this.mediaRepo.find({
        where: [
          {
            mediaType: ProductMediaType.VIDEO,
            videoStatus: ProductVideoStatus.PROCESSING,
          },
          {
            mediaType: ProductMediaType.VIDEO,
            videoStatus: ProductVideoStatus.UPLOADING,
          },
        ],
        take: 50,
      });
      if (!pending.length) return;

      for (const video of pending) {
        if (!video.providerUid) continue;
        try {
          const before = video.videoStatus;
          const s = await this.provider.getStatus(video.providerUid);
          this.applyStatus(video, s);
          if (video.videoStatus !== before) {
            await this.mediaRepo.save(video);
            this.logger.log(
              `reconcile: vidéo ${video.id} ${before} → ${video.videoStatus}`,
            );
          }
        } catch (e) {
          this.logger.warn(
            `reconcile: échec sync vidéo ${video.id}: ${String((e as Error)?.message || e)}`,
          );
        }
      }
    } catch (e) {
      this.logger.warn(
        `reconcileProcessingVideos: ${String((e as Error)?.message || e)}`,
      );
    }
  }

  // ============================================================
  // 3) RATTACHEMENT de la vidéo à un produit (appelé à la création produit)
  // ============================================================
  async attachToProduct(params: {
    productId: string;
    companyId?: string | null;
    ownerUserId?: string | null;
    videoId?: number;
    videoUid?: string;
    caption?: string | null;
  }): Promise<ImageProductEntity | null> {
    const { productId, videoId, videoUid, ownerUserId } = params;
    if (!videoId && !videoUid) return null;

    let video = await this.mediaRepo.findOne({
      where: (videoId
        ? { id: videoId, mediaType: ProductMediaType.VIDEO }
        : { providerUid: videoUid, mediaType: ProductMediaType.VIDEO }) as any,
      relations: ['product'],
    });

    // Upload avant produit : la ligne n'existe pas encore → on la crée et on
    // resynchronise le statut (le webhook a pu arriver avant le produit).
    if (!video && videoUid) {
      const u = this.videoUrls(videoUid);
      video = this.mediaRepo.create({
        url: u.thumbnailUrl || '',
        mediaType: ProductMediaType.VIDEO,
        provider: this.provider.name,
        providerUid: videoUid,
        videoStatus: ProductVideoStatus.PROCESSING,
        hlsUrl: u.hlsUrl,
        dashUrl: u.dashUrl,
        thumbnailUrl: u.thumbnailUrl,
        playerUrl: u.playerUrl,
        visibility: this.defaultVisibility,
        caption: params.caption ?? null,
        product: { id: productId } as any,
        companyId: params.companyId ?? null,
        ownerUserId: ownerUserId ?? null,
      } as any) as unknown as ImageProductEntity;
      try {
        const s = await this.provider.getStatus(videoUid);
        this.applyStatus(video, s);
      } catch {
        /* resynchro ultérieure via webhook/route de statut */
      }
      return this.mediaRepo.save(video);
    }

    if (!video) {
      this.logger.warn(`attachToProduct: vidéo introuvable (id=${videoId}, uid=${videoUid})`);
      return null;
    }

    // 🔒 Sécurité : on ne rattache que SA propre vidéo, et pas une vidéo déjà
    //    rattachée à un autre produit (un vendeur ne peut pas voler la vidéo d'un autre).
    if (video.ownerUserId && ownerUserId && video.ownerUserId !== ownerUserId) {
      this.logger.warn(`attachToProduct refusé: vidéo ${video.id} appartient à un autre utilisateur.`);
      return null;
    }
    const currentProductId = (video as any).product?.id ?? null;
    if (currentProductId && currentProductId !== productId) {
      this.logger.warn(`attachToProduct refusé: vidéo ${video.id} déjà rattachée au produit ${currentProductId}.`);
      return null;
    }

    (video as any).product = { id: productId } as any;
    if (params.companyId !== undefined) video.companyId = params.companyId;
    if (params.ownerUserId !== undefined) video.ownerUserId = params.ownerUserId;
    if (params.caption != null && !video.caption) video.caption = params.caption;
    return this.mediaRepo.save(video);
  }

  // ============================================================
  // 4) FEED + détail (produits ayant une vidéo prête)
  // ============================================================
  /**
   * Graine du mélange du fil. Fournie par le client → stable sur toute la session.
   * Sinon dérivée de l'utilisateur + une tranche de 2 h (le fil se renouvelle dans le temps).
   */
  private resolveFeedSeed(seed: number | undefined, user: UserEntity | null): number {
    if (typeof seed === 'number' && Number.isFinite(seed)) {
      return (Math.abs(Math.trunc(seed)) % 2147483647) || 1;
    }
    const uid = user?.id ? String(user.id) : 'anon';
    let h = 0;
    for (let i = 0; i < uid.length; i++) {
      h = (h * 31 + uid.charCodeAt(i)) | 0;
    }
    const bucket = Math.floor(Date.now() / (2 * 60 * 60 * 1000)); // change toutes les 2 h
    return (Math.abs((h ^ (bucket * 2654435761)) | 0) % 2147483647) || 1;
  }

  async feed(
    user: UserEntity | null,
    page = 1,
    limit?: number,
    type?: CompanyType,
    seed?: number,
    countryId?: string,
  ) {
    const take = Math.min(limit || this.feedPageSize, 50);
    const skip = (Math.max(1, page) - 1) * take;

    // 🎯 Ordre « façon TikTok » : mélange pseudo-aléatoire STABLE (pas du récent → ancien).
    //    - seed fourni par le client (une fois par session) → même ordre sur toutes les pages ;
    //    - sinon on dérive une graine stable (utilisateur + tranche horaire) : le fil se
    //      renouvelle au fil des heures sans casser la pagination d'une même session.
    const seedInt = this.resolveFeedSeed(seed, user);

    // On part des vidéos prêtes, on joint le produit + son entreprise (vendeur),
    // et on ne garde que les produits VISIBLES (ni en attente, ni rejetés, ni supprimés).
    const qb = this.mediaRepo
      .createQueryBuilder('v')
      .innerJoinAndSelect('v.product', 'product')
      .leftJoinAndSelect('product.company', 'company')
      .where('v.mediaType = :vid', { vid: ProductMediaType.VIDEO })
      .andWhere('v.videoStatus = :ready', { ready: ProductVideoStatus.READY })
      .andWhere('v.visibility = :vis', { vis: ProductVideoVisibility.PUBLIC })
      .andWhere('product.status IN (:...statuses)', { statuses: ['PUBLISHED', 'AVAILABLE'] })
      .andWhere('(product.adDeleted IS NULL OR product.adDeleted = 0)')
      // 🎯 Mélange déterministe : RAND(seed) donne un ordre varié mais REPRODUCTIBLE
      //    pour une même graine → pagination cohérente (pas de doublons entre les pages).
      .orderBy(`RAND(${seedInt})`)
      .offset(skip)
      .limit(take);

    // ✅ Filtre par type d'entreprise (onglets Boutique / Restaurant / Marché).
    //    On se base sur product.type, et sur le type de l'entreprise (company.typeCompany)
    //    quand le produit n'a pas de type. Ajouté avant getManyAndCount → total cohérent.
    if (type) {
      qb.andWhere(
        '(product.type = :ptype OR (product.type IS NULL AND company.typeCompany = :ptype))',
        { ptype: type },
      );
    }

    // 🌍 Filtre par PAYS : même logique que les produits (company.countryId).
    if (countryId) {
      qb.andWhere('company.countryId = :countryId', { countryId });
    }

    const [rows, total] = await qb.getManyAndCount();
    const productIds = rows.map((v) => v.product?.id).filter(Boolean) as string[];
    const likedSet = await this.likedProductIds(productIds, user);
    const imagesMap = await this.loadProductImagesMap(productIds);
    const data = rows.map((v) =>
      this.shapePost(v.product, v, likedSet, user, imagesMap.get(v.product?.id) ?? []),
    );
    return { data, total, page: Math.max(1, page), limit: take };
  }

  async getOne(productId: string, user: UserEntity | null): Promise<any> {
    const product = await this.loadProduct(productId, true);
    const video = await this.getProductVideo(productId);
    const likedSet = await this.likedProductIds([productId], user);
    const imagesMap = await this.loadProductImagesMap([productId]);
    return this.shapePost(product, video, likedSet, user, imagesMap.get(productId) ?? []);
  }

  /**
   * 📥 Téléchargement d'un reel : active le MP4 chez le fournisseur et renvoie l'URL + l'état.
   *    - La vidéo doit être READY.
   *    - Tant que percentComplete < 100 (ready=false), le MP4 est encore en préparation.
   */
  async getDownload(
    productId: string,
    _user: UserEntity | null,
  ): Promise<{
    ready: boolean;
    percentComplete: number;
    url: string;
    filename: string;
    localPath?: string;
  }> {
    const product = await this.loadProduct(productId, true);
    const video = await this.getProductVideo(productId);
    if (!video || !video.providerUid) {
      throw new NotFoundException('Aucune vidéo pour ce produit.');
    }
    if (video.videoStatus !== ProductVideoStatus.READY) {
      throw new BadRequestException("La vidéo n'est pas encore prête (statut READY requis).");
    }

    const dl = await this.provider.enableDownload(video.providerUid);

    // Nom de fichier propre à partir du nom du produit (sans accents ni caractères spéciaux).
    const base =
      String((product as any)?.name || 'reel')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9-_]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 60) || 'reel';
    const filename = `${base}.mp4`;

    // 🅵 Filigrane au téléchargement pour les ANCIENNES vidéos (sans watermark Cloudflare « cuit »).
    //    Activé par REEL_DOWNLOAD_WATERMARK=true. Les vidéos récentes (déjà filigranées par
    //    Cloudflare) sont renvoyées telles quelles (simple redirection).
    const wmEnabled =
      String(this.config.get('REEL_DOWNLOAD_WATERMARK') ?? 'false').toLowerCase() === 'true';

    if (!wmEnabled || !this.videoNeedsDownloadWatermark(video)) {
      return { ready: dl.ready, percentComplete: dl.percentComplete, url: dl.url, filename };
    }

    // On ne peut filigraner que si le MP4 source est prêt chez Cloudflare.
    if (!dl.ready) {
      return { ready: false, percentComplete: dl.percentComplete, url: dl.url, filename };
    }

    const companyName = (product as any)?.company?.companyName ?? null;
    const localPath = await this.ensureWatermarkedFile(video.providerUid, dl.url, companyName);
    // Si l'incrustation échoue, on se rabat sur le fichier Cloudflare d'origine (sans filigrane).
    return {
      ready: true,
      percentComplete: 100,
      url: dl.url,
      filename,
      localPath: localPath ?? undefined,
    };
  }

  /**
   * Décide si une vidéo doit être filigranée AU TÉLÉCHARGEMENT (anciennes vidéos).
   *   REEL_DOWNLOAD_WATERMARK_SINCE = date ISO à laquelle le watermark Cloudflare a été activé.
   *   - vidéo créée AVANT cette date → pas de filigrane « cuit » → on l'incruste ici ;
   *   - vidéo créée APRÈS → déjà filigranée par Cloudflare → rien à faire.
   *   Si la date n'est pas définie → on filigrane toutes les vidéos au téléchargement.
   */
  private videoNeedsDownloadWatermark(video: ImageProductEntity): boolean {
    const since = (this.config.get<string>('REEL_DOWNLOAD_WATERMARK_SINCE') || '').trim();
    if (!since) return true;
    const t = Date.parse(since);
    if (Number.isNaN(t)) return true;
    const created = video.createdAt ? new Date(video.createdAt).getTime() : 0;
    return created < t;
  }

  /**
   * Prépare (et met en cache) le MP4 filigrané d'une vidéo : télécharge le MP4 Cloudflare,
   * incruste le logo (ffmpeg), stocke le résultat dans REEL_DOWNLOAD_CACHE_DIR/<uid>.mp4.
   * Renvoie le chemin local, ou null en cas d'échec.
   */
  private async ensureWatermarkedFile(
    uid: string,
    mp4Url: string,
    label?: string | null,
  ): Promise<string | null> {
    const cacheDir = (
      this.config.get<string>('REEL_DOWNLOAD_CACHE_DIR') || '/var/www/favor-private/reels-wm'
    ).trim();
    const outPath = `${cacheDir}/${uid}.mp4`;
    try {
      await fsp.mkdir(cacheDir, { recursive: true });

      // Déjà en cache ?
      try {
        const st = await fsp.stat(outPath);
        if (st.size > 0) return outPath;
      } catch {
        /* pas encore en cache */
      }

      const tmpIn = `${cacheDir}/.${uid}.src.mp4`;
      await this.downloadToFile(mp4Url, tmpIn);
      const ok = await this.files.overlayLogoOnVideo(tmpIn, outPath, label);
      await fsp.unlink(tmpIn).catch(() => undefined);

      if (!ok) {
        await fsp.unlink(outPath).catch(() => undefined);
        return null;
      }
      return outPath;
    } catch (e: any) {
      this.logger.warn(`ensureWatermarkedFile(${uid}): ${e?.message}`);
      await fsp.unlink(outPath).catch(() => undefined);
      return null;
    }
  }

  /** Télécharge une URL (stream) vers un fichier local. */
  private async downloadToFile(url: string, dest: string): Promise<void> {
    const res = await this.http.axiosRef.get(url, { responseType: 'stream', timeout: 120000 });
    await new Promise<void>((resolve, reject) => {
      const ws = createWriteStream(dest);
      res.data.pipe(ws);
      ws.on('finish', () => resolve());
      ws.on('error', reject);
      res.data.on('error', reject);
    });
  }

  /**
   * ✅ Images (type IMAGE) des produits, regroupées par productId.
   *    Requête séparée pour ne pas perturber la pagination du feed.
   */
  private async loadProductImagesMap(
    productIds: string[],
  ): Promise<Map<string, Array<{ id: string; url: string | null }>>> {
    const map = new Map<string, Array<{ id: string; url: string | null }>>();
    if (!productIds.length) return map;
    const imgs = await this.mediaRepo
      .createQueryBuilder('img')
      .innerJoin('img.product', 'p')
      .select(['img.id', 'img.url', 'p.id'])
      .where('p.id IN (:...ids)', { ids: productIds })
      .andWhere('img.mediaType = :t', { t: ProductMediaType.IMAGE })
      .orderBy('img.createdAt', 'ASC')
      .getMany();
    for (const i of imgs) {
      const pid = (i as any).product?.id;
      if (!pid) continue;
      if (!map.has(pid)) map.set(pid, []);
      map.get(pid)!.push({ id: String(i.id), url: i.url ?? null });
    }
    return map;
  }

  private async likedProductIds(productIds: string[], user: UserEntity | null): Promise<Set<string>> {
    const set = new Set<string>();
    if (!user || !productIds.length) return set;
    const likes = await this.likeRepo.find({
      where: productIds.map((pid) => ({ productId: pid, userId: user.id })),
    });
    likes.forEach((l) => set.add(l.productId));
    return set;
  }

  /** Objet « post » produit-centré renvoyé au front. */
  private shapePost(
    product: Product,
    video: ImageProductEntity | null,
    likedSet: Set<string>,
    user: UserEntity | null,
    images: Array<{ id: string; url: string | null }> = [],
  ) {
    const company = (product as any).company ?? null;
    // ✅ URLs recalculées depuis l'uid + le domaine ACTUEL (CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN),
    //    pour ne jamais renvoyer un ancien domaine figé en base.
    const liveUrls = video?.providerUid ? this.videoUrls(video.providerUid) : null;
    return {
      product,
      // Vendeur (nom + logo) pour l'en-tête du post.
      seller: company
        ? { id: company.id, name: company.companyName ?? null, logo: company.logo ?? null }
        : null,
      video: video
        ? {
            id: video.id,
            status: video.videoStatus,
            hlsUrl: liveUrls?.hlsUrl ?? video.hlsUrl,
            dashUrl: liveUrls?.dashUrl ?? video.dashUrl,
            thumbnailUrl: liveUrls?.thumbnailUrl ?? video.thumbnailUrl,
            playerUrl: liveUrls?.playerUrl ?? video.playerUrl,
            duration: video.duration,
            width: video.width,
            height: video.height,
            caption: video.caption,
            visibility: video.visibility,
          }
        : null,
      // ✅ Images du produit (type IMAGE) renvoyées dans la même liste.
      images,
      likeCount: product.likeCount ?? 0,
      commentCount: product.commentCount ?? 0,
      viewCount: Number(product.viewCount ?? 0),
      shareCount: product.shareCount ?? 0,
      commentsEnabled: product.commentsEnabled ?? true,
      likedByMe: likedSet.has(product.id),
      // Permet au front de savoir s'il doit afficher les actions propriétaire (point 4).
      isOwner: user ? this.isProductOwner(user, product) : false,
    };
  }

  // ============================================================
  // 5) LIKES (produit) — toggle façon TikTok
  // ============================================================
  async toggleLike(productId: string, user: UserEntity): Promise<{ liked: boolean; likeCount: number }> {
    await this.loadProduct(productId);
    return this.dataSource.transaction(async (m) => {
      const existing = await m.findOne(ProductVideoLikeEntity, { where: { productId, userId: user.id } });
      let liked: boolean;
      if (existing) {
        await m.remove(existing);
        await m.decrement(Product, { id: productId }, 'likeCount', 1);
        liked = false;
      } else {
        await m.save(m.create(ProductVideoLikeEntity, { productId, userId: user.id } as any));
        await m.increment(Product, { id: productId }, 'likeCount', 1);
        liked = true;
      }
      const fresh = await m.findOne(Product, { where: { id: productId } });
      return { liked, likeCount: Math.max(0, fresh?.likeCount ?? 0) };
    });
  }

  // ============================================================
  // 6) COMMENTAIRES (+ réponses) façon TikTok
  // ============================================================
  async addComment(productId: string, user: UserEntity, content: string, parentId?: string) {
    const product = await this.loadProduct(productId);
    if (product.commentsEnabled === false) throw new ForbiddenException('Les commentaires sont désactivés.');
    const text = String(content || '').trim();
    if (!text) throw new BadRequestException('Commentaire vide.');

    if (parentId) {
      const parent = await this.commentRepo.findOne({ where: { id: parentId, productId } });
      if (!parent) throw new NotFoundException('Commentaire parent introuvable.');
    }

    return this.dataSource.transaction(async (m) => {
      const comment = await m.save(
        m.create(ProductVideoCommentEntity, { productId, userId: user.id, content: text, parentId: parentId ?? null } as any),
      );
      await m.increment(Product, { id: productId }, 'commentCount', 1);
      if (parentId) await m.increment(ProductVideoCommentEntity, { id: parentId }, 'replyCount', 1);
      return comment;
    });
  }

  async listComments(productId: string, user: UserEntity | null, page = 1, limit = 20) {
    await this.loadProduct(productId);
    const take = Math.min(limit || 20, 50);
    const skip = (Math.max(1, page) - 1) * take;

    const [rows, total] = await this.commentRepo
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.user', 'user')
      .where('c.productId = :productId', { productId })
      .andWhere('c.parentId IS NULL')
      .orderBy('c.pinned', 'DESC')
      .addOrderBy('c.createdAt', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();

    const data = await this.decorateComments(rows, user);
    return { data, total, page: Math.max(1, page), limit: take };
  }

  async listReplies(commentId: string, user: UserEntity | null, page = 1, limit = 20) {
    const take = Math.min(limit || 20, 50);
    const skip = (Math.max(1, page) - 1) * take;
    const [rows, total] = await this.commentRepo
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.user', 'user')
      .where('c.parentId = :commentId', { commentId })
      .orderBy('c.createdAt', 'ASC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    const data = await this.decorateComments(rows, user);
    return { data, total, page: Math.max(1, page), limit: take };
  }

  private async decorateComments(rows: ProductVideoCommentEntity[], user: UserEntity | null) {
    const likedSet = new Set<string>();
    if (user && rows.length) {
      const likes = await this.commentLikeRepo.find({
        where: rows.map((c) => ({ commentId: c.id, userId: user.id })),
      });
      likes.forEach((l) => likedSet.add(l.commentId));
    }
    // ✅ Champs réels de UserEntity : fullName + image.
    const strip = (u: any) => (u ? { id: u.id, fullName: u.fullName, image: u.image } : null);
    return rows.map((c) => ({ ...c, user: strip(c.user as any), likedByMe: likedSet.has(c.id) }));
  }

  async toggleCommentLike(commentId: string, user: UserEntity) {
    const comment = await this.commentRepo.findOne({ where: { id: commentId } });
    if (!comment) throw new NotFoundException('Commentaire introuvable.');
    return this.dataSource.transaction(async (m) => {
      const existing = await m.findOne(ProductVideoCommentLikeEntity, { where: { commentId, userId: user.id } });
      let liked: boolean;
      if (existing) {
        await m.remove(existing);
        await m.decrement(ProductVideoCommentEntity, { id: commentId }, 'likeCount', 1);
        liked = false;
      } else {
        await m.save(m.create(ProductVideoCommentLikeEntity, { commentId, userId: user.id } as any));
        await m.increment(ProductVideoCommentEntity, { id: commentId }, 'likeCount', 1);
        liked = true;
      }
      const fresh = await m.findOne(ProductVideoCommentEntity, { where: { id: commentId } });
      return { liked, likeCount: Math.max(0, fresh?.likeCount ?? 0) };
    });
  }

  /** Suppression d'un commentaire : par son auteur OU par le propriétaire du produit. */
  async deleteComment(commentId: string, user: UserEntity) {
    const comment = await this.commentRepo.findOne({ where: { id: commentId } });
    if (!comment) throw new NotFoundException('Commentaire introuvable.');
    const product = await this.productRepo.findOne({ where: { id: comment.productId }, relations: ['company'] });
    const isAuthor = comment.userId === user.id;
    if (!isAuthor && !(product && this.isProductOwner(user, product))) {
      throw new ForbiddenException('Vous ne pouvez pas supprimer ce commentaire.');
    }
    await this.dataSource.transaction(async (m) => {
      await m.softRemove(comment);
      await m.decrement(Product, { id: comment.productId }, 'commentCount', 1);
      if (comment.parentId) await m.decrement(ProductVideoCommentEntity, { id: comment.parentId }, 'replyCount', 1);
    });
    return { deleted: true };
  }

  // ============================================================
  // 7) VUES & PARTAGES (produit)
  // ============================================================
  async registerView(productId: string, user: UserEntity | null) {
    const product = await this.loadProduct(productId);
    if (user) {
      const exists = await this.viewRepo.findOne({ where: { productId, userId: user.id } });
      if (exists) return { counted: false, viewCount: Number(product.viewCount) };
      try {
        await this.viewRepo.save(this.viewRepo.create({ productId, userId: user.id } as any));
      } catch {
        return { counted: false, viewCount: Number(product.viewCount) };
      }
    }
    await this.productRepo.increment({ id: productId }, 'viewCount', 1);
    return { counted: true, viewCount: Number(product.viewCount) + 1 };
  }

  async registerShare(productId: string) {
    const product = await this.loadProduct(productId);
    await this.productRepo.increment({ id: productId }, 'shareCount', 1);
    return { shareCount: Number(product.shareCount) + 1 };
  }

  // ============================================================
  // 8) RÉACTIONS / MODÉRATION DU PROPRIÉTAIRE (par produit)
  // ============================================================
  private async loadProductForOwner(productId: string, user: UserEntity): Promise<Product> {
    const product = await this.loadProduct(productId, true);
    if (!this.isProductOwner(user, product)) {
      throw new ForbiddenException('Réservé au propriétaire du produit.');
    }
    return product;
  }

  async setCommentsEnabled(productId: string, user: UserEntity, enabled: boolean) {
    const product = await this.loadProductForOwner(productId, user);
    product.commentsEnabled = !!enabled;
    await this.productRepo.save(product);
    return { commentsEnabled: product.commentsEnabled };
  }

  async pinComment(productId: string, commentId: string, user: UserEntity, pinned: boolean) {
    await this.loadProductForOwner(productId, user);
    const comment = await this.commentRepo.findOne({ where: { id: commentId, productId } });
    if (!comment) throw new NotFoundException('Commentaire introuvable.');
    comment.pinned = !!pinned;
    await this.commentRepo.save(comment);
    return { pinned: comment.pinned };
  }

  async heartComment(productId: string, commentId: string, user: UserEntity, hearted: boolean) {
    await this.loadProductForOwner(productId, user);
    const comment = await this.commentRepo.findOne({ where: { id: commentId, productId } });
    if (!comment) throw new NotFoundException('Commentaire introuvable.');
    comment.heartedByOwner = !!hearted;
    await this.commentRepo.save(comment);
    return { heartedByOwner: comment.heartedByOwner };
  }

  /** Supprimer la vidéo d'un produit (propriétaire) : chez Cloudflare + la ligne média. */
  async deleteVideo(productId: string, user: UserEntity) {
    await this.loadProductForOwner(productId, user);
    const video = await this.getProductVideo(productId);
    if (!video) throw new NotFoundException('Ce produit n’a pas de vidéo.');
    if (video.providerUid) await this.provider.deleteVideo(video.providerUid);
    await this.mediaRepo.remove(video);
    return { deleted: true };
  }
}
