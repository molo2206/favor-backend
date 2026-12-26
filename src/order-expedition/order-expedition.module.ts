// src/order-expedition/order-expedition.module.ts
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrderExpeditionGroupEntity } from './order-expedition-group.entity';
import { OrderExpeditionService } from './order-expedition.service';
import { OrderExpeditionSubscriber } from './order-expedition.subscriber';
import { OrderExpeditionController } from './order-expedition.controller';
import { SupplyCoreModule } from 'src/supply/supply-core.module';
import { NotificationsModule } from 'src/notification/notifications.module';

/** 📦 Groupes d'expédition des commandes SHOP (un colis par ville de départ) */
@Module({
  imports: [TypeOrmModule.forFeature([OrderExpeditionGroupEntity]), SupplyCoreModule, forwardRef(() => NotificationsModule)],
  controllers: [OrderExpeditionController],
  providers: [OrderExpeditionService, OrderExpeditionSubscriber],
  exports: [OrderExpeditionService],
})
export class OrderExpeditionModule {}
