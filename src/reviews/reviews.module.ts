import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ReviewEntity } from './entities/review.entity';
import { ReviewImageEntity } from './entities/review-image.entity';
import { ReviewReplyEntity } from './entities/review-reply.entity';
import { ReviewReportEntity } from './entities/review-report.entity';

import { Product } from 'src/products/entities/product.entity';
import { OrderItemEntity } from 'src/order-item/entities/order-item.entity';

import { ReviewsService } from './reviews.service';
import { ProductReviewsController, ReviewsController } from './reviews.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ReviewEntity,
      ReviewImageEntity,
      ReviewReplyEntity,
      ReviewReportEntity,
      Product,
      OrderItemEntity,
    ]),
  ],
  controllers: [ProductReviewsController, ReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
