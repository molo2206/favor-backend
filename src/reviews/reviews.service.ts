import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { ReviewEntity, ReviewStatus } from './entities/review.entity';
import { ReviewImageEntity } from './entities/review-image.entity';
import { ReviewReplyEntity } from './entities/review-reply.entity';
import { ReviewReportEntity } from './entities/review-report.entity';

import { Product } from 'src/products/entities/product.entity';
import { OrderItemEntity } from 'src/order-item/entities/order-item.entity';
import { OrderStatus } from 'src/order/enum/order.status.enum';
import { UserEntity } from 'src/users/entities/user.entity';
import { UserRole } from 'src/users/enum/user-role-enum';

import { CreateReviewDto } from './dto/create-review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';
import { ReplyReviewDto } from './dto/reply-review.dto';
import { ReportReviewDto } from './dto/report-review.dto';
import { QueryReviewsDto } from './dto/query-reviews.dto';

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(ReviewEntity)
    private readonly reviewRepo: Repository<ReviewEntity>,
    @InjectRepository(ReviewImageEntity)
    private readonly imageRepo: Repository<ReviewImageEntity>,
    @InjectRepository(ReviewReplyEntity)
    private readonly replyRepo: Repository<ReviewReplyEntity>,
    @InjectRepository(ReviewReportEntity)
    private readonly reportRepo: Repository<ReviewReportEntity>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(OrderItemEntity)
    private readonly orderItemRepo: Repository<OrderItemEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** Statuts de commande considérés comme « reçu » (achat vérifié). */
  private readonly DELIVERED_STATUSES = [OrderStatus.DELIVERED, OrderStatus.COMPLETED];

  private isAdmin(user: UserEntity): boolean {
    return user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
  }

  /** Renvoie l'orderId prouvant un achat livré du produit, sinon null. */
  private async findVerifiedOrderId(userId: string, productId: string): Promise<string | null> {
    const row = await this.orderItemRepo
      .createQueryBuilder('oi')
      .innerJoin('oi.order', 'o')
      .where('oi.productId = :productId', { productId })
      .andWhere('o.userId = :userId', { userId })
      .andWhere('o.status IN (:...statuses)', { statuses: this.DELIVERED_STATUSES })
      .select('oi.orderId', 'orderId')
      .limit(1)
      .getRawOne<{ orderId: string }>();
    return row?.orderId ?? null;
  }

  /**
   * Recalcule la note moyenne + le nombre d'avis APPROUVÉS d'un produit
   * et les écrit (dénormalisés) dans la table products.
   */
  private async recomputeProductRating(productId: string): Promise<void> {
    const row = await this.reviewRepo
      .createQueryBuilder('r')
      .select('AVG(r.rating)', 'avg')
      .addSelect('COUNT(*)', 'cnt')
      .where('r.productId = :productId', { productId })
      .andWhere('r.status = :st', { st: ReviewStatus.APPROVED })
      .getRawOne<{ avg: string | null; cnt: string }>();

    const avg = row?.avg ? Number(Number(row.avg).toFixed(2)) : 0;
    const cnt = row?.cnt ? Number(row.cnt) : 0;

    // ⚠️ Mise à jour en SQL direct : évite d'avoir à déclarer ratingAvg/ratingCount
    //    dans l'entité Product. (Ajoute-les à l'entité si tu veux les exposer dans l'API produit.)
    await this.dataSource.query(
      'UPDATE `products` SET `ratingAvg` = ?, `ratingCount` = ? WHERE `id` = ?',
      [avg, cnt, productId],
    );
  }

  /** Crée un avis (achat vérifié requis, un seul par produit). */
  async create(user: UserEntity, productId: string, dto: CreateReviewDto) {
    const product = await this.productRepo.findOne({ where: { id: productId } });
    if (!product) throw new NotFoundException('Produit introuvable.');

    const existing = await this.reviewRepo.findOne({ where: { userId: user.id, productId } });
    if (existing) throw new BadRequestException('Vous avez déjà laissé un avis sur ce produit.');

    const orderId = await this.findVerifiedOrderId(user.id, productId);
    if (!orderId) {
      throw new ForbiddenException(
        "Vous ne pouvez évaluer ce produit qu'après l'avoir acheté et reçu.",
      );
    }

    const review = this.reviewRepo.create({
      userId: user.id,
      productId,
      companyId: (product as unknown as { companyId?: string }).companyId ?? null,
      orderId,
      rating: dto.rating,
      comment: dto.comment ?? null,
      status: ReviewStatus.APPROVED,
      images: (dto.images ?? []).map((url) => this.imageRepo.create({ url })),
    });

    const saved = await this.reviewRepo.save(review);
    await this.recomputeProductRating(productId);
    return this.reviewRepo.findOne({
      where: { id: saved.id },
      relations: ['images', 'replies'],
    });
  }

  /** Modifie son propre avis. */
  async update(user: UserEntity, reviewId: string, dto: UpdateReviewDto) {
    const review = await this.reviewRepo.findOne({
      where: { id: reviewId },
      relations: ['images'],
    });
    if (!review) throw new NotFoundException('Avis introuvable.');
    if (review.userId !== user.id) {
      throw new ForbiddenException('Vous ne pouvez modifier que vos propres avis.');
    }

    if (dto.rating !== undefined) review.rating = dto.rating;
    if (dto.comment !== undefined) review.comment = dto.comment;

    if (dto.images) {
      await this.imageRepo.delete({ reviewId });
      review.images = dto.images.map((url) => this.imageRepo.create({ url }));
    }

    const saved = await this.reviewRepo.save(review);
    await this.recomputeProductRating(review.productId);
    return this.reviewRepo.findOne({
      where: { id: saved.id },
      relations: ['images', 'replies'],
    });
  }

  /** Supprime un avis (propriétaire ou admin). */
  async remove(user: UserEntity, reviewId: string) {
    const review = await this.reviewRepo.findOne({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Avis introuvable.');
    if (review.userId !== user.id && !this.isAdmin(user)) {
      throw new ForbiddenException('Action non autorisée.');
    }

    const productId = review.productId;
    await this.reviewRepo.delete({ id: reviewId });
    await this.recomputeProductRating(productId);
    return { id: reviewId };
  }

  /** Liste paginée des avis approuvés d'un produit. */
  async listForProduct(productId: string, q: QueryReviewsDto) {
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 20));
    const skip = (page - 1) * limit;

    const qb = this.reviewRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.images', 'images')
      .leftJoinAndSelect('r.replies', 'replies')
      .leftJoinAndSelect('r.user', 'user')
      .where('r.productId = :productId', { productId })
      .andWhere('r.status = :st', { st: ReviewStatus.APPROVED });

    if (q.stars) qb.andWhere('r.rating = :stars', { stars: Number(q.stars) });
    if (q.withPhotos === '1' || q.withPhotos === 'true') {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM product_review_images pri WHERE pri.reviewId = r.id)',
      );
    }

    if (q.sort === 'top') {
      qb.orderBy('r.rating', 'DESC').addOrderBy('r.createdAt', 'DESC');
    } else if (q.sort === 'helpful') {
      qb.orderBy('r.helpfulCount', 'DESC').addOrderBy('r.createdAt', 'DESC');
    } else {
      qb.orderBy('r.createdAt', 'DESC');
    }

    qb.skip(skip).take(limit);

    const [data, total] = await qb.getManyAndCount();
    return {
      data,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /** Résumé : moyenne + répartition par étoiles. */
  async summary(productId: string) {
    const rows = await this.reviewRepo
      .createQueryBuilder('r')
      .select('r.rating', 'rating')
      .addSelect('COUNT(*)', 'count')
      .where('r.productId = :productId', { productId })
      .andWhere('r.status = :st', { st: ReviewStatus.APPROVED })
      .groupBy('r.rating')
      .getRawMany<{ rating: number; count: string }>();

    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let total = 0;
    let sum = 0;
    for (const row of rows) {
      const star = Number(row.rating);
      const c = Number(row.count);
      distribution[star] = c;
      total += c;
      sum += star * c;
    }
    const average = total ? Number((sum / total).toFixed(2)) : 0;
    return { average, total, distribution };
  }

  /** Réponse du vendeur (ou admin) à un avis. */
  async reply(user: UserEntity, reviewId: string, dto: ReplyReviewDto) {
    const review = await this.reviewRepo.findOne({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Avis introuvable.');

    const isSeller = !!user.activeCompanyId && user.activeCompanyId === review.companyId;
    if (!isSeller && !this.isAdmin(user)) {
      throw new ForbiddenException("Seule l'entreprise concernée peut répondre à cet avis.");
    }

    const reply = this.replyRepo.create({
      reviewId,
      companyId: review.companyId ?? user.activeCompanyId ?? '',
      authorUserId: user.id,
      message: dto.message,
    });
    return this.replyRepo.save(reply);
  }

  /** Signale un avis (un seul signalement par utilisateur). */
  async report(userId: string, reviewId: string, dto: ReportReviewDto) {
    const review = await this.reviewRepo.findOne({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Avis introuvable.');

    const already = await this.reportRepo.findOne({ where: { reviewId, userId } });
    if (already) return already;

    const report = this.reportRepo.create({ reviewId, userId, reason: dto.reason ?? null });
    return this.reportRepo.save(report);
  }

  // ===================== Modération (admin) =====================

  /** Change le statut d'un avis (approve / reject) et recalcule la note. */
  async setStatus(reviewId: string, status: ReviewStatus) {
    const review = await this.reviewRepo.findOne({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Avis introuvable.');
    review.status = status;
    await this.reviewRepo.save(review);
    await this.recomputeProductRating(review.productId);
    return review;
  }

  /** Liste paginée des avis signalés. */
  async listReported(page = 1, limit = 20) {
    const take = Math.min(100, Math.max(1, Number(limit) || 20));
    const current = Math.max(1, Number(page) || 1);
    const skip = (current - 1) * take;

    const qb = this.reviewRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.images', 'images')
      .where('EXISTS (SELECT 1 FROM product_review_reports rr WHERE rr.reviewId = r.id)')
      .orderBy('r.createdAt', 'DESC')
      .skip(skip)
      .take(take);

    const [data, total] = await qb.getManyAndCount();
    return {
      data,
      pagination: { page: current, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }
}
