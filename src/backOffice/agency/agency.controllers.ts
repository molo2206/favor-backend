import {
  Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AgencyService } from './agency.service';
import { TicketingService } from './ticketing.service';
import { MoneyTransferService } from './money-transfer.service';

const u = (req: Request) => (req as any).currentUser;

// ========================= CLIENTS & PROSPECTS AGENCE =========================
@Controller('agency')
@UseGuards(AuthentificationGuard)
export class AgencyController {
  constructor(private readonly agency: AgencyService) {}

  // --- Clients ---
  @Post('clients') createClient(@Body() dto: any, @Req() req: Request) { return this.agency.createClient(dto, u(req)); }
  @Get('clients') listClients(@Query() q: any, @Req() req: Request) { return this.agency.listClients(q, u(req)); }
  @Get('clients/:id') getClient(@Param('id') id: string, @Req() req: Request) { return this.agency.getClient(id, u(req)); }
  @Patch('clients/:id') updateClient(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.agency.updateClient(id, dto, u(req)); }
  @Delete('clients/:id') removeClient(@Param('id') id: string, @Req() req: Request) { return this.agency.removeClient(id, u(req)); }

  // --- Prospects ---
  @Post('prospects') createProspect(@Body() dto: any, @Req() req: Request) { return this.agency.createProspect(dto, u(req)); }
  @Get('prospects') listProspects(@Query() q: any, @Req() req: Request) { return this.agency.listProspects(q, u(req)); }
  @Get('prospects/:id') getProspect(@Param('id') id: string, @Req() req: Request) { return this.agency.getProspect(id, u(req)); }
  @Patch('prospects/:id') updateProspect(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.agency.updateProspect(id, dto, u(req)); }
  @Delete('prospects/:id') removeProspect(@Param('id') id: string, @Req() req: Request) { return this.agency.removeProspect(id, u(req)); }
  @Post('prospects/:id/convert') convert(@Param('id') id: string, @Req() req: Request) { return this.agency.convertProspect(id, u(req)); }
}

// ========================= BILLETTERIE =========================
@Controller('ticketing')
@UseGuards(AuthentificationGuard)
export class TicketingController {
  constructor(private readonly ticketing: TicketingService) {}

  // Paramètre : frais de la plateforme (le reste = agence)
  @Get('settings') getSettings(@Req() req: Request) { return this.ticketing.getSettings(u(req)); }
  @Post('settings') upsertSettings(@Body() dto: any, @Req() req: Request) { return this.ticketing.upsertSettings(dto, u(req)); }

  @Post('suppliers') createSupplier(@Body() dto: any, @Req() req: Request) { return this.ticketing.createSupplier(dto, u(req)); }
  @Get('suppliers') listSuppliers(@Req() req: Request) { return this.ticketing.listSuppliers(u(req)); }
  @Get('suppliers/:id') getSupplier(@Param('id') id: string, @Req() req: Request) { return this.ticketing.getSupplier(id, u(req)); }
  @Patch('suppliers/:id') updateSupplier(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.ticketing.updateSupplier(id, dto, u(req)); }

  @Post('bookings') createBooking(@Body() dto: any, @Req() req: Request) { return this.ticketing.createBooking(dto, u(req)); }
  @Get('bookings') listBookings(@Query() q: any, @Req() req: Request) { return this.ticketing.listBookings(q, u(req)); }
  @Get('dashboard') dashboard(@Req() req: Request) { return this.ticketing.dashboard(u(req)); }
  @Get('bookings/:id') getBooking(@Param('id') id: string, @Req() req: Request) { return this.ticketing.getBooking(id, u(req)); }
  @Patch('bookings/:id') updateBooking(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.ticketing.updateBooking(id, dto, u(req)); }
  @Post('bookings/:id/payments') addPayment(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.ticketing.addPayment(id, dto, u(req)); }
  @Post('bookings/:id/refund') refund(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.ticketing.refund(id, dto, u(req)); }
}

// ========================= TRANSFERT D'ARGENT =========================
@Controller('transfers')
@UseGuards(AuthentificationGuard)
export class MoneyTransferController {
  constructor(private readonly transfers: MoneyTransferService) {}

  // Investisseurs (config prédéfinie + lignes) — rattachés à l'entreprise connectée
  @Post('investors') createInvestor(@Body() dto: any, @Req() req: Request) { return this.transfers.createInvestor(dto, u(req)); }
  @Get('investors') listInvestors(@Query() q: any, @Req() req: Request) { return this.transfers.listInvestors(q, u(req)); }
  @Get('investors/:id/dashboard') investorDashboard(@Param('id') id: string, @Req() req: Request) { return this.transfers.investorDashboard(id, u(req)); }
  @Get('investors/:id') getInvestor(@Param('id') id: string, @Req() req: Request) { return this.transfers.getInvestor(id, u(req)); }
  @Patch('investors/:id') updateInvestor(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.transfers.updateInvestor(id, dto, u(req)); }
  @Patch('investors/:id/status') setStatus(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.transfers.setInvestorStatus(id, dto, u(req)); }
  @Delete('investors/:id') removeInvestor(@Param('id') id: string, @Req() req: Request) { return this.transfers.removeInvestor(id, u(req)); }
  // Lignes de transfert (Pays A → Pays B)
  @Post('investors/:id/lines') addLine(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.transfers.addLine(id, dto, u(req)); }
  @Patch('lines/:lineId') updateLine(@Param('lineId') lineId: string, @Body() dto: any, @Req() req: Request) { return this.transfers.updateLine(lineId, dto, u(req)); }
  @Delete('lines/:lineId') removeLine(@Param('lineId') lineId: string, @Req() req: Request) { return this.transfers.removeLine(lineId, u(req)); }

  // Aperçu : investisseurs utilisables pour un trajet (Pays A → Pays B)
  @Get('operations/match') matchInvestors(@Query() q: any, @Req() req: Request) { return this.transfers.previewInvestorsForRoute(q, u(req)); }
  @Post('operations') createOperation(@Body() dto: any, @Req() req: Request) { return this.transfers.createOperation(dto, u(req)); }
  @Get('operations') listOperations(@Query() q: any, @Req() req: Request) { return this.transfers.listOperations(q, u(req)); }
  @Get('dashboard') dashboard(@Req() req: Request) { return this.transfers.dashboard(u(req)); }
  @Get('operations/:id') getOperation(@Param('id') id: string, @Req() req: Request) { return this.transfers.getOperation(id, u(req)); }
  @Post('operations/:id/close') close(@Param('id') id: string, @Body() dto: any, @Req() req: Request) { return this.transfers.closeOperation(id, dto, u(req)); }
  @Post('operations/:id/investors/:lineId/pay') pay(@Param('id') id: string, @Param('lineId') lineId: string, @Req() req: Request) { return this.transfers.payInvestor(id, lineId, u(req)); }
}
