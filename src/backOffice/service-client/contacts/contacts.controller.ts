import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { ServiceClientContactsService } from './contacts.service';
import { CompleteObjectiveDto, ContactStatusDto, MarkContactedDto, ObjectiveHistoryQueryDto, ReleaseLtaDto, UpsertObjectiveDto } from './dto/contacts.dto';

/**
 * Service client : objectifs de contact (critères + périodicité), disponibilisation LTA,
 * et suivi dynamique « contacté + note » (par objectif et par période).
 *
 * 🔒 Permissions back-office (vérifiées côté serveur, pas seulement côté front) :
 *   - Objectifs de contact      → ressource CONTACT_OBJECTIVES
 *   - Disponibilisation des LTA  → ressource RELEASED_LTA
 *   - Suivi des contacts clients → ressource SUPPORT_CLIENTS
 * Objectifs : chacun gère SES objectifs (canRead suffit), le SUPER_ADMIN a accès à tous.
 * Autres ressources : lecture = canRead, écriture = canManage. canManage donne tous les droits ;
 * le SUPER_ADMIN contourne (voir CompanyPermissionsGuard).
 */
@Controller('service-client')
@UseGuards(AuthentificationGuard)
export class ServiceClientContactsController {
  constructor(private readonly contacts: ServiceClientContactsService) {}

  // ---- Objectifs (CONTACT_OBJECTIVES) ----
  // 👤 Chacun est responsable de SES objectifs (créer, modifier, cocher, conclure) ; le SUPER_ADMIN a accès à tous.
  //    La propriété est vérifiée dans le service ; canRead suffit pour gérer ses propres objectifs.
  @Post('objectives')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  createObjective(@Body() dto: UpsertObjectiveDto, @CurrentUser() user: UserEntity) {
    return this.contacts.createObjective(dto, user);
  }

  /** Objectifs : les siens (SUPER_ADMIN : tous, ?ownerId= pour filtrer). ?status=IN_PROGRESS,COMPLETED,CANCELLED */
  @Get('objectives')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  listObjectives(
    @CurrentUser() user: UserEntity,
    @Query('onlyActive') onlyActive?: string,
    @Query('status') status?: string,
    @Query('ownerId') ownerId?: string,
  ) {
    return this.contacts.listObjectives(user, {
      onlyActive: ['true', '1', 'yes'].includes(String(onlyActive ?? '').toLowerCase()),
      status,
      ownerId,
    });
  }

  /** Mes objectifs (même pour un SUPER_ADMIN) */
  @Get('objectives/mine')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  myObjectives(@CurrentUser() user: UserEntity, @Query('status') status?: string) {
    return this.contacts.listObjectives(user, { mine: true, status });
  }

  @Get('objectives/:id')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  getObjective(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.contacts.getObjective(id, user);
  }

  /** Avancement de l'objectif pour la période en cours (contactés vs cible + filtres à appliquer) */
  @Get('objectives/:id/progress')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  progress(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.contacts.objectiveProgress(id, user);
  }

  /** Bilan de chaque période (contactés vs cible) */
  @Get('objectives/:id/periods')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  periods(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.contacts.objectivePeriods(id, user);
  }

  /** Historique de tous les contacts de l'objectif (?periodKey=&clientUserId=&agentId=&from=&to=&page=&limit=) */
  @Get('objectives/:id/history')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  objectiveHistory(@Param('id') id: string, @Query() q: ObjectiveHistoryQueryDto, @CurrentUser() user: UserEntity) {
    return this.contacts.objectiveHistory(id, user, q);
  }

  @Patch('objectives/:id')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  updateObjective(@Param('id') id: string, @Body() dto: UpsertObjectiveDto, @CurrentUser() user: UserEntity) {
    return this.contacts.updateObjective(id, dto, user);
  }

  /** ✅ Conclure l'objectif (responsable ou SUPER_ADMIN) : { note } — bilan figé, lecture seule */
  @Patch('objectives/:id/complete')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  complete(@Param('id') id: string, @Body() dto: CompleteObjectiveDto, @CurrentUser() user: UserEntity) {
    return this.contacts.completeObjective(id, user, dto.note);
  }

  /** Annuler l'objectif (responsable ou SUPER_ADMIN) : { note } */
  @Patch('objectives/:id/cancel')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  cancel(@Param('id') id: string, @Body() dto: CompleteObjectiveDto, @CurrentUser() user: UserEntity) {
    return this.contacts.cancelObjective(id, user, dto.note);
  }

  /** Rouvrir un objectif conclu ou annulé (responsable ou SUPER_ADMIN) */
  @Patch('objectives/:id/reopen')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  reopen(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.contacts.reopenObjective(id, user);
  }

  @Delete('objectives/:id')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'CONTACT_OBJECTIVES', action: 'canRead' })
  deleteObjective(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.contacts.deleteObjective(id, user);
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
    return this.contacts.markContacted(dto, user);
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
