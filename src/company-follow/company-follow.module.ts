import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CompanyFollowEntity } from './entities/company-follow.entity';
import { FollowNotifyQueueEntity } from './entities/follow-notify-queue.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { Product } from 'src/products/entities/product.entity';
import { UserSettingsEntity } from 'src/users/entities/user-settings.entity';

import { CompanyFollowService } from './company-follow.service';
import { NotificationPreferenceService } from './notification-preference.service';
import { FollowNotifyService } from './follow-notify.service';

import { CompanyFollowController } from './company-follow.controller';
import { MeNotificationsController } from './me-notifications.controller';

import { NotificationsModule } from 'src/notification/notifications.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CompanyFollowEntity,
      FollowNotifyQueueEntity,
      CompanyEntity,
      Product,
      UserSettingsEntity,
    ]),
    NotificationsModule, // fournit FcmService
  ],
  controllers: [CompanyFollowController, MeNotificationsController],
  providers: [CompanyFollowService, NotificationPreferenceService, FollowNotifyService],
  exports: [CompanyFollowService, NotificationPreferenceService, FollowNotifyService],
})
export class CompanyFollowModule {}
