import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import { UserRole } from 'src/users/enum/user-role-enum';
import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WhatsAppTemplateEntity } from './entities/whatsapp-template.entity';
import { WhatsAppTemplateService } from './whatsapp-template.service';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';

/**
 * 📲 Gestion ADMIN des templates WhatsApp.
 *   GET    /api/v1/admin/whatsapp-templates
 *   POST   /api/v1/admin/whatsapp-templates            (créer)
 *   PATCH  /api/v1/admin/whatsapp-templates/:eventKey  (modifier)
 *   POST   /api/v1/admin/whatsapp-templates/reload     (recharger le cache)
 */
@Controller('admin/whatsapp-templates')
@UseGuards(AuthentificationGuard)
export class WhatsAppTemplateAdminController {
  constructor(
    @InjectRepository(WhatsAppTemplateEntity)
    private readonly repo: Repository<WhatsAppTemplateEntity>,
    private readonly templates: WhatsAppTemplateService,
  ) {}

  @Get()
  async list() {
    const data = await this.repo.find({ order: { eventKey: 'ASC' } });
    return { message: 'Templates WhatsApp', data };
  }

  @UseGuards(AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post()
  async create(@Body() dto: Partial<WhatsAppTemplateEntity>) {
    const row = this.repo.create({
      eventKey: dto.eventKey!,
      label: dto.label ?? null,
      templateName: dto.templateName!,
      languageCode: dto.languageCode ?? 'fr',
      paramsCount: Number(dto.paramsCount) || 0,
      hasButton: !!dto.hasButton,
      buttonParamIndex: Number(dto.buttonParamIndex) || 0,
      enabled: dto.enabled ?? true,
    });
    const saved = await this.repo.save(row);
    await this.templates.reload();
    return { message: 'Template créé', data: saved };
  }

  @UseGuards(AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch(':eventKey')
  async update(
    @Param('eventKey') eventKey: string,
    @Body() dto: Partial<WhatsAppTemplateEntity>,
  ) {
    const row = await this.repo.findOne({ where: { eventKey } });
    if (!row) throw new NotFoundException(`Template "${eventKey}" introuvable`);

    if (dto.label !== undefined) row.label = dto.label;
    if (dto.templateName !== undefined) row.templateName = dto.templateName;
    if (dto.languageCode !== undefined) row.languageCode = dto.languageCode;
    if (dto.paramsCount !== undefined) row.paramsCount = Number(dto.paramsCount) || 0;
    if (dto.hasButton !== undefined) row.hasButton = !!dto.hasButton;
    if (dto.buttonParamIndex !== undefined) row.buttonParamIndex = Number(dto.buttonParamIndex) || 0;
    if (dto.enabled !== undefined) row.enabled = !!dto.enabled;

    const saved = await this.repo.save(row);
    await this.templates.reload();
    return { message: 'Template mis à jour', data: saved };
  }

  @UseGuards(AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post('reload')
  async reload() {
    await this.templates.reload();
    return { message: 'Cache des templates rechargé' };
  }
}
