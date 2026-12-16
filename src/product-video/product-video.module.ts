import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { ImageProductEntity } from '../products/entities/imageProduct.entity';
import { ProductVideoLikeEntity } from './entities/product-video-like.entity';
import { ProductVideoCommentEntity } from './entities/product-video-comment.entity';
import { ProductVideoCommentLikeEntity } from './entities/product-video-comment-like.entity';
import { ProductVideoViewEntity } from './entities/product-video-view.entity';
import { Product } from '../products/entities/product.entity';

import { FilesModule } from '../files/files.module';
import { ProductVideoService } from './product-video.service';
import { MediaController } from './media.controller';
import { ProductVideoController } from './product-video.controller';

import { VIDEO_PROVIDER_TOKEN } from './providers/video-provider.token';
import { CloudflareStreamProvider } from './providers/cloudflare-stream.provider';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ImageProductEntity,
      ProductVideoLikeEntity,
      ProductVideoCommentEntity,
      ProductVideoCommentLikeEntity,
      ProductVideoViewEntity,
      Product,
    ]),
    HttpModule,
    ConfigModule,
    FilesModule,
  ],
  controllers: [MediaController, ProductVideoController],
  providers: [
    ProductVideoService,
    CloudflareStreamProvider,
    {
      // Sélection du fournisseur vidéo selon VIDEO_PROVIDER (cloudflare par défaut).
      provide: VIDEO_PROVIDER_TOKEN,
      inject: [ConfigService, CloudflareStreamProvider],
      useFactory: (config: ConfigService, cloudflare: CloudflareStreamProvider) => {
        const provider = String(config.get('VIDEO_PROVIDER') ?? 'cloudflare').toLowerCase();
        switch (provider) {
          case 'cloudflare':
          default:
            return cloudflare;
        }
      },
    },
  ],
  exports: [ProductVideoService],
})
export class ProductVideoModule {}
