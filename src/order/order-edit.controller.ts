import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { AuditAction } from 'src/audit/decorator/audit.decorator';
import { ActionType } from 'src/audit/enum/action-type.enum';
import { OrderEditService } from './order-edit.service';
import { EditOrderDto } from './dto/edit-order.dto';

/**
 * ✏️ Modification d'une commande EN ATTENTE (31/12/2026)
 *   PATCH /orders/:id/edit             → le client modifie sa commande
 *   PATCH /orders/:id/edit-by-manager  → un gestionnaire modifie pour le client (motif obligatoire)
 *   GET   /orders/:id/edit-history     → historique (le client ou un gestionnaire)
 */
@ApiBearerAuth()
@Controller('orders')
export class OrderEditController {
  constructor(private readonly orderEdit: OrderEditService) { }

  @Patch(':id/edit')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'Order')
  editByClient(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditOrderDto, @CurrentUser() user: UserEntity) {
    return this.orderEdit.editByClient(id, dto, user);
  }

  @Patch(':id/edit-by-manager')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'Order')
  editByManager(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditOrderDto, @CurrentUser() user: UserEntity) {
    return this.orderEdit.editByManager(id, dto, user);
  }

  @Get(':id/edit-history')
  @UseGuards(AuthentificationGuard)
  history(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.orderEdit.history(id, user);
  }
}
