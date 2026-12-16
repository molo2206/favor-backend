import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { MessageLogService } from './message-log.service';

const u = (req: Request) => (req as any).currentUser;

// 📜 Registre des SMS sortants
@Controller('message-logs')
@UseGuards(AuthentificationGuard)
export class MessageLogController {
  constructor(private readonly messageLog: MessageLogService) {}

  @Get() list(@Query() q: any, @Req() req: Request) {
    return this.messageLog.list(q, u(req));
  }
}
