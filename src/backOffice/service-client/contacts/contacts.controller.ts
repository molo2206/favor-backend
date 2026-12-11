import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { ServiceClientContactsService } from './contacts.service';
import { ContactStatusDto, MarkContactedDto, ReleaseLtaDto, UpsertObjectiveDto } from './dto/contacts.dto';

/**
 * Service client : objectifs de contact (critères + périodicité), disponibilisation LTA,
 * et suivi dynamique « contacté + note » (par objectif et par période).
 *
 * 🔒 Permissions back-office (vérifiées côté serveur, pas seulement côté front) :
 *   - Objectifs de contact      → ressource CONTACT_OBJECTIVES
 *   - Disponibilisation des LTA  → ressource RELEASED_LTA
 *   - Suivi des contacts clients → ressource SUPPORT_CLIENTS
 * Lecture = canRead, écriture = canManage. canManage donne tous les droits ;
 * le SUPER_ADMIN contourne (voir CompanyPermissionsGuard).
 */
@Controller('service-client')
@UseGuards(AuthentificationGuard)
export class ServiceClientContactsController {
  constructor(private readonly contacts: ServiceClientContactsService) {}

  // ---- Objectifs (CONTACT_OBJECTIVES) ----
  @Post('objectives')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canManage' })
  createObjective(@Body() dto: UpsertObjectiveDto, @CurrentUser() user: UserEntity) {
    return this.contacts.createObjective(dto, user.id);
  }

  @Get('objectives')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  listObjectives(@Query('onlyActive') onlyActive?: string) {
    return this.contacts.listObjectives(['true', '1', 'yes'].includes(String(onlyActive ?? '').toLowerCase()));
  }

  @Get('objectives/:id')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  getObjective(@Param('id') id: string) {
    return this.contacts.getObjective(id);
  }

  /** Avancement de l'objectif pour la période en cours (contactés vs cible + filtres à appliquer) */
  @Get('objectives/:id/progress')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  progress(@Param('id') id: string) {
    return this.contacts.objectiveProgress(id);
  }

  @Patch('objectives/:id')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canManage' })
  updateObjective(@Param('id') id: string, @Body() dto: UpsertObjectiveDto) {
    return this.contacts.updateObjective(id, dto);
  }

  @Delete('objectives/:id')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canManage' })
  deleteObjective(@Param('id') id: string) {
    return this.contacts.deleteObjective(id);
  }

  // ---- Disponibilisation LTA (RELEASED_LTA) ----
  /** Disponibiliser une LTA à UNE entreprise précise (companyId requis). */
  @Patch('lta/:id/release')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'RELEASED_LTA', action: 'canManage' })
  release(@Param('id') id: string, @Body() dto: ReleaseLtaDto, @CurrentUser() user: UserEntity) {
    return this.contacts.releaseLta(id, user.id, true, dto.companyId);
  }

  @Patch('lta/:id/unrelease')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'RELEASED_LTA', action: 'canManage' })
  unrelease(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.contacts.releaseLta(id, user.id, false);
  }

  /**
   * LTA disponibilisées. Par défaut filtrées sur l'entreprise active de l'utilisateur ;
   * un companyId explicite (query) peut cibler une autre entreprise.
   */
  @Get('lta/available')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'RELEASED_LTA', action: 'canRead' })
  availableLtas(
    @CurrentUser() user: UserEntity,
    @Query('companyId') companyId?: string,
    @Query('destination') destination?: string,
    @Query('country') country?: string,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    const cid = companyId || (user as any).activeCompanyId;
    // ✅ Branche de l'utilisateur connecté → filtrage ; la branche principale voit tout (géré côté service)
    const branchId = (user as any).activeBranchId;
    return this.contacts.availableLtas({ companyId: cid, branchId, destination, country, search, page: Number(page) || 1, limit: Number(limit) || 20 });
  }

  // ---- Suivi des contacts (SUPPORT_CLIENTS) ----
  @Post('contacts')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'SUPPORT_CLIENTS', action: 'canManage' })
  mark(@Body() dto: MarkContactedDto, @CurrentUser() user: UserEntity) {
    return this.contacts.markContacted(dto, user.id);
  }

  @Post('contacts/status')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'SUPPORT_CLIENTS', action: 'canRead' })
  status(@Body() dto: ContactStatusDto) {
    return this.contacts.statusForClients(dto);
  }

  @Get('contacts/client/:clientUserId')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'SUPPORT_CLIENTS', action: 'canRead' })
  history(@Param('clientUserId') clientUserId: string) {
    return this.contacts.listForClient(clientUserId);
  }
}
