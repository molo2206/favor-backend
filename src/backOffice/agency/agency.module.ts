import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyClient, AgencyProspect } from './entities/agency-people.entity';
import {
  TicketBooking, TicketPassenger, TicketPayment, TicketRefund, TicketSegment, TicketSupplier, TicketingSettings,
} from './entities/ticketing.entity';
import {
  Investor, InvestorTransferLine, OperationInvestor, TransferLedger, TransferOperation,
} from './entities/money-transfer.entity';
import { AgencyService } from './agency.service';
import { TicketingService } from './ticketing.service';
import { MoneyTransferService } from './money-transfer.service';
import { AgencyController, TicketingController, MoneyTransferController } from './agency.controllers';
import { SmsModule } from 'src/users/utility/sms/sms.module';
import { MailModule } from 'src/email/email.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AgencyClient, AgencyProspect,
      TicketSupplier, TicketBooking, TicketSegment, TicketPassenger, TicketPayment, TicketRefund, TicketingSettings,
      Investor, InvestorTransferLine, TransferOperation, OperationInvestor, TransferLedger,
    ]),
    SmsModule,   // envoi message (SMS + WhatsApp) à la création d'un billet
    MailModule,  // envoi e-mail
  ],
  controllers: [AgencyController, TicketingController, MoneyTransferController],
  providers: [AgencyService, TicketingService, MoneyTransferService],
  exports: [AgencyService, TicketingService, MoneyTransferService],
})
export class AgencyModule {}
