import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RoomAvailability } from 'src/HotelRoomAvailability/entity/RoomAvailability.entity';
import { UserEntity } from 'src/users/entities/user.entity';
import { I18nService } from 'src/libs/common/src';
import { SubscriptionModule } from 'src/subscription/subscription.module';
import { CompanyDashboardService } from './company-dashboard.service';
import { CompanyDashboardController } from './company-dashboard.controller';

/** ✅ Tableau de bord de l'entreprise active (par type d'entreprise + modules d'abonnement possédés) */
@Module({
  imports: [
    TypeOrmModule.forFeature([RoomAvailability, UserEntity]),
    SubscriptionModule, // ✅ pour filtrer le dashboard selon les modules possédés
  ],
  providers: [CompanyDashboardService, I18nService],
  controllers: [CompanyDashboardController],
})
export class CompanyDashboardModule { }
