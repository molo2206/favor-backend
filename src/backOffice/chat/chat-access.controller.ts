// src/backOffice/chat/chat-access.controller.ts
import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { ChatActor } from './services/chat.service';
import { ChatAccessService, CHAT_ACCESS_RESOURCE } from './services/chat-access.service';
import {
  ChatAccessOptionsQueryDto,
  CreateChatAccessRuleDto,
  ListChatAccessRulesQueryDto,
  RevokeChatAccessRuleDto,
} from './dto/chat-access.dto';

/**
 * 🔐 Accès au chat back-office : sans accès donné, pas de discussion.
 *
 * Employé :
 *   GET  /backoffice/chat/access/check/:userId
 *
 * Gestion — ressource CHAT_ACCESS (lecture = canRead, donner / retirer = canCreate / canUpdate) :
 *   GET  /backoffice/chat/access/rules
 *   GET  /backoffice/chat/access/options?type=USER|DEPARTMENT|COMPANY&companyId=&search=
 *   POST /backoffice/chat/access/rules
 *   POST /backoffice/chat/access/rules/:id/revoke
 */
@Controller('backoffice/chat/access')
@UseGuards(AuthentificationGuard)
export class ChatAccessController {
  constructor(private readonly access: ChatAccessService) {}

  @Get('check/:userId')
  check(@CurrentUser() user: ChatActor, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.access.check(user, userId);
  }

  @Get('rules')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_ACCESS_RESOURCE, action: 'canRead' })
  list(@CurrentUser() user: ChatActor, @Query() q: ListChatAccessRulesQueryDto) {
    return this.access.list(user, q);
  }

  @Get('options')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_ACCESS_RESOURCE, action: 'canRead' })
  options(@CurrentUser() user: ChatActor, @Query() q: ChatAccessOptionsQueryDto) {
    return this.access.options(user, q);
  }

  @Post('rules')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_ACCESS_RESOURCE, action: 'canCreate' })
  create(@CurrentUser() user: ChatActor, @Body() dto: CreateChatAccessRuleDto) {
    return this.access.create(user, dto);
  }

  @Post('rules/:id/revoke')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: CHAT_ACCESS_RESOURCE, action: 'canUpdate' })
  revoke(@CurrentUser() user: ChatActor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeChatAccessRuleDto) {
    return this.access.revoke(user, id, dto);
  }
}
