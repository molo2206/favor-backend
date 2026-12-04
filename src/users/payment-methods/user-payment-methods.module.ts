import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { I18nModule } from 'src/libs/common/src';
import { UserPaymentMethodEntity } from './entities/user-payment-method.entity';
import { UserPaymentMethodsService } from './user-payment-methods.service';
import { UserPaymentMethodsController } from './user-payment-methods.controller';
import { PawapayModule } from 'src/pawapay/pawapay.module';

/** ✅ Moyens de paiement des utilisateurs (Mobile Money, FPay, Cash) — utilisable partout (global) */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([UserPaymentMethodEntity]), I18nModule, PawapayModule],
  controllers: [UserPaymentMethodsController],
  providers: [UserPaymentMethodsService],
  exports: [UserPaymentMethodsService],
})
export class UserPaymentMethodsModule { }
