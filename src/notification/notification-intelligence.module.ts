import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationIntelligenceService } from './notification-intelligence.service';
import { PushNotificationLog } from './entities/push-notification-log.entity';
import { UserGeoInterest } from './entities/user-geo-interest.entity';
import { UserSettingsEntity } from '../users/entities/user-settings.entity';

/**
 * 🧠 Module GLOBAL : NotificationIntelligenceService injectable partout
 *  (crons, produits, commandes, expéditions…) sans réimporter le module.
 *  Permet notamment d'appeler recordCountry(...) depuis les flux métier (Phase 3).
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([PushNotificationLog, UserGeoInterest, UserSettingsEntity])],
  providers: [NotificationIntelligenceService],
  exports: [NotificationIntelligenceService],
})
export class NotificationIntelligenceModule {}
