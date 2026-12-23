import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { In } from 'typeorm';
import { Product } from 'src/products/entities/product.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { ProductStatus } from 'src/products/enum/product.status.enum';
import { ListingType } from 'src/products/enum/listing-type.enum';
import { CompanyStatus } from 'src/company/enum/company-status.enum';
import { AdCampaign } from '../entities/ad-campaign.entity';
import { AdBannerTarget, AdCampaignStatus, AdFormat, AdPlacement } from '../ads.enums';
import { ADS_MAX_SPONSORED_COMPANIES, ADS_MAX_SPONSORED_PRODUCTS, ADS_REMINDER_DAYS, AdsCommonService, adsAddDays } from './ads-common.service';

/** Campagne active, telle que gardée en mémoire pour la diffusion */
type LiveAd = {
  id: string;
  companyId: string | null;
  /** INTERNAL (entreprise de la plateforme) ou EXTERNAL (annonceur externe) */
  source: string;
  format: AdFormat;
  placement: AdPlacement;
  cityId: string | null;
  countryId: string | null;
  categoryId: string | null;
  keywords: string[];
  priority: number;
  title: string;
  bannerImage: string | null;
  bannerTargetType: AdBannerTarget | null;
  bannerTargetId: string | null;
  bannerUrl: string | null;
  endsAt: Date | null;
};

/** Contexte d'une demande d'affichage */
export type AdContext = {
  placement?: AdPlacement;
  cityId?: string | null;
  countryId?: string | null;
  /** Catégorie demandée + ses sous-catégories (pages de catégorie) */
  categoryIds?: string[] | null;
  /** Mots de la recherche (déjà nettoyés) */
  words?: string[] | null;
};

/** Le cache des campagnes actives est rechargé au plus toutes les 60 s (ou dès qu'une campagne change) */
const CACHE_TTL_MS = 60_000;
/** Un même client ne compte qu'un affichage par campagne toutes les 10 min, un clic toutes les 30 min */
const IMPRESSION_DEDUPE_MS = 10 * 60_000;
const CLICK_DEDUPE_MS = 30 * 60_000;
const DEDUPE_MAX_KEYS = 100_000;

const norm = (s?: string | null) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Diffusion des publicités (Favor Ads) :
 * - choix des produits / boutiques sponsorisés parmi les résultats d'une recherche (pertinence garantie) ;
 * - produits sponsorisés d'une page de catégorie, boutiques sponsorisées, bannières ;
 * - mesure des affichages et des clics (dédoublonnés, regroupés, écrits par lots) ;
 * - fin automatique des campagnes et rappel avant la fin.
 */
@Injectable()
export class AdsServingService implements OnModuleDestroy {
  private readonly logger = new Logger(AdsServingService.name);

  private cache: { at: number; byProduct: Map<string, LiveAd[]>; byCompany: Map<string, LiveAd[]>; banners: LiveAd[]; byId: Map<string, LiveAd> } | null = null;
  private loading: Promise<void> | null = null;

  /** Compteurs en attente d'écriture : campaignId → { i, c } */
  private buffer = new Map<string, { i: number; c: number }>();
  /** Dédoublonnage : clé → horodatage */
  private seen = new Map<string, number>();

  constructor(private readonly common: AdsCommonService) { }

  private get m() {
    return this.common.m;
  }

  /** À appeler quand une campagne est validée, refusée, mise en pause, terminée… */
  invalidate() {
    this.cache = null;
  }

  // ============================================================
  // CACHE DES CAMPAGNES ACTIVES
  // ============================================================
  private async live() {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) return this.cache;
    if (!this.loading) {
      this.loading = this.reload().finally(() => (this.loading = null));
    }
    await this.loading;
    return this.cache!;
  }

  private async reload() {
    const now = new Date();
    let rows: AdCampaign[] = [];
    let items: { campaignId: string; productId: string }[] = [];
    try {
      rows = await this.m
        .createQueryBuilder(AdCampaign, 'c')
        .where('c.status = :s', { s: AdCampaignStatus.ACTIVE })
        .andWhere('(c.endsAt IS NULL OR c.endsAt > :now)', { now })
        // Campagne programmée (annonceur externe) : diffusée seulement à partir de sa date de début
        .andWhere('(c.startsAt IS NULL OR c.startsAt <= :now)', { now })
        .getMany();
      const productCampaigns = rows.filter((r) => r.format === AdFormat.PRODUCT).map((r) => r.id);
      if (productCampaigns.length) {
        items = await this.common.dataSource.query(
          'SELECT campaignId, productId FROM ad_campaign_items WHERE campaignId IN (?)',
          [productCampaigns],
        );
      }
    } catch (e: any) {
      // Tables pas encore créées : aucune publicité, rien ne casse
      this.logger.warn(`Publicités indisponibles : ${e?.message}`);
      rows = [];
      items = [];
    }

    const byId = new Map<string, LiveAd>();
    for (const r of rows) {
      byId.set(r.id, {
        id: r.id,
        companyId: r.companyId ?? null,
        source: r.source || 'INTERNAL',
        format: r.format,
        placement: r.placement,
        cityId: r.cityId ?? null,
        countryId: r.countryId ?? null,
        categoryId: r.categoryId ?? null,
        keywords: String(r.keywords || '')
          .split(',')
          .map((k) => norm(k))
          .filter(Boolean),
        priority: Number(r.priority) || 1,
        title: r.title,
        bannerImage: r.bannerImage ?? null,
        bannerTargetType: (r.bannerTargetType as AdBannerTarget) ?? null,
        bannerTargetId: r.bannerTargetId ?? null,
        bannerUrl: r.bannerUrl ?? null,
        endsAt: r.endsAt ?? null,
      });
    }
    const byProduct = new Map<string, LiveAd[]>();
    for (const it of items) {
      const ad = byId.get(it.campaignId);
      if (!ad) continue;
      const list = byProduct.get(it.productId) || [];
      list.push(ad);
      byProduct.set(it.productId, list);
    }
    const byCompany = new Map<string, LiveAd[]>();
    const banners: LiveAd[] = [];
    for (const ad of byId.values()) {
      if (ad.format === AdFormat.COMPANY && ad.companyId) {
        const list = byCompany.get(ad.companyId) || [];
        list.push(ad);
        byCompany.set(ad.companyId, list);
      } else if (ad.format === AdFormat.BANNER) {
        banners.push(ad);
      }
    }
    this.cache = { at: Date.now(), byProduct, byCompany, banners, byId };
  }

  // ============================================================
  // CIBLAGE
  // ============================================================
  private matches(ad: LiveAd, ctx: AdContext): boolean {
    if (ctx.placement && ad.placement !== ctx.placement) return false;
    if (ad.cityId && ctx.cityId && ad.cityId !== ctx.cityId) return false;
    if (ad.countryId && ctx.countryId && ad.countryId !== ctx.countryId) return false;
    if (ad.categoryId && ctx.categoryIds?.length && !ctx.categoryIds.includes(ad.categoryId)) return false;
    // Mots-clés : seulement pour une recherche ; une campagne sans mot-clé s'affiche pour toute recherche pertinente
    if (ad.keywords.length && ctx.words?.length) {
      const words = ctx.words.map((w) => norm(w));
      const hit = ad.keywords.some((k) => words.some((w) => w === k || w.startsWith(k) || k.startsWith(w)));
      if (!hit) return false;
    }
    return true;
  }

  /** Tirage pondéré par la priorité (le forfait le plus cher passe plus souvent devant, sans exclure les autres) */
  private weightedPick<T>(list: T[], weight: (x: T) => number, max: number): T[] {
    const pool = [...list];
    const out: T[] = [];
    while (pool.length && out.length < max) {
      const total = pool.reduce((s, x) => s + Math.max(1, weight(x)), 0);
      let r = Math.random() * total;
      let idx = 0;
      for (; idx < pool.length; idx++) {
        r -= Math.max(1, weight(pool[idx]));
        if (r <= 0) break;
      }
      out.push(pool.splice(Math.min(idx, pool.length - 1), 1)[0]);
    }
    return out;
  }

  // ============================================================
  // RECHERCHE : sponsorisés choisis parmi les résultats qui correspondent déjà à la recherche
  // ============================================================
  async pickSponsoredProducts<T extends { id: string }>(candidates: T[], ctx: AdContext, max = ADS_MAX_SPONSORED_PRODUCTS): Promise<{ item: T; campaignId: string }[]> {
    if (!candidates?.length || max <= 0) return [];
    const live = await this.live();
    if (!live.byProduct.size) return [];
    const eligible: { item: T; ad: LiveAd }[] = [];
    for (const item of candidates) {
      const ads = (live.byProduct.get(item.id) || []).filter((a) => this.matches(a, { ...ctx, placement: AdPlacement.SEARCH }));
      if (!ads.length) continue;
      const best = ads.sort((a, b) => b.priority - a.priority)[0];
      eligible.push({ item, ad: best });
    }
    return this.weightedPick(eligible, (e) => e.ad.priority, max).map((e) => ({ item: e.item, campaignId: e.ad.id }));
  }

  async pickSponsoredCompanies<T extends { id: string }>(candidates: T[], ctx: AdContext, max = ADS_MAX_SPONSORED_COMPANIES): Promise<{ item: T; campaignId: string }[]> {
    if (!candidates?.length || max <= 0) return [];
    const live = await this.live();
    if (!live.byCompany.size) return [];
    const eligible: { item: T; ad: LiveAd }[] = [];
    for (const item of candidates) {
      const ads = (live.byCompany.get(item.id) || []).filter((a) => this.matches(a, { ...ctx, placement: AdPlacement.SEARCH }));
      if (!ads.length) continue;
      eligible.push({ item, ad: ads.sort((a, b) => b.priority - a.priority)[0] });
    }
    return this.weightedPick(eligible, (e) => e.ad.priority, max).map((e) => ({ item: e.item, campaignId: e.ad.id }));
  }

  // ============================================================
  // PAGES DE CATÉGORIE / ACCUEIL
  // ============================================================
  /** Produits sponsorisés pour une page de catégorie (ou l'accueil) */
  async sponsoredProducts(ctx: AdContext, limit = 4) {
    const live = await this.live();
    const placement = ctx.placement || AdPlacement.CATEGORY;
    const chosen: { productId: string; ad: LiveAd }[] = [];
    for (const [productId, ads] of live.byProduct) {
      const ok = ads.filter((a) => this.matches(a, { ...ctx, placement, words: null }));
      if (ok.length) chosen.push({ productId, ad: ok.sort((a, b) => b.priority - a.priority)[0] });
    }
    if (!chosen.length) return [];
    // On tire plus de candidats que nécessaire : certains peuvent ne plus être publiés
    const picked = this.weightedPick(chosen, (c) => c.ad.priority, limit * 3);
    const products = await this.m.find(Product, {
      where: { id: In(picked.map((p) => p.productId)), status: ProductStatus.PUBLISHED, listingType: ListingType.PRODUCT },
      relations: ['images', 'company', 'category'],
    });
    const byId = new Map(products.map((p) => [p.id, p] as [string, Product]));
    const out: any[] = [];
    for (const p of picked) {
      const prod: any = byId.get(p.productId);
      if (!prod) continue;
      if (ctx.categoryIds?.length && prod.category?.id && !ctx.categoryIds.includes(prod.category.id)) continue;
      if (prod.company && prod.company.status !== CompanyStatus.VALIDATED) continue;
      out.push({ ...prod, sponsored: true, adCampaignId: p.ad.id });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** Boutiques sponsorisées (accueil, catégorie) */
  async sponsoredCompanies(ctx: AdContext, limit = 6) {
    const live = await this.live();
    const placement = ctx.placement || AdPlacement.HOME;
    const chosen: { companyId: string; ad: LiveAd }[] = [];
    for (const [companyId, ads] of live.byCompany) {
      const ok = ads.filter((a) => this.matches(a, { ...ctx, placement, words: null }));
      if (ok.length) chosen.push({ companyId, ad: ok.sort((a, b) => b.priority - a.priority)[0] });
    }
    if (!chosen.length) return [];
    const picked = this.weightedPick(chosen, (c) => c.ad.priority, limit * 2);
    const companies = await this.m.find(CompanyEntity, {
      where: { id: In(picked.map((p) => p.companyId)), status: CompanyStatus.VALIDATED },
      relations: ['city', 'country'],
    });
    const byId = new Map(companies.map((c) => [c.id, c] as [string, CompanyEntity]));
    const out: any[] = [];
    for (const p of picked) {
      const c = byId.get(p.companyId);
      if (!c) continue;
      out.push({ ...c, sponsored: true, adCampaignId: p.ad.id });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** Bannières (accueil, catégorie) */
  async banners(ctx: AdContext, limit = 5) {
    const live = await this.live();
    const placement = ctx.placement || AdPlacement.HOME;
    const ok = live.banners.filter((b) => b.bannerImage && this.matches(b, { ...ctx, placement, words: null }));
    return this.weightedPick(ok, (b) => b.priority, limit).map((b) => ({
      adCampaignId: b.id,
      sponsored: true,
      title: b.title,
      image: b.bannerImage,
      targetType: b.bannerTargetType,
      targetId: b.bannerTargetId,
      url: b.bannerUrl,
      companyId: b.companyId,
      /** true : bannière d'un annonceur externe (lien vers son site) */
      external: b.source === 'EXTERNAL',
    }));
  }

  // ============================================================
  // MESURE : affichages et clics
  // ============================================================
  /**
   * Enregistre des affichages / clics envoyés par l'appli.
   * - dédoublonnés par client (utilisateur, sinon IP + appareil) ;
   * - les affichages / clics d'une entreprise sur ses propres publicités ne comptent pas ;
   * - écrits en base par lots (toutes les 30 s), jamais pendant la requête.
   */
  async track(events: { impressions?: string[]; clicks?: string[] }, viewer: { userId?: string | null; companyId?: string | null; fingerprint: string }) {
    const live = await this.live();
    const now = Date.now();
    const who = viewer.userId || viewer.fingerprint;
    let impressions = 0;
    let clicks = 0;
    const count = (ids: string[] | undefined, kind: 'i' | 'c', windowMs: number) => {
      for (const id of new Set(ids || [])) {
        const ad = live.byId.get(id);
        if (!ad) continue; // campagne inconnue ou plus diffusée
        if (viewer.companyId && ad.companyId === viewer.companyId) continue; // ses propres publicités
        const key = `${kind}:${id}:${who}`;
        const last = this.seen.get(key);
        if (last && now - last < windowMs) continue;
        this.seen.set(key, now);
        const b = this.buffer.get(id) || { i: 0, c: 0 };
        b[kind]++;
        this.buffer.set(id, b);
        if (kind === 'i') impressions++;
        else clicks++;
      }
    };
    count(events.impressions, 'i', IMPRESSION_DEDUPE_MS);
    count(events.clicks, 'c', CLICK_DEDUPE_MS);
    if (this.seen.size > DEDUPE_MAX_KEYS) this.pruneSeen();
    return { impressions, clicks };
  }

  private pruneSeen() {
    const limit = Date.now() - CLICK_DEDUPE_MS;
    for (const [k, t] of this.seen) if (t < limit) this.seen.delete(k);
    if (this.seen.size > DEDUPE_MAX_KEYS) this.seen.clear();
  }

  /** Écriture des compteurs par lots */
  @Cron('*/30 * * * * *')
  async flush() {
    if (!this.buffer.size) return;
    const batch = [...this.buffer.entries()];
    this.buffer.clear();
    const day = new Date().toISOString().slice(0, 10);
    for (const [campaignId, b] of batch) {
      try {
        await this.common.dataSource.query(
          `INSERT INTO ad_stats_daily (id, campaignId, day, impressions, clicks)
           VALUES (UUID(), ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE impressions = impressions + VALUES(impressions), clicks = clicks + VALUES(clicks)`,
          [campaignId, day, b.i, b.c],
        );
        await this.common.dataSource.query(
          'UPDATE ad_campaigns SET impressions = impressions + ?, clicks = clicks + ? WHERE id = ?',
          [b.i, b.c, campaignId],
        );
      } catch (e: any) {
        this.logger.warn(`Statistiques publicité non écrites (${campaignId}) : ${e?.message}`);
      }
    }
  }

  async onModuleDestroy() {
    await this.flush().catch(() => undefined);
  }

  // ============================================================
  // FIN DES CAMPAGNES + RAPPEL
  // ============================================================
  @Cron(CronExpression.EVERY_10_MINUTES)
  async sweepExpirations() {
    const now = new Date();
    try {
      const expired = await this.m
        .createQueryBuilder(AdCampaign, 'c')
        .select(['c.id', 'c.createdById', 'c.title', 'c.source'])
        .where('c.status IN (:...s)', { s: [AdCampaignStatus.ACTIVE, AdCampaignStatus.PAUSED] })
        .andWhere('c.endsAt IS NOT NULL AND c.endsAt <= :now', { now })
        .take(500)
        .getMany();
      if (expired.length) {
        await this.m.update(AdCampaign, { id: In(expired.map((c) => c.id)) }, { status: AdCampaignStatus.EXPIRED });
        this.invalidate();
        for (const c of expired) if (c.source !== 'EXTERNAL') void this.common.notify(c.createdById, 'expired', { title: c.title }, { campaignId: c.id });
      }

      if (ADS_REMINDER_DAYS > 0) {
        const soon = await this.m
          .createQueryBuilder(AdCampaign, 'c')
          .select(['c.id', 'c.createdById', 'c.title', 'c.endsAt'])
          .where('c.status = :s AND c.reminderSent = 0', { s: AdCampaignStatus.ACTIVE })
          .andWhere("(c.source IS NULL OR c.source <> 'EXTERNAL')")
          .andWhere('c.endsAt BETWEEN :now AND :limit', { now, limit: adsAddDays(now, ADS_REMINDER_DAYS) })
          .take(500)
          .getMany();
        if (soon.length) {
          await this.m.update(AdCampaign, { id: In(soon.map((c) => c.id)) }, { reminderSent: true });
          for (const c of soon) {
            void this.common.notify(c.createdById, 'expiring', { title: c.title, date: new Date(c.endsAt!).toISOString().slice(0, 10) }, { campaignId: c.id });
          }
        }
      }
    } catch (e: any) {
      this.logger.warn(`Fin des campagnes : ${e?.message}`);
    }
  }
}
