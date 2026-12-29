import { Controller, Get, Post, Body, Query, Param, Patch, Req, UseGuards, ForbiddenException, HttpCode } from '@nestjs/common';
import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import { UserRole } from 'src/users/enum/user-role-enum';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { OperationType, PawapayService } from './pawapay.service';
import { CreateNetworkDto } from './dto/create-network.dto';
import { UpdateNetworkDto } from './dto/update-network.dto';
import { CreateCountryDto } from './dto/create-country.dto';
import { UpdateCountryDto } from './dto/update-country.dto';

@Controller('pawapay')
export class PawapayController {
  constructor(private readonly pawapayService: PawapayService) {}

  @Get('availability')
  async availability(
    @Query('country') country?: string,
    @Query('operationType') operationType?: OperationType,
  ) {
    const data = await this.pawapayService.getAvailability(country, operationType);

    return {
      message: 'Disponibilité Pawapay',
      data,
    };
  }

  @Get('active-conf')
  async activeConf(
    @Query('country') country?: string,
    @Query('operationType') operationType?: 'DEPOSIT' | 'PAYOUT' | 'REFUND',
  ) {
    const data = await this.pawapayService.getActiveConf(country, operationType);

    return {
      message: 'Configuration active Pawapay filtrée',
      data,
    };
  }

  @Get('wallet-balances')
  async walletBalances(
    @Query('country') country?: string,
    @Query('provider') provider?: string,
  ) {
    const data = await this.pawapayService.getWalletBalances(country, provider);

    return {
      message: 'Soldes des wallets Pawapay filtrés',
      data,
    };
  }

  @Post('deposit')
  async createDeposit(
    @Body() data: { amount: string; currency: string; provider: string; phone: string; countryCode?: string },
    @Req() req: any,
  ) {
    // 🌍 On impose le mobile money du PAYS détecté par l'IP (ou le countryCode fourni).
    const clientIp =
      req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req.connection?.remoteAddress ||
      '';
    return this.pawapayService.createDepositSimple({ ...data, ip: clientIp });
  }

  // ============================================================
  // 📥 CALLBACK PAWAPAY (public : PawaPay prévient le serveur d'un changement de statut)
  //    URL à enregistrer dans le tableau de bord PawaPay :
  //    https://api-prod.favorhelp.com/api/v1/pawapay/callback/deposits
  //    Le statut est toujours revérifié auprès de PawaPay (on ne se fie pas au corps reçu).
  // ============================================================
  @Post('callback/deposits')
  @HttpCode(200)
  async depositCallback(@Body() body: any) {
    return this.pawapayService.handleDepositCallback(body);
  }

  // ============================================================
  // 🛡️ ADMIN : paiements à examiner (doublons, paiements reçus sans commande…)
  // ============================================================
  private assertAdmin(user: UserEntity) {
    const role = String((user as any)?.role || '').toUpperCase().replace(/\s+/g, '_');
    if (!['SUPER_ADMIN', 'ADMIN'].includes(role)) {
      throw new ForbiddenException('Accès réservé aux administrateurs');
    }
  }

  @Get('attempts/review')
  @UseGuards(AuthentificationGuard)
  async attemptsToReview(@CurrentUser() user: UserEntity) {
    this.assertAdmin(user);
    const data = await this.pawapayService.listAttemptsToReview();
    return { message: 'Paiements à examiner', total: data.length, data };
  }

  @Get('attempts/by-reference/:reference')
  @UseGuards(AuthentificationGuard)
  async attemptsByReference(@CurrentUser() user: UserEntity, @Param('reference') reference: string) {
    this.assertAdmin(user);
    const data = await this.pawapayService.listAttemptsByReference(reference);
    return { message: 'Paiements de la référence', total: data.length, data };
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch('attempts/:id/resolve')
  async resolveAttempt(
    @CurrentUser() user: UserEntity,
    @Param('id') id: string,
    @Body() body: { note?: string },
  ) {
    this.assertAdmin(user);
    const data = await this.pawapayService.resolveAttempt(id, user.id, body?.note);
    return { message: 'Paiement marqué comme traité', data };
  }

  @Get('deposit-status/:depositId')
  async depositStatus(@Param('depositId') depositId: string) {
    return this.pawapayService.checkDepositStatus(depositId);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post('countries')
  async createCountry(@Body() dto: CreateCountryDto) {
    return this.pawapayService.createCountry(dto);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch('countries/:id')
  async updateCountry(@Param('id') id: string, @Body() dto: UpdateCountryDto) {
    return this.pawapayService.updateCountry(id, dto);
  }

  @Get('countries/:id')
  async getCountry(@Param('id') id: string) {
    return this.pawapayService.getCountry(id);
  }

  @Get('countries/code/by-ip')
  async getCountryByIp(@Req() req: any) {
    const clientIp =
      req.headers['x-forwarded-for']?.toString().split(',')[0] ||
      req.connection.remoteAddress ||
      '';
    return this.pawapayService.getCountryByCode(clientIp);
  }

  @Get('countries')
  async getAllCountries() {
    return this.pawapayService.getAllCountries();
  }

  // ------------------- NETWORK PROVIDER ENDPOINTS -------------------
  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post('network-providers')
  async createNetwork(@Body() dto: CreateNetworkDto) {
    return this.pawapayService.createNetwork(dto);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch('network-providers/:id')
  async updateNetwork(@Param('id') id: string, @Body() dto: UpdateNetworkDto) {
    return this.pawapayService.updateNetwork(id, dto);
  }

  @Get('network-providers/:id')
  async getNetwork(@Param('id') id: string) {
    return this.pawapayService.getNetwork(id);
  }

  @Get('network-providers')
  async getAllNetworks() {
    return this.pawapayService.getAllNetworks();
  }
}
