import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsModule } from 'src/notification/notifications.module';
import { FilesModule } from 'src/files/files.module';
import { FpayModule } from 'src/fpay/fpay.module';
import { PawapayModule } from 'src/pawapay/pawapay.module';
import { OrderModule } from 'src/order/order.module';
import { ClientRequisition } from './entities/requisition.entity';
import { ClientRequisitionItem } from './entities/requisition-item.entity';
import { ClientRequisitionOffer } from './entities/requisition-offer.entity';
import { ClientRequisitionPayment } from './entities/requisition-payment.entity';
import { ClientRequisitionEvent } from './entities/requisition-event.entity';
import { RequisitionSupplier } from './entities/requisition-supplier.entity';
import { RequisitionSupplierReview } from './entities/requisition-supplier-review.entity';
import { ClientRequisitionItemSupplier } from './entities/requisition-item-supplier.entity';
import { ClientRequisitionAudio } from './entities/requisition-audio.entity';
import { RequisitionAudioService } from './services/requisition-audio.service';
import { RequisitionSuppliersService } from './services/requisition-suppliers.service';
import { RequisitionsCommonService } from './services/requisitions-common.service';
import { RequisitionsService } from './services/requisitions.service';
import { RequisitionsPaymentService } from './services/requisitions-payment.service';
import { RequisitionsCommercialController, RequisitionsController } from './requisitions.controller';

/** 🛒 Réquisitions des clients : produits demandés en texte libre, offres, paiement en entier, livraison */
@Module({
  imports: [
    NotificationsModule,
    FilesModule,
    FpayModule,
    PawapayModule,
    forwardRef(() => OrderModule),
    TypeOrmModule.forFeature([ClientRequisition, ClientRequisitionItem, ClientRequisitionOffer, ClientRequisitionPayment, ClientRequisitionEvent, RequisitionSupplier, RequisitionSupplierReview, ClientRequisitionItemSupplier, ClientRequisitionAudio]),
  ],
  controllers: [RequisitionsCommercialController, RequisitionsController],
  providers: [RequisitionsCommonService, RequisitionSuppliersService, RequisitionsService, RequisitionsPaymentService, RequisitionAudioService],
})
export class RequisitionsModule {}
