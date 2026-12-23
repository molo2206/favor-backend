import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LtaCityRateEntity } from './entities/lta-city-rate.entity';
import { LtaChargeTypeEntity } from './entities/lta-charge-type.entity';
import { LtaChargeEntity } from './entities/lta-charge.entity';
import { LtaAccountingService } from './lta-accounting.service';
import { LtaAccountingController } from './lta-accounting.controller';

/** 💰 Comptabilité des LTA et sous-LTA : gain par kg et par ville, charges dynamiques, résultat par ville */
@Module({
  imports: [TypeOrmModule.forFeature([LtaCityRateEntity, LtaChargeTypeEntity, LtaChargeEntity])],
  controllers: [LtaAccountingController],
  providers: [LtaAccountingService],
  exports: [LtaAccountingService],
})
export class LtaAccountingModule {}
