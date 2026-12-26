// src/backOffice/chat/chat-moderation.controller.ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { ChatActor } from './services/chat.service';
import { ChatModerationService, CHAT_REPORTS_RESOURCE } from './services/chat-moderation.service';
import {
  CreateChatReportDto,
  DecideChatReportDto,
  ListChatReportsQueryDto,
  ListChatSuspensionsQueryDto,
  LiftChatSuspensionDto,
} from './dto/chat-report.dto';

/**
 * 🚩 Signalement des messages du chat back-office (préfixe global : /api/v1)
 *
 * Employé (connecté, membre de la conversation) :
 *   POST /backoffice/chat/messages/:messageId/report
 *   GET  /backoffice/chat/me/suspension
 *
 * Service de traitement — ressource CHAT_REPORTS (lecture = canRead, décisions = canUpdate) :
 *   GET  /backoffice/chat/reports
 *   GET  /backoffice/chat/reports/suspensions
 *   GET  /backoffice/chat/reports/:messageId
 *   POST /backoffice/chat/reports/:messageId/decision
 *   POST /backoffice/chat/reports/suspensions/:id/lift
 */
@Controller('backoffice/chat')
@UseGuards(AuthentificationGuard)
export class ChatModerationController {
  constructor(private readonly moderation: ChatModerationService) {}

  // ---- Employé ----
  @Post('messages/:messageId/report')
  report(
    @CurrentUser() user: ChatActor,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: CreateChatReportDto,
  ) {
    return this.moderation.report(user, messageId, dto);
  }

  @Get('me/suspension')
  mySuspension(@CurrentUser() user: ChatActor) {
    return this.moderation.mySuspension(user);
  }

  // ---- Service de traitement ----
  @Get('reports')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_REPORTS_RESOURCE, action: 'canRead' })
  list(@CurrentUser() user: ChatActor, @Query() query: ListChatReportsQueryDto) {
    return this.moderation.list(user, query);
  }

  @Get('reports/suspensions')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_REPORTS_RESOURCE, action: 'canRead' })
  suspensions(@CurrentUser() user: ChatActor, @Query() query: ListChatSuspensionsQueryDto) {
    return this.moderation.listSuspensions(user, query);
  }

  @Post('reports/suspensions/:id/lift')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_REPORTS_RESOURCE, action: 'canUpdate' })
  lift(
    @CurrentUser() user: ChatActor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LiftChatSuspensionDto,
  ) {
    return this.moderation.liftSuspension(user, id, dto);
  }

  @Get('reports/:messageId')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_REPORTS_RESOURCE, action: 'canRead' })
  detail(@CurrentUser() user: ChatActor, @Param('messageId', ParseUUIDPipe) messageId: string) {
    return this.moderation.detail(user, messageId);
  }

  @Post('reports/:messageId/decision')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_REPORTS_RESOURCE, action: 'canUpdate' })
  decide(
    @CurrentUser() user: ChatActor,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: DecideChatReportDto,
  ) {
    return this.moderation.decide(user, messageId, dto);
  }
}
