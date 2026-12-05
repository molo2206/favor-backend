import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WhatsAppService } from './whatsapp.service';
import { WhatsAppController } from './whatsapp.controller';
import { WhatsAppTemplateEntity } from './entities/whatsapp-template.entity';
import { WhatsAppTemplateService } from './whatsapp-template.service';
import { WhatsAppTemplateAdminController } from './whatsapp-template.admin.controller';

/**
 * 📲 Module WhatsApp GLOBAL : WhatsAppService + WhatsAppTemplateService injectables
 * partout (notifications, SMS, mails, auth…) sans réimporter le module.
 */
@Global()
@Module({
  imports: [ConfigModule, TypeOrmModule.forFeature([WhatsAppTemplateEntity])],
  controllers: [WhatsAppController, WhatsAppTemplateAdminController],
  providers: [WhatsAppService, WhatsAppTemplateService],
  exports: [WhatsAppService, WhatsAppTemplateService],
})
export class WhatsAppModule {}
