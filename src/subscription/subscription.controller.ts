import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { SubscriptionService } from './subscription.service';
import { SubscriptionPaymentService } from './subscription-payment.service';
import { SubscribeDto } from './dto/subscription.dto';

/**
 * 🧾 Abonnement — côté entreprise.
 * L'entreprise active est déterminée par user.activeCompanyId.
 */
@Controller('subscriptions')
@UseGuards(AuthentificationGuard)
export class SubscriptionController {
  constructor(
    private readonly subscription: SubscriptionService,
    private readonly payment: SubscriptionPaymentService,
  ) {}

  private companyId(user: UserEntity): string {
    const id = (user as any).activeCompanyId;
    if (!id) throw new BadRequestException('Aucune entreprise active');
    return id;
  }

  /** Les offres disponibles (plans actifs + leurs modules) */
  @Get('plans')
  plans() {
    return this.subscription.availablePlans();
  }

  /** Tous les modules back-office (pour un achat à la carte) */
  @Get('modules')
  modules() {
    return this.subscription.listModules();
  }

  /** Mon abonnement : statut, essai, modules actifs, dates */
  @Get('me')
  me(@CurrentUser() user: UserEntity) {
    return this.subscription.mySubscription(this.companyId(user));
  }

  /** Historique des paiements d'abonnement */
  @Get('payments')
  payments(@CurrentUser() user: UserEntity) {
    return this.payment.listCompanyPayments(this.companyId(user));
  }

  /**
   * Souscrire (plan et/ou modules à la carte) + payer (MOBILE_MONEY ou FPAY).
   * Même logique de paiement que la commande.
   */
  @Post('subscribe')
  async subscribe(@Body() dto: SubscribeDto, @CurrentUser() user: UserEntity) {
    const companyId = this.companyId(user);
    const prep = await this.subscription.createPendingSubscription(companyId, dto);
    return this.payment.pay(companyId, user, prep, dto);
  }
}
