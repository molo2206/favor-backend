import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { WhatsAppService } from './whatsapp.service';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';

/**
 * 📲 Test / envoi direct WhatsApp.
 *   POST /api/v1/whatsapp/send-text   body: { "to": "243979649404", "message": "Salut" }
 */
@Controller('whatsapp')
export class WhatsAppController {
  constructor(private readonly whatsapp: WhatsAppService) {}

  @UseGuards(AuthentificationGuard)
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
  @UseGuards(AuthentificationGuard)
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
