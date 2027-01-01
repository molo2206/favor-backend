import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MealPlanEntity } from './entities/meal-plan.entity';
import { MealPlanDayEntity } from './entities/meal-plan-day.entity';
import { MealPlanService } from './meal-plan.service';
import { MealPlanController } from './meal-plan.controller';
import { OrderModule } from 'src/order/order.module';
import { AttributeModule } from 'src/AttributGlobal/attribute.module';

/** 🍽️ Programme de repas de la semaine (commandes Restaurant) */
@Module({
  imports: [TypeOrmModule.forFeature([MealPlanEntity, MealPlanDayEntity]), forwardRef(() => OrderModule), AttributeModule],
  controllers: [MealPlanController],
  providers: [MealPlanService],
  exports: [MealPlanService],
})
export class MealPlanModule { }
