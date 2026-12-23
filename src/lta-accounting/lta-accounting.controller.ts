import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { LtaAccountingService } from './lta-accounting.service';
import {
  ApplyLtaChargeDto, ApplyLtaChargesBulkDto, CreateLtaChargeTypeDto, CreateLtaRateDto, LtaAccountingSummaryDto,
  UpdateLtaChargeDto, UpdateLtaChargeTypeDto, UpdateLtaRateDto,
} from './dto/lta-accounting.dto';

/**
 * 💰 COMPTABILITÉ DES LTA ET SOUS-LTA — tous les montants en dollars (USD), sans conversion
 *
 *  Tarifs (gain par kg et par ville, propres à chaque entreprise)
 *   GET    /lta-accounting/rates                    mes tarifs (?companyId= pour un SUPER_ADMIN)
 *   POST   /lta-accounting/rates                    { cityId, ratePerKg (USD), transportMode }
 *   PATCH  /lta-accounting/rates/:id
 *   DELETE /lta-accounting/rates/:id
 *
 *  Catalogue des charges (commun ; écriture SUPER_ADMIN)
 *   GET    /lta-accounting/charge-types             (?onlyActive=true&scope=LTA|SUB_LTA)
 *   POST   /lta-accounting/charge-types
 *   PATCH  /lta-accounting/charge-types/:id
 *   DELETE /lta-accounting/charge-types/:id
 *
 *  Charges d'une LTA / sous-LTA (entreprise émettrice ou SUPER_ADMIN)
 *   GET    /lta-accounting/lta/:ltaId/charges
 *   POST   /lta-accounting/lta/:ltaId/charges       { chargeTypeId, amount (USD, obligatoire), allocation, cityName, note }
 *   POST   /lta-accounting/lta/:ltaId/charges/bulk  { charges: [ {…}, {…} ] }  plusieurs charges d'un coup
 *   PATCH  /lta-accounting/lta/:ltaId/charges/:chargeId
 *   DELETE /lta-accounting/lta/:ltaId/charges/:chargeId
 *
 *  Résultat
 *   GET    /lta-accounting/lta/:ltaId/result        résultat par ville (gain − charges)
 *   GET    /lta-accounting/summary                  toutes mes LTA sur une période, par ville
 */
@Controller('lta-accounting')
@UseGuards(AuthentificationGuard)
export class LtaAccountingController {
  constructor(private readonly accounting: LtaAccountingService) {}

  // ---- Tarifs ----
  @Get('rates')
  listRates(@CurrentUser() user: UserEntity, @Query('companyId') companyId?: string) {
    return this.accounting.listRates(user as any, companyId);
  }

  @Post('rates')
  createRate(@Body() dto: CreateLtaRateDto, @CurrentUser() user: UserEntity) {
    return this.accounting.createRate(dto, user as any);
  }

  @Patch('rates/:id')
  updateRate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLtaRateDto, @CurrentUser() user: UserEntity) {
    return this.accounting.updateRate(id, dto, user as any);
  }

  @Delete('rates/:id')
  deleteRate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.accounting.deleteRate(id, user as any);
  }

  // ---- Catalogue des charges ----
  @Get('charge-types')
  listChargeTypes(@Query('onlyActive') onlyActive?: string, @Query('scope') scope?: string) {
    return this.accounting.listChargeTypes({ onlyActive: ['true', '1'].includes(String(onlyActive ?? '')), scope });
  }

  @Post('charge-types')
  createChargeType(@Body() dto: CreateLtaChargeTypeDto, @CurrentUser() user: UserEntity) {
    return this.accounting.createChargeType(dto, user as any);
  }

  @Patch('charge-types/:id')
  updateChargeType(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLtaChargeTypeDto, @CurrentUser() user: UserEntity) {
    return this.accounting.updateChargeType(id, dto, user as any);
  }

  @Delete('charge-types/:id')
  deleteChargeType(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.accounting.deleteChargeType(id, user as any);
  }

  // ---- Résumé (avant les routes lta/:ltaId) ----
  @Get('summary')
  summary(@Query() dto: LtaAccountingSummaryDto, @CurrentUser() user: UserEntity) {
    return this.accounting.summary(dto, user as any);
  }

  // ---- Charges d'une LTA ----
  @Get('lta/:ltaId/charges')
  listCharges(@Param('ltaId', ParseUUIDPipe) ltaId: string, @CurrentUser() user: UserEntity) {
    return this.accounting.listCharges(ltaId, user as any);
  }

  @Post('lta/:ltaId/charges')
  applyCharge(@Param('ltaId', ParseUUIDPipe) ltaId: string, @Body() dto: ApplyLtaChargeDto, @CurrentUser() user: UserEntity) {
    return this.accounting.applyCharge(ltaId, dto, user as any);
  }

  /** Plusieurs charges d'un coup (jusqu'à 50) : toutes enregistrées, ou aucune en cas d'erreur */
  @Post('lta/:ltaId/charges/bulk')
  applyCharges(@Param('ltaId', ParseUUIDPipe) ltaId: string, @Body() dto: ApplyLtaChargesBulkDto, @CurrentUser() user: UserEntity) {
    return this.accounting.applyCharges(ltaId, dto, user as any);
  }

  @Patch('lta/:ltaId/charges/:chargeId')
  updateCharge(
    @Param('ltaId', ParseUUIDPipe) ltaId: string,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @Body() dto: UpdateLtaChargeDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.accounting.updateCharge(ltaId, chargeId, dto, user as any);
  }

  @Delete('lta/:ltaId/charges/:chargeId')
  deleteCharge(@Param('ltaId', ParseUUIDPipe) ltaId: string, @Param('chargeId', ParseUUIDPipe) chargeId: string, @CurrentUser() user: UserEntity) {
    return this.accounting.deleteCharge(ltaId, chargeId, user as any);
  }

  // ---- Résultat ----
  @Get('lta/:ltaId/result')
  result(@Param('ltaId', ParseUUIDPipe) ltaId: string, @CurrentUser() user: UserEntity) {
    return this.accounting.result(ltaId, user as any);
  }
}
