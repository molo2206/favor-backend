import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';

import { AuthentificationGuard } from '../users/utility/guards/authentification.guard';
import { CurrentUser } from '../users/utility/decorators/current-user-decorator';
import { UserEntity } from '../users/entities/user.entity';
import { FilesService } from '../files/files.service';
import { ProductVideoService } from './product-video.service';
import { ProductVideoVisibility } from './enum/product-video.enum';

const IMAGE_MIME = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'];

/**
 * Routes MÉDIAS séparées de la création de produit, pour ne pas ralentir le traitement :
 *  - les IMAGES sont stockées sur le serveur (FilesService),
 *  - les VIDÉOS partent vers Cloudflare (upload direct, le serveur ne traite pas le fichier).
 * Le front uploade d'abord ses médias ici, puis crée le produit en passant les références.
 */
@Controller('media')
export class MediaController {
  constructor(
    private readonly filesService: FilesService,
    private readonly videoService: ProductVideoService,
  ) {}

  // ============================================================
  // ✅ ROUTE UNIQUE — médias du produit (images + préparation vidéo)
  //    multipart : champ "images" (0..30) + champs texte :
  //      withVideo = "true" pour préparer l'upload vidéo Cloudflare
  //      caption?, visibility?, productId?
  //    Réponse : { urls: [...], video: { videoId, providerUid, uploadUrl } | null }
  //    → le mobile envoie ensuite le FICHIER vidéo directement vers video.uploadUrl (tus),
  //      puis crée le produit avec imageUrls + videoUid (= providerUid).
  // ============================================================
  @Post('product-media')
  @UseGuards(AuthentificationGuard)
  @UseInterceptors(FilesInterceptor('images', 30))
  async uploadProductMedia(
    @CurrentUser() user: UserEntity,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: any,
  ) {
    // 1) Images → serveur (meilleure qualité : 1440px au lieu de 700px)
    let urls: string[] = [];
    if (files && files.length) {
      const nonImage = files.find((f) => !IMAGE_MIME.includes(f.mimetype));
      if (nonImage) {
        throw new BadRequestException('Le champ "images" n’accepte que des images (la vidéo part vers Cloudflare).');
      }
      // Filigrane « Favor Help » (désactivable via WATERMARK_ENABLED=false, texte via WATERMARK_TEXT)
      const watermarkText =
        String(process.env.WATERMARK_ENABLED ?? 'true').toLowerCase() === 'false'
          ? undefined
          : process.env.WATERMARK_TEXT || 'Favor Help';
      const results = await this.filesService.uploadFilesDetailed(files, 'product', {
        imageMaxWidth: 1440,
        imageQuality: 85,
        imageMaxSizeKB: 600,
        watermarkText,
      });
      urls = results.map((r) => r.url).filter(Boolean);
    }

    // 2) Vidéo → préparation de l'upload direct Cloudflare (optionnel)
    //    withVideo = "true" et videoSize = taille du fichier en octets (requis pour TUS résumable).
    let video: any = null;
    const withVideo = body?.withVideo === true || String(body?.withVideo ?? '').toLowerCase() === 'true';
    if (withVideo) {
      const visibility = body?.visibility as ProductVideoVisibility | undefined;
      const fileSizeBytes = Number(body?.videoSize) > 0 ? Number(body.videoSize) : undefined;
      video = await this.videoService.createDirectUpload(user, {
        productId: body?.productId || undefined,
        caption: body?.caption || undefined,
        visibility,
        fileSizeBytes,
      });
    }

    return { message: 'Médias produit prêts.', data: { urls, video } };
  }

  // --- Statut (fallback si le webhook est manqué) ---
  @Get('product-video/status/:productId')
  @UseGuards(AuthentificationGuard)
  async videoStatus(@Param('productId') productId: string) {
    const video = await this.videoService.refreshStatus(productId);
    if (!video) return { message: 'Aucune vidéo pour ce produit.', data: null };
    return {
      message: 'Statut vidéo.',
      data: { id: video.id, status: video.videoStatus, hlsUrl: video.hlsUrl, thumbnailUrl: video.thumbnailUrl },
    };
  }

  // --- WEBHOOK Cloudflare (public, signature vérifiée sur le corps BRUT) ---
  @Post('product-video/webhook')
  async webhook(@Req() req: Request) {
    const rawBody: Buffer = (req as any).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const signature =
      (req.headers['webhook-signature'] as string) ||
      (req.headers['Webhook-Signature'] as unknown as string);
    await this.videoService.handleWebhook(rawBody, req.body, signature);
    return { received: true };
  }
}
