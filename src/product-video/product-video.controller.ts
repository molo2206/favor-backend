import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
} from '@nestjs/common';

import { AuthentificationGuard } from '../users/utility/guards/authentification.guard';
import { Public } from '../users/utility/decorators/public.decorator';
import { CurrentUser } from '../users/utility/decorators/current-user-decorator';
import { UserEntity } from '../users/entities/user.entity';
import { ProductVideoService } from './product-video.service';
import { CreateCommentDto, FeedQueryDto, CommentsSettingsDto } from './dto/product-video.dto';

/**
 * Engagement façon TikTok — TOUT tourne autour du PRODUIT :
 * j'aime, commentaires, réponses, vues, partages + modération propriétaire.
 * La vidéo (fichier) du produit vit dans image_product_entity.
 */
@Controller('product-videos')
@UseGuards(AuthentificationGuard)
export class ProductVideoController {
  constructor(private readonly service: ProductVideoService) {}

  // ---------- Lecture (PUBLIQUE : visible sans compte) ----------
  @Public()
  @Get('feed')
  async feed(@CurrentUser() user: UserEntity, @Query() q: FeedQueryDto) {
    const res = await this.service.feed(user, q.page ?? 1, q.limit, q.type);
    return { message: 'Feed vidéos.', data: res };
  }

  // ---------- Commentaires globaux (réponses / like / suppression) ----------
  @Get('comments/:commentId/replies')
  async listReplies(
    @CurrentUser() user: UserEntity,
    @Param('commentId') commentId: string,
    @Query() q: FeedQueryDto,
  ) {
    const data = await this.service.listReplies(commentId, user, q.page ?? 1, q.limit ?? 20);
    return { message: 'Réponses.', data };
  }

  @Post('comments/:commentId/like')
  async toggleCommentLike(@CurrentUser() user: UserEntity, @Param('commentId') commentId: string) {
    const data = await this.service.toggleCommentLike(commentId, user);
    return { message: data.liked ? 'Aimé.' : 'Like retiré.', data };
  }

  @Delete('comments/:commentId')
  async deleteComment(@CurrentUser() user: UserEntity, @Param('commentId') commentId: string) {
    const data = await this.service.deleteComment(commentId, user);
    return { message: 'Commentaire supprimé.', data };
  }

  // ---------- Détail produit (PUBLIQUE) ----------
  @Public()
  @Get(':productId')
  async getOne(@CurrentUser() user: UserEntity, @Param('productId') productId: string) {
    const data = await this.service.getOne(productId, user);
    return { message: 'Vidéo du produit.', data };
  }

  // ---------- Likes produit ----------
  @Post(':productId/like')
  async toggleLike(@CurrentUser() user: UserEntity, @Param('productId') productId: string) {
    const data = await this.service.toggleLike(productId, user);
    return { message: data.liked ? 'Aimé.' : 'Like retiré.', data };
  }

  // ---------- Vues & partages ----------
  @Post(':productId/view')
  async view(@CurrentUser() user: UserEntity, @Param('productId') productId: string) {
    const data = await this.service.registerView(productId, user);
    return { message: 'Vue enregistrée.', data };
  }

  @Post(':productId/share')
  async share(@Param('productId') productId: string) {
    const data = await this.service.registerShare(productId);
    return { message: 'Partage enregistré.', data };
  }

  // ---------- Commentaires du produit ----------
  @Get(':productId/comments')
  async listComments(
    @CurrentUser() user: UserEntity,
    @Param('productId') productId: string,
    @Query() q: FeedQueryDto,
  ) {
    const data = await this.service.listComments(productId, user, q.page ?? 1, q.limit ?? 20);
    return { message: 'Commentaires.', data };
  }

  @Post(':productId/comments')
  async addComment(
    @CurrentUser() user: UserEntity,
    @Param('productId') productId: string,
    @Body() dto: CreateCommentDto,
  ) {
    const data = await this.service.addComment(productId, user, dto.content, dto.parentId);
    return { message: 'Commentaire ajouté.', data };
  }

  // ---------- Réactions / modération PROPRIÉTAIRE ----------
  @Patch(':productId/comments-settings')
  async commentsSettings(
    @CurrentUser() user: UserEntity,
    @Param('productId') productId: string,
    @Body() dto: CommentsSettingsDto,
  ) {
    const data = await this.service.setCommentsEnabled(productId, user, dto.commentsEnabled !== false);
    return { message: 'Réglage des commentaires mis à jour.', data };
  }

  @Post(':productId/comments/:commentId/pin')
  async pin(
    @CurrentUser() user: UserEntity,
    @Param('productId') productId: string,
    @Param('commentId') commentId: string,
    @Body('pinned') pinned?: boolean,
  ) {
    const data = await this.service.pinComment(productId, commentId, user, pinned !== false);
    return { message: data.pinned ? 'Commentaire épinglé.' : 'Épingle retirée.', data };
  }

  @Post(':productId/comments/:commentId/heart')
  async heart(
    @CurrentUser() user: UserEntity,
    @Param('productId') productId: string,
    @Param('commentId') commentId: string,
    @Body('hearted') hearted?: boolean,
  ) {
    const data = await this.service.heartComment(productId, commentId, user, hearted !== false);
    return { message: data.heartedByOwner ? 'Cœur du créateur ajouté.' : 'Cœur retiré.', data };
  }

  @Delete(':productId/video')
  async deleteVideo(@CurrentUser() user: UserEntity, @Param('productId') productId: string) {
    const data = await this.service.deleteVideo(productId, user);
    return { message: 'Vidéo supprimée.', data };
  }
}
