import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { CancelShipmentPaymentDto, CreateShipmentPartialPaymentDto, ShipmentPaymentsQueryDto } from './dto/shipment-partial-payment.dto';
import { ShipmentPaymentsService } from './shipment-payments.service';

const langOf = (req: any) => (String(req?.headers?.['accept-language'] || 'fr').slice(0, 2).toLowerCase() === 'en' ? 'en' : 'fr');

/**
 * 💵 PAIEMENTS PARTIELS DE L'EXPÉDITION (montant dû = shippingPrice, devise du shipment)
 *   GET  /shipments/payments                         TOUS les versements (admin) : ?from=&to=&branchId=&method=&status=SUCCESS|CANCELLED|ALL
 *                                                    &currency=&search=&collectedById=&page=&limit= + totaux (devise, branche, mode)
 *   GET  /shipments/:id/payments                     résumé (dû, payé, reste, état) + versements + total par branche
 *   GET  /shipments/:id/payments/branches            toutes les branches, à choisir
 *   POST /shipments/:id/payments                     multipart : amount, branchId, method (MANUAL | MOBILE_MONEY), provider, phone, reference, note,
 *                                                    proof (capture : obligatoire pour MOBILE_MONEY)
 *                                                    → admin Help (ADMIN / SUPER_ADMIN)
 *   POST /shipments/:id/payments/:paymentId/cancel   { reason } annuler un versement (ADMIN / SUPER_ADMIN)
 */
@Controller('shipments')
@UseGuards(AuthentificationGuard)
export class ShipmentPaymentsController {
  constructor(private readonly payments: ShipmentPaymentsService) {}

  /** Tous les versements (admin) — déclarée avant ':id' */
  @Get('payments')
  listAll(@Query() q: ShipmentPaymentsQueryDto, @CurrentUser() user: UserEntity) {
    return this.payments.listAll(q, user);
  }

  @Get(':id/payments')
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.payments.list(id, user);
  }

  @Get(':id/payments/branches')
  branches(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.payments.branches(id, user);
  }

  @Post(':id/payments')
  @UseInterceptors(FileInterceptor('proof', { limits: { fileSize: 10 * 1024 * 1024 } }))
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateShipmentPartialPaymentDto,
    @UploadedFile() proof: Express.Multer.File | undefined,
    @CurrentUser() user: UserEntity,
    @Req() req: any,
  ) {
    return this.payments.create(id, dto, proof, user, langOf(req));
  }

  @Post(':id/payments/:paymentId/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @Body() dto: CancelShipmentPaymentDto, @CurrentUser() user: UserEntity) {
    return this.payments.cancel(id, paymentId, dto, user);
  }
}
