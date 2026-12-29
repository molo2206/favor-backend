import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from 'src/users/entities/user.entity';
import { OtpEntity } from 'src/otp/entities/otp.entity';
import { MailModule } from 'src/email/email.module';
import { SecurityAlertService } from './security-alert.service';
import { AdminTwoFactorService } from './admin-two-factor.service';
import { LoyaltyGuardService } from './loyalty-guard.service';
import { SecurityMonitorService } from './security-monitor.service';
import { SecurityController } from './security.controller';

/**
 * 🛡️ Sécurité (module global) : alertes, double authentification admin, fidélité sous contrôle,
 *    surveillance des comptes admin, copie nocturne du journal d'audit, tableau de bord SUPER_ADMIN.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, OtpEntity]), MailModule],
  providers: [SecurityAlertService, AdminTwoFactorService, LoyaltyGuardService, SecurityMonitorService],
  controllers: [SecurityController],
  exports: [SecurityAlertService, AdminTwoFactorService, LoyaltyGuardService],
})
export class SecurityModule {}
