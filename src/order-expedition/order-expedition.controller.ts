// src/order-expedition/order-expedition.controller.ts
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { OrderExpeditionService } from './order-expedition.service';
import { ChooseExpeditionCompanyDto, ConvertGroupToShipmentDto, ReceiveVendorDto, SetHandoverDto, ShippingCompaniesQueryDto } from './order-expedition.dto';

/**
 * 📦 EXPÉDITION DES COMMANDES SHOP (vendeurs éloignés de l'adresse de livraison)
 *   GET   /order-expeditions/shipping-companies?search=                        entreprises d'expédition
 *   GET   /order-expeditions/:orderId                                          groupes, vendeurs, colis, frais
 *   PATCH /order-expeditions/:orderId/groups/:groupId/company                  { shippingCompanyId } client ou gestionnaire
 *   PATCH /order-expeditions/:orderId/sub-orders/:subOrderId/handover          { mode: DROP_OFF | PICKUP }
 *   POST  /order-expeditions/:orderId/groups/:groupId/convert-to-shipment      { mode: DIRECT | SUPPLY, weight, shippingPrice, shippingCompanyId, note }
 *   POST  /order-expeditions/:orderId/groups/:groupId/receive/:subOrderId      réception (entreprise d'expédition)
 */
@Controller('order-expeditions')
@UseGuards(AuthentificationGuard)
export class OrderExpeditionController {
  constructor(private readonly expedition: OrderExpeditionService) {}

  @Get('shipping-companies')
  companies(@Query() q: ShippingCompaniesQueryDto) {
    return this.expedition.shippingCompanies(q.search);
  }

  @Get(':orderId')
  list(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUser() user: UserEntity) {
    return this.expedition.listForOrder(orderId, user);
  }

  @Patch(':orderId/groups/:groupId/company')
  choose(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: ChooseExpeditionCompanyDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.expedition.chooseCompany(orderId, groupId, dto.shippingCompanyId, user);
  }

  @Patch(':orderId/sub-orders/:subOrderId/handover')
  handover(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('subOrderId', ParseUUIDPipe) subOrderId: string,
    @Body() dto: SetHandoverDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.expedition.setHandover(orderId, subOrderId, dto.mode, user);
  }

  /** « Transformer en shipment » à la main : directement (défaut) ou par supply */
  @Post(':orderId/groups/:groupId/convert-to-shipment')
  convert(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: ConvertGroupToShipmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.expedition.convertGroup(orderId, groupId, dto, user);
  }

  @Post(':orderId/groups/:groupId/receive/:subOrderId')
  receive(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('subOrderId', ParseUUIDPipe) subOrderId: string,
    @Body() dto: ReceiveVendorDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.expedition.receiveVendor(orderId, groupId, subOrderId, user, dto.note);
  }
}
