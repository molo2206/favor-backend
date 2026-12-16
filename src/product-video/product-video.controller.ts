import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { createReadStream } from 'fs';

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
    const res = await this.service.feed(user, q.page ?? 1, q.limit, q.type, q.seed, q.countryId);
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

  // ---------- Téléchargement du reel (MP4) ----------
  // 📥 GET /product-videos/:productId/download
  //    - Vidéo prête → redirige (302) vers le fichier MP4 Cloudflare (déclenche le téléchargement).
  //    - MP4 encore en préparation → 202 { ready:false, percentComplete } : le client réessaie.
  @Public()
  @Get(':productId/download')
  async download(
    @CurrentUser() user: UserEntity,
    @Param('productId') productId: string,
    @Res() res: Response,
  ) {
    const info = await this.service.getDownload(productId, user);
    if (!info.ready) {
      return res.status(202).json({ message: 'Vidéo en préparation.', data: info });
    }
    // Ancienne vidéo filigranée à la volée → on sert le fichier local en pièce jointe.
    if (info.localPath) {
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${info.filename}"`);
      const stream = createReadStream(info.localPath);
      stream.on('error', () => {
        if (!res.headersSent) {
          const sep = info.url.includes('?') ? '&' : '?';
          res.redirect(`${info.url}${sep}filename=${encodeURIComponent(info.filename)}`);
        }
      });
      stream.pipe(res);
      return;
    }
    // Vidéo récente (déjà filigranée par Cloudflare) → redirection vers le MP4 Cloudflare.
    const sep = info.url.includes('?') ? '&' : '?';
    return res.redirect(`${info.url}${sep}filename=${encodeURIComponent(info.filename)}`);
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
