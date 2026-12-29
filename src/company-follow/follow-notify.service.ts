import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { In, Repository } from 'typeorm';
import {
  FollowNotifyQueueEntity,
  FollowNotifyKind,
} from './entities/follow-notify-queue.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { Product } from 'src/products/entities/product.entity';
import { CompanyFollowService } from './company-follow.service';
import {
  NotificationPreferenceService,
  PreferenceKey,
} from './notification-preference.service';
import { FcmService } from 'src/notification/fcm.service';

/** Canaux clients (apps mobile + site web) — pas d'admin/group/driver. */
const FOLLOW_PUSH_CHANNELS: string[] = ['mobile', 'web'];

const KIND_TO_PREF: Record<FollowNotifyKind, PreferenceKey> = {
  product: 'followNewProduct',
  reel: 'followNewReel',
  promotion: 'followPromotion',
};

@Injectable()
export class FollowNotifyService {
  private readonly logger = new Logger(FollowNotifyService.name);
  private running = false;

  constructor(
    @InjectRepository(FollowNotifyQueueEntity)
    private readonly queueRepo: Repository<FollowNotifyQueueEntity>,
    @InjectRepository(CompanyEntity)
    private readonly companyRepo: Repository<CompanyEntity>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly follows: CompanyFollowService,
    private readonly prefs: NotificationPreferenceService,
    private readonly fcm: FcmService,
  ) {}

  /**
   * Met un élément publié en file (dédoublonné par Unique(productId, kind)).
   * Appelé à la VALIDATION/publication (ex. produit → PUBLISHED).
   */
  async enqueue(productId: string, companyId: string, kind: FollowNotifyKind = 'product') {
    if (!productId || !companyId) return;
    try {
      await this.queueRepo
        .createQueryBuilder()
        .insert()
        .into(FollowNotifyQueueEntity)
        .values({ productId, companyId, kind, processed: false })
        .orIgnore() // déjà en file → on ignore (anti-doublon)
        .execute();
    } catch (e: any) {
      this.logger.warn(`enqueue(${productId}, ${kind}) ignorée: ${e?.message}`);
    }
  }

  /** Cron : vide la file toutes les 5 min en REGROUPANT par entreprise (digest). */
  @Cron('0 */5 * * * *')
  async processQueue() {
    if (this.running) return;
    this.running = true;
    try {
      const pending = await this.queueRepo.find({
        where: { processed: false },
        order: { createdAt: 'ASC' },
        take: 1000,
      });
      if (!pending.length) return;

      // Regroupe par entreprise + type.
      const groups = new Map<string, { companyId: string; kind: FollowNotifyKind; rows: FollowNotifyQueueEntity[] }>();
      for (const row of pending) {
        const key = `${row.companyId}::${row.kind}`;
        if (!groups.has(key)) groups.set(key, { companyId: row.companyId, kind: row.kind, rows: [] });
        groups.get(key)!.rows.push(row);
      }

      for (const g of groups.values()) {
        try {
          await this.sendGroup(g.companyId, g.kind, g.rows);
        } catch (e: any) {
          this.logger.warn(`sendGroup(${g.companyId}/${g.kind}) erreur: ${e?.message}`);
        }
        // Marque traité quoi qu'il arrive (évite de boucler sur une entreprise sans abonné).
        await this.queueRepo.update(
          { id: In(g.rows.map((r) => r.id)) },
          { processed: true },
        );
      }
    } catch (e: any) {
      this.logger.error(`processQueue erreur: ${e?.message}`);
    } finally {
      this.running = false;
    }
  }

  private async sendGroup(
    companyId: string,
    kind: FollowNotifyKind,
    rows: FollowNotifyQueueEntity[],
  ) {
    // 1) Abonnés non silencieux + préférence correspondante activée + push activé.
    const followers = await this.follows.getActiveFollowerUserIds(companyId);
    if (!followers.length) return;
    const recipients = await this.prefs.filterUsersAccepting(followers, KIND_TO_PREF[kind]);
    if (!recipients.length) return;

    // 2) Nom de l'entreprise.
    const company = await this.companyRepo.findOne({ where: { id: companyId } });
    const companyName = company?.companyName || 'Une entreprise';

    // 3) Produits concernés (dédoublonnés).
    const productIds = [...new Set(rows.map((r) => r.productId).filter(Boolean))];
    const count = productIds.length;

    // 4) Titre / corps + lien profond.
    const { title, body, data } = this.buildMessage(kind, companyName, companyId, productIds, count);

    // 5) Envoi push (apps clientes uniquement).
    await this.fcm.sendPushToUsers(recipients, title, body, data, {
      channels: FOLLOW_PUSH_CHANNELS,
    });

    this.logger.log(
      `🔔 Suivi: "${companyName}" (${kind}) → ${recipients.length} abonné(s), ${count} élément(s).`,
    );
  }

  private buildMessage(
    kind: FollowNotifyKind,
    companyName: string,
    companyId: string,
    productIds: string[],
    count: number,
  ): { title: string; body: string; data: Record<string, any> } {
    const single = count <= 1;
    const productId = productIds[0];

    // Clic : 1 seul → ouvre le produit ; plusieurs → ouvre l'entreprise.
    const data: Record<string, any> = single
      ? { type: 'product', productId, companyId, screen: 'product' }
      : { type: 'company', companyId, screen: 'company' };

    if (kind === 'promotion') {
      return {
        title: `🏷️ Promo chez ${companyName}`,
        body: single
          ? `${companyName} propose une nouvelle promotion. Découvrez-la !`
          : `${companyName} a lancé ${count} nouvelles promotions.`,
        data,
      };
    }
    if (kind === 'reel') {
      return {
        title: `🎬 Nouvelle vidéo de ${companyName}`,
        body: single
          ? `${companyName} a publié une nouvelle vidéo. Regardez-la !`
          : `${companyName} a publié ${count} nouvelles vidéos.`,
        data,
      };
    }
    // product
    return {
      title: `🆕 Nouveau chez ${companyName}`,
      body: single
        ? `${companyName} a publié un nouveau produit. Découvrez-le !`
        : `${companyName} a publié ${count} nouveaux produits.`,
      data,
    };
  }
}
