import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemMessageLog } from './entities/system-message-log.entity';
import { MessageLogService } from './message-log.service';
import { MessageLogController } from './message-log.controller';

/**
 * 📜 Module GLOBAL : MessageLogService injectable partout (registre des SMS)
 *    sans réimporter le module — comme WhatsAppModule.
 *    (Le schéma reste extensible à d'autres canaux, mais seuls les SMS sont tracés.)
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SystemMessageLog])],
  controllers: [MessageLogController],
  providers: [MessageLogService],
  exports: [MessageLogService],
})
export class MessageLogModule {}
