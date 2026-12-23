import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsModule } from 'src/notification/notifications.module';
import { FilesModule } from 'src/files/files.module';
import { FpayModule } from 'src/fpay/fpay.module';
import { PawapayModule } from 'src/pawapay/pawapay.module';
import { ClientRequisition } from './entities/requisition.entity';
import { ClientRequisitionItem } from './entities/requisition-item.entity';
import { ClientRequisitionOffer } from './entities/requisition-offer.entity';
import { ClientRequisitionPayment } from './entities/requisition-payment.entity';
import { ClientRequisitionEvent } from './entities/requisition-event.entity';
import { RequisitionSupplier } from './entities/requisition-supplier.entity';
import { RequisitionSupplierReview } from './entities/requisition-supplier-review.entity';
import { ClientRequisitionItemSupplier } from './entities/requisition-item-supplier.entity';
import { RequisitionSuppliersService } from './services/requisition-suppliers.service';
import { RequisitionsCommonService } from './services/requisitions-common.service';
import { RequisitionsService } from './services/requisitions.service';
import { RequisitionsPaymentService } from './services/requisitions-payment.service';
import { RequisitionsAdminController, RequisitionsCommercialController, RequisitionsController, CommercialRequisitionSuppliersController } from './requisitions.controller';

/** 🛒 Réquisitions des clients : produits demandés en texte libre, offres, paiement en entier, livraison */
@Module({
  imports: [
    NotificationsModule,
    FilesModule,
    FpayModule,
    PawapayModule,
    TypeOrmModule.forFeature([ClientRequisition, ClientRequisitionItem, ClientRequisitionOffer, ClientRequisitionPayment, ClientRequisitionEvent, RequisitionSupplier, RequisitionSupplierReview, ClientRequisitionItemSupplier]),
  ],
  controllers: [RequisitionsAdminController, CommercialRequisitionSuppliersController, RequisitionsCommercialController, RequisitionsController],
  providers: [RequisitionsCommonService, RequisitionSuppliersService, RequisitionsService, RequisitionsPaymentService],
})
export class RequisitionsModule {}
