import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { Resource } from 'src/ressource/entity/resource.entity';
import { PawapayModule } from 'src/pawapay/pawapay.module';
import { FpayModule } from 'src/fpay/fpay.module';
import { BackofficeModuleEntity } from './entities/backoffice-module.entity';
import { SubscriptionPlanEntity } from './entities/subscription-plan.entity';
import { PlanModuleEntity } from './entities/plan-module.entity';
import { CompanySubscriptionEntity } from './entities/company-subscription.entity';
import { CompanySubscriptionModuleEntity } from './entities/company-subscription-module.entity';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity';
import { SubscriptionService } from './subscription.service';
import { SubscriptionPaymentService } from './subscription-payment.service';
import { SubscriptionController } from './subscription.controller';
import { SubscriptionAdminController } from './subscription-admin.controller';
import { SubscriptionGuard } from './guards/subscription.guard';

/**
 * 💼 Abonnement back-office : modules (conteneurs de ressources), plans, souscription,
 * paiement (mobile money / F-Pay) et contrôle d'accès global (SubscriptionGuard).
 *
 * Le guard est fourni ET exporté : il est enregistré en APP_GUARD dans AppModule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      BackofficeModuleEntity,
      SubscriptionPlanEntity,
      PlanModuleEntity,
      CompanySubscriptionEntity,
      CompanySubscriptionModuleEntity,
      SubscriptionPaymentEntity,
      Resource,
      CompanyEntity,
    ]),
    PawapayModule,
    FpayModule,
  ],
  controllers: [SubscriptionController, SubscriptionAdminController],
  providers: [SubscriptionService, SubscriptionPaymentService, SubscriptionGuard],
  exports: [SubscriptionService, SubscriptionPaymentService, SubscriptionGuard],
})
export class SubscriptionModule {}
