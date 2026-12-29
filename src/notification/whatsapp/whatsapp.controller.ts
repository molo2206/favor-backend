import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import { UserRole } from 'src/users/enum/user-role-enum';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { WhatsAppService } from './whatsapp.service';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { Public } from 'src/users/utility/decorators/public.decorator';

/**
 * 📲 Test / envoi direct WhatsApp.
 *   POST /api/v1/whatsapp/send-text   body: { "to": "243979649404", "message": "Salut" }
 */
@Controller('whatsapp')
export class WhatsAppController {
  constructor(private readonly whatsapp: WhatsAppService) {}

  /**
   * ✅ Vérification du webhook (appelée par Meta à la configuration).
   *   GET /api/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
   *   Renvoie hub.challenge en texte brut si le verify_token correspond à WHATSAPP_WEBHOOK_VERIFY_TOKEN.
   */
  @Public()
  @Get('webhook')
  verifyWebhook(@Query() query: Record<string, string>, @Res() res: Response) {
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];
    const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    if (mode === 'subscribe' && expected && token === expected) {
      return res.status(200).send(String(challenge ?? ''));
    }
    return res.status(403).send('Forbidden');
  }

  /**
   * ✅ Réception des événements WhatsApp (messages entrants + statuts).
   *   POST /api/v1/whatsapp/webhook
   *   Toujours 200 pour éviter les relances Meta. Signature vérifiée si WHATSAPP_APP_SECRET est défini.
   */
  @Public()
  @Post('webhook')
  @HttpCode(200)
  receiveWebhook(@Req() req: any, @Body() body: any) {
    const signature =
      req?.headers?.['x-hub-signature-256'] || req?.headers?.['X-Hub-Signature-256'];
    if (this.whatsapp.verifyWebhookSignature(req?.rawBody, signature)) {
      this.whatsapp.handleWebhook(body);
    } else {
      // Signature invalide : on accuse réception sans traiter (évite les relances en boucle).
    }
    return { received: true };
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post('send-text')
  async sendText(@Body('to') to: string, @Body('message') message: string) {
    const enabled = this.whatsapp.isEnabled();
    if (!enabled) {
      return {
        success: false,
        message:
          'WhatsApp non configuré (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID absents du .env).',
      };
    }
    const sent = await this.whatsapp.sendText(to, message);
    return {
      success: sent,
      message: sent ? 'Message WhatsApp envoyé' : 'Échec de l’envoi (voir les logs du serveur)',
      to,
    };
  }

  /**
   * Test OTP via template `otp_code`.
   *   POST /api/v1/whatsapp/send-otp   body: { "to": "243...", "code": "123456", "minutes": 5 }
   */
  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post('send-otp')
  async sendOtp(
    @Body('to') to: string,
    @Body('code') code: string,
    @Body('minutes') minutes?: number,
  ) {
    if (!this.whatsapp.isEnabled()) {
      return { success: false, message: 'WhatsApp non configuré (.env manquant).' };
    }
    const sent = await this.whatsapp.sendOtp(to, code, Number(minutes) || 5);
    return {
      success: sent,
      message: sent ? 'OTP WhatsApp envoyé (template)' : 'Échec (voir logs serveur)',
      to,
    };
  }
}
