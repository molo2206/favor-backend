import { BadRequestException, Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import { AppReminderCronService, REMINDER_APPS, ReminderApp } from './app-reminder.cron.service';

class AppReminderTargetDto {
  @IsUUID() userId: string;
  @IsIn(REMINDER_APPS) app: ReminderApp;
}

class AppReminderAppDto {
  @IsIn(REMINDER_APPS) app: ReminderApp;
}

class AppReminderStatsDto {
  @IsOptional() @Type(() => Number) days?: number;
}

/**
 * 🔔 Rappel d'utilisation — suivi et tests (SUPER_ADMIN).
 * GET  notifications/app-reminder/stats?days=30          envoyés / échecs / ouverts par application + réglages
 * GET  notifications/app-reminder/pending?app=CLIENT      qui sera relancé à la prochaine passe
 * GET  notifications/app-reminder/preview?userId=&app=    message qu'une personne recevrait (rien n'est envoyé)
 * POST notifications/app-reminder/test { userId, app }    envoi immédiat sur ses appareils de cette application
 * POST notifications/app-reminder/run { app }             lancer la passe maintenant
 */
@Controller('notifications/app-reminder')
@UseGuards(AuthentificationGuard, AuthorizeGuard)
export class AppReminderController {
  constructor(private readonly reminders: AppReminderCronService) {}

  @Get('stats')
  @AuthorizeRoles(['SUPER_ADMIN'])
  stats(@Query() q: AppReminderStatsDto) {
    return this.reminders.stats(Number(q.days) || 30);
  }

  @Get('pending')
  @AuthorizeRoles(['SUPER_ADMIN'])
  pending(@Query() q: AppReminderAppDto) {
    return this.reminders.pending(q.app);
  }

  @Get('preview')
  @AuthorizeRoles(['SUPER_ADMIN'])
  preview(@Query() q: AppReminderTargetDto) {
    return this.reminders.preview(q.userId, q.app);
  }

  @Post('test')
  @AuthorizeRoles(['SUPER_ADMIN'])
  test(@Body() dto: AppReminderTargetDto) {
    return this.reminders.test(dto.userId, dto.app);
  }

  @Post('run')
  @AuthorizeRoles(['SUPER_ADMIN'])
  async run(@Body() dto: AppReminderAppDto) {
    if (!REMINDER_APPS.includes(dto.app)) throw new BadRequestException('Application inconnue.');
    const r = await this.reminders.run(dto.app);
    return { message: `${r.sent} rappel(s) envoyé(s), ${r.skipped} déjà relancé(s), ${r.failed} échec(s).`, data: r };
  }
}
