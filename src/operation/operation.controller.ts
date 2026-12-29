import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize-roles.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  ParseUUIDPipe,
  DefaultValuePipe,
  ParseIntPipe, UseGuards, ForbiddenException,
} from '@nestjs/common';
import { OperationService } from './operation.service';
import { UpdateOperationStatusDto } from './dto/update-operation-status.dto';
import { OperationStatus } from './enum/operation.status.enum';
import { PaymentMethod } from './enum/payment-method.enum';

// 🛡️ Revue des routes ouvertes (28/12/2026) : connexion obligatoire, réservé à l'administration
@UseGuards(AuthentificationGuard)
@AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
@Controller('operations')
export class OperationController {
  constructor(private readonly operationService: OperationService) {}

  /** 🛡️ Ses propres opérations seulement (ADMIN / SUPER_ADMIN : toutes) */
  private static assertSelfOrAdmin(me: any, userId: string) {
    const role = String(me?.role ?? '').toUpperCase();
    if (!me || (me.id !== userId && role !== 'ADMIN' && role !== 'SUPER_ADMIN')) {
      throw new ForbiddenException('Accès refusé.');
    }
  }

  @Get()
  findAll(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('userId') userId?: string,
    @Query('status') status?: OperationStatus,
    @Query('paymentMethod') paymentMethod?: PaymentMethod,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.operationService.findAll(page, limit, {
      userId,
      status,
      paymentMethod,
      startDate: startDate ? new Date(startDate) : undefined,
      endDate: endDate ? new Date(endDate) : undefined,
    });
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.operationService.findOne(id);
  }

  @Get('user/:userId')
  @AuthorizeRoles(['CUSTOMER', 'ADMIN', 'SUPER_ADMIN']) // tout compte connecté : vérifié ci-dessous (soi-même ou admin)
  findByUser(@Param('userId', ParseUUIDPipe) userId: string, @CurrentUser() me: any) {
    OperationController.assertSelfOrAdmin(me, userId);
    return this.operationService.findByUser(userId);
  }

  @Get('shipment/:shipmentId')
  findByShipment(@Param('shipmentId', ParseUUIDPipe) shipmentId: string) {
    return this.operationService.findByShipment(shipmentId);
  }

  @Get('hotel-reservation/:hotelReservationId')
  findByHotelReservation(@Param('hotelReservationId', ParseUUIDPipe) hotelReservationId: string) {
    return this.operationService.findByHotelReservation(hotelReservationId);
  }

  @Get('reservation/:reservationId')
  findByReservation(@Param('reservationId', ParseUUIDPipe) reservationId: string) {
    return this.operationService.findByReservation(reservationId);
  }

  @Get('balance/:userId')
  @AuthorizeRoles(['CUSTOMER', 'ADMIN', 'SUPER_ADMIN']) // tout compte connecté : vérifié ci-dessous (soi-même ou admin)
  getUserBalance(@Param('userId', ParseUUIDPipe) userId: string, @CurrentUser() me: any) {
    OperationController.assertSelfOrAdmin(me, userId);
    return this.operationService.getUserBalance(userId);
  }

  @Get('statistics')
  getStatistics(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.operationService.getStatistics(
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOperationStatusDto,
  ) {
    return this.operationService.updateStatus(id, dto);
  }

  @Patch(':id/cancel')
  cancelOperation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('reason') reason?: string,
  ) {
    return this.operationService.cancelOperation(id, reason);
  }

  @Delete(':id')
  deleteOperation(@Param('id', ParseUUIDPipe) id: string) {
    return this.operationService.deleteOperation(id);
  }
}