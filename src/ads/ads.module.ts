import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// ✅ Briques existantes : notifications, fichiers, paiements FPay / Pawapay
import { NotificationsModule } from 'src/notification/notifications.module';
import { FilesModule } from 'src/files/files.module';
import { FpayModule } from 'src/fpay/fpay.module';
import { PawapayModule } from 'src/pawapay/pawapay.module';
import { Product } from 'src/products/entities/product.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { CategoryEntity } from 'src/category/entities/category.entity';
import { AdPricingPlan } from './entities/ad-pricing-plan.entity';
import { AdCampaign } from './entities/ad-campaign.entity';
import { AdCampaignItem } from './entities/ad-campaign-item.entity';
import { AdPayment } from './entities/ad-payment.entity';
import { AdStatDaily } from './entities/ad-stat-daily.entity';
import { AdAdvertiser } from './entities/ad-advertiser.entity';
import { AdsExternalService } from './services/ads-external.service';
import { AdsExternalAdminController, AdsExternalPublicController } from './ads-external.controller';
import { AdsCommonService } from './services/ads-common.service';
import { AdsServingService } from './services/ads-serving.service';
import { AdsCampaignService } from './services/ads-campaign.service';
import { AdsPaymentService } from './services/ads-payment.service';
import { AdsAdminService } from './services/ads-admin.service';
import { AdsPublicController } from './ads-public.controller';
import { AdsController } from './ads.controller';
import { AdsAdminController } from './ads-admin.controller';

/**
 * Favor Ads : produits sponsorisés, boutiques sponsorisées, bannières, et publicités d'annonceurs EXTERNES.
 * Forfaits de durée payés par FPay / Mobile Money, validation par un admin, statistiques par jour.
 * Global : AdsServingService est utilisé par la recherche des produits.
 */
@Global()
@Module({
  imports: [
    NotificationsModule,
    FilesModule,
    FpayModule,
    PawapayModule,
    TypeOrmModule.forFeature([AdPricingPlan, AdCampaign, AdCampaignItem, AdPayment, AdStatDaily, AdAdvertiser, Product, CompanyEntity, CategoryEntity]),
  ],
  // ⚠️ Public en premier : /ads/public/... avant /ads/campaigns/:id
  controllers: [AdsExternalPublicController, AdsPublicController, AdsExternalAdminController, AdsAdminController, AdsController],
  providers: [AdsCommonService, AdsServingService, AdsCampaignService, AdsPaymentService, AdsAdminService, AdsExternalService],
  exports: [AdsServingService],
})
export class AdsModule { }
