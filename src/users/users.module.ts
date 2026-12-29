import { AuthThrottleService } from './security/auth-throttle.service';
// apps/users/users.module.ts

import { Module, forwardRef } from '@nestjs/common';  // ✅ AJOUTER forwardRef
import { HttpModule } from '@nestjs/axios';  // ✅ AJOUTER HttpModule
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from './entities/user.entity';
import { UserHasResourceEntity } from './entities/user-has-resource.entity';
import { Resource } from 'src/ressource/entity/resource.entity';
import { OtpEntity } from 'src/otp/entities/otp.entity';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MailModule } from 'src/email/email.module';
import { TauxCompany } from 'src/taux-company/entities/taux-company.entity';
import { SmsHelper } from './utility/helpers/sms.helper';
import { NotificationsModule } from 'src/notification/notifications.module';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { BranchEntity } from 'src/branch/entity/branch.entity';
import { FilesService } from 'src/files/files.service';
import { UserSettingsEntity } from './entities/user-settings.entity';
import { CommonModule } from 'src/libs/common/src/common.module';
import { UserLoyaltyEntity } from './entities/user-loyalty.entity';
import { ReferralEntity } from './entities/referral.entity';
import { FpayModule } from 'src/fpay/fpay.module';
import { OrderEntity } from 'src/order/entities/order.entity';
import { Shipment } from 'src/shipment/entity/shipment.entity';
import { ReservationVehicule } from 'src/voyage/reservations-vehicles/entities/reservations-vehicle.entity';
import { Reservation } from 'src/HotelRoomAvailability/entity/Reservation.entity';
import { Product } from 'src/products/entities/product.entity';
import { SmsModule } from './utility/sms/sms.module';
import { ServiceClientContactsModule } from 'src/backOffice/service-client/contacts/contacts.module';

import { PermissionHelper } from './utility/helpers/permission.helper';
@Module({
  imports: [
    // ✅ AJOUTER HttpModule pour FpayService
    HttpModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => ({
        timeout: 30000,
        maxRedirects: 5,
      }),
    }),
    TypeOrmModule.forFeature([
      UserEntity,
      OtpEntity,
      TauxCompany,
      UserHasResourceEntity,
      Resource,
      CompanyEntity,
      BranchEntity,
      UserSettingsEntity,
      UserLoyaltyEntity,
      ReferralEntity,
      Shipment,
      OrderEntity,
      ReservationVehicule,
      Reservation,
      Product,
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => ({
        secret: config.get<string>('ACCESS_TOKEN_SECRET_KEY'),
        signOptions: { expiresIn: '1h' },
      }),
    }),
    MailModule,
    NotificationsModule,
    CommonModule,
    SmsModule,
    // ✅ Utiliser forwardRef pour éviter la dépendance circulaire
    forwardRef(() => FpayModule),
    // ✅ Fournit ServiceClientContactsService injecté par UsersController
    ServiceClientContactsModule,
  ],
  controllers: [UsersController],
  providers: [
    UsersService,
    AuthThrottleService, // 🛡️ limite de tentatives (connexion, codes OTP)
    PermissionHelper, // ✅ recherche par téléphone : permission SHIPMENTS des agents
    SmsHelper,
    FilesService,
    // ❌ SUPPRIMER FpayService des providers (il est fourni par FpayModule)
    // FpayService,  // ← SUPPRIMER
  ],
  exports: [
    UsersService,
    TypeOrmModule.forFeature([UserEntity, OtpEntity]),
    // ❌ SUPPRIMER FpayService des exports (il est exporté par FpayModule)
    // FpayService,  // ← SUPPRIMER
  ],
})
export class UsersModule { }
