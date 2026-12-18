import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthentificationGuard } from '../users/utility/guards/authentification.guard';
import { CurrentUser } from '../users/utility/decorators/current-user-decorator';
import { Public } from '../users/utility/decorators/public.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { UserRole } from '../users/enum/user-role-enum';

import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';
import { ReplyReviewDto } from './dto/reply-review.dto';
import { ReportReviewDto } from './dto/report-review.dto';
import { QueryReviewsDto } from './dto/query-reviews.dto';
import { ReviewStatus } from './entities/review.entity';

/**
 * ⭐ Avis d'un produit — routes imbriquées sous /products/:productId/reviews.
 */
@UseGuards(AuthentificationGuard)
@Controller('products')
export class ProductReviewsController {
  constructor(private readonly service: ReviewsService) {}

  /** Laisser un avis (achat vérifié requis). */
  @Post(':productId/reviews')
  async create(
    @CurrentUser() user: UserEntity,
    @Param('productId') productId: string,
    @Body() dto: CreateReviewDto,
  ) {
    const data = await this.service.create(user, productId, dto);
    return { message: 'Avis publié.', data };
  }

  /** Liste paginée des avis (public). */
  @Public()
  @Get(':productId/reviews')
  async list(@Param('productId') productId: string, @Query() q: QueryReviewsDto) {
    const res = await this.service.listForProduct(productId, q);
    return { message: 'Liste des avis.', ...res };
  }

  /** Résumé : moyenne + répartition par étoiles (public). */
  @Public()
  @Get(':productId/reviews/summary')
  async summary(@Param('productId') productId: string) {
    const data = await this.service.summary(productId);
    return { message: 'Résumé des avis.', data };
  }
}

/**
 * ⭐ Opérations sur un avis précis — routes sous /reviews.
 */
@UseGuards(AuthentificationGuard)
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly service: ReviewsService) {}

  private assertAdmin(user: UserEntity) {
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Réservé aux administrateurs.');
    }
  }

  /** Modifier son propre avis. */
  @Patch(':id')
  async update(
    @CurrentUser() user: UserEntity,
    @Param('id') id: string,
    @Body() dto: UpdateReviewDto,
  ) {
    const data = await this.service.update(user, id, dto);
    return { message: 'Avis mis à jour.', data };
  }

  /** Supprimer son avis (ou admin). */
  @Delete(':id')
  async remove(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    const data = await this.service.remove(user, id);
    return { message: 'Avis supprimé.', data };
  }

  /** Réponse du vendeur. */
  @Post(':id/reply')
  async reply(
    @CurrentUser() user: UserEntity,
    @Param('id') id: string,
    @Body() dto: ReplyReviewDto,
  ) {
    const data = await this.service.reply(user, id, dto);
    return { message: 'Réponse publiée.', data };
  }

  /** Signaler un avis. */
  @Post(':id/report')
  async report(
    @CurrentUser() user: UserEntity,
    @Param('id') id: string,
    @Body() dto: ReportReviewDto,
  ) {
    const data = await this.service.report(user.id, id, dto);
    return { message: 'Avis signalé.', data };
  }

  // ===================== Modération (admin) =====================

  /** Approuver un avis. */
  @Patch(':id/approve')
  async approve(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    this.assertAdmin(user);
    const data = await this.service.setStatus(id, ReviewStatus.APPROVED);
    return { message: 'Avis approuvé.', data };
  }

  /** Rejeter un avis. */
  @Patch(':id/reject')
  async reject(@CurrentUser() user: UserEntity, @Param('id') id: string) {
    this.assertAdmin(user);
    const data = await this.service.setStatus(id, ReviewStatus.REJECTED);
    return { message: 'Avis rejeté.', data };
  }

  /** Liste des avis signalés (admin). */
  @Get('reported/list')
  async reported(
    @CurrentUser() user: UserEntity,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.assertAdmin(user);
    const res = await this.service.listReported(Number(page) || 1, Number(limit) || 20);
    return { message: 'Avis signalés.', ...res };
  }
}
