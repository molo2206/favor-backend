import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { AuditAction } from 'src/audit/decorator/audit.decorator';
import { ActionType } from 'src/audit/enum/action-type.enum';
import { MealPlanService } from './meal-plan.service';
import { ConfirmMealPlanDayDto, CreateMealPlanDto, MealPlanDayDto, UpdateMealPlanDayDto, UpdateMealPlanDto } from './dto/meal-plan.dto';

/** 🍽️ Programme de repas de la semaine (commandes Restaurant) */
@ApiBearerAuth()
@UseGuards(AuthentificationGuard)
@Controller('meal-plans')
export class MealPlanController {
  constructor(private readonly mealPlans: MealPlanService) { }

  @Post()
  @AuditAction(ActionType.CREATE, 'MealPlan')
  create(@Body() dto: CreateMealPlanDto, @CurrentUser() user: UserEntity) {
    return this.mealPlans.create(dto, user);
  }

  @Get('me')
  listMine(@CurrentUser() user: UserEntity) {
    return this.mealPlans.listMine(user);
  }

  /** Restaurant : repas programmés par les clients (prévision) */
  @Get('restaurant/:companyId/forecast')
  forecast(
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.mealPlans.restaurantForecast(companyId, user, from, to);
  }

  @Get(':id')
  getOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.mealPlans.getOne(id, user);
  }

  @Patch(':id')
  @AuditAction(ActionType.UPDATE, 'MealPlan')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMealPlanDto, @CurrentUser() user: UserEntity) {
    return this.mealPlans.update(id, dto, user);
  }

  @Patch(':id/pause')
  pause(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.mealPlans.setPaused(id, true, user);
  }

  @Patch(':id/resume')
  resume(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.mealPlans.setPaused(id, false, user);
  }

  @Delete(':id')
  @AuditAction(ActionType.DELETE, 'MealPlan')
  end(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.mealPlans.end(id, user);
  }

  @Post(':id/days')
  @AuditAction(ActionType.UPDATE, 'MealPlan')
  addDay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MealPlanDayDto, @CurrentUser() user: UserEntity) {
    return this.mealPlans.addDay(id, dto, user);
  }

  @Patch(':id/days/:dayId')
  @AuditAction(ActionType.UPDATE, 'MealPlan')
  updateDay(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Body() dto: UpdateMealPlanDayDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.mealPlans.updateDay(id, dayId, dto, user);
  }

  @Delete(':id/days/:dayId')
  @AuditAction(ActionType.UPDATE, 'MealPlan')
  removeDay(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Query('allWeeks') allWeeks: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.mealPlans.removeDay(id, dayId, String(allWeeks).toLowerCase() === 'true', user);
  }

  @Post(':id/days/:dayId/confirm')
  @AuditAction(ActionType.CREATE, 'Order')
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('dayId', ParseUUIDPipe) dayId: string,
    @Body() dto: ConfirmMealPlanDayDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.mealPlans.confirmDay(id, dayId, dto, user);
  }

  @Post(':id/days/:dayId/skip')
  @AuditAction(ActionType.UPDATE, 'MealPlan')
  skip(@Param('id', ParseUUIDPipe) id: string, @Param('dayId', ParseUUIDPipe) dayId: string, @CurrentUser() user: UserEntity) {
    return this.mealPlans.skipDay(id, dayId, user);
  }
}
