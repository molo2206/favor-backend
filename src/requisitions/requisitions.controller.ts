import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import {
  AdminCreateRequisitionDto, AdminRequisitionsQueryDto, AdminUpdateRequisitionDto, AssignRequisitionDto, CreateOfferDto, CreateRequisitionDto,
  DeliverRequisitionDto, ManualRequisitionPaymentDto, MyRequisitionsQueryDto, PayRequisitionDto, RequisitionCommentDto, RequisitionReasonDto,
  RequisitionStatsQueryDto, UpdateRequisitionDto, UpdateRequisitionItemDto, ReleaseRequisitionDto, AvailableRequisitionsQueryDto, ResendRequisitionDto,
  CreateRequisitionSupplierDto, UpdateRequisitionSupplierDto, RequisitionSuppliersQueryDto, SuggestSuppliersQueryDto, RateSupplierDto,
  AddItemSupplierDto, UpdateItemSupplierDto, CloseRequisitionDto,
} from './dto/requisitions.dto';
import { RequisitionSuppliersService } from './services/requisition-suppliers.service';
import { RequisitionsService } from './services/requisitions.service';
import { RequisitionsPaymentService } from './services/requisitions-payment.service';

const R = 'ORDERS'; // Help : suivi des réquisitions (même permission que la gestion des commandes)
const RR = 'RELEASED_REQUISITIONS'; // disponibilisation au service commercial (comme RELEASED_LTA)
/** Entreprise active de l'utilisateur (obligatoire pour le back-office) */
function activeCompany(user: UserEntity): string {
  const id = (user as any)?.activeCompanyId;
  if (!id) throw new BadRequestException('Aucune entreprise active.');
  return id;
}

const RS = 'REQUISITION_SUPPLIERS'; // fournisseurs des réquisitions : carnet + fournisseurs trouvés (permission séparée)

/**
 * 🛒 RÉQUISITIONS — HELP (équipe Favor Help, ressource ORDERS ; SUPER_ADMIN : tout)
 * Help enregistre, suit et ATTRIBUE à une entreprise ; toute la gestion se fait ensuite par le service commercial de cette entreprise.
 *   GET    /admin/requisitions                         liste (?status=&channel=&mine=&unassigned=&assignedToId=&search=&deliveryCity=&from=&to=)
 *   GET    /admin/requisitions/stats                   statistiques
 *   POST   /admin/requisitions                         enregistrer une demande pour un client (appel, WhatsApp…)
 *   GET    /admin/requisitions/:id                     détail en lecture seule (+ managedBy, closed)
 *   PATCH  /admin/requisitions/:id/release             { companyId } attribuer à une entreprise (RELEASED_REQUISITIONS canManage)
 *   PATCH  /admin/requisitions/:id/unrelease           retirer l'attribution, tant que le traitement n'est pas terminé (RELEASED_REQUISITIONS canManage)
 */
@Controller('admin/requisitions')
@UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
export class RequisitionsAdminController {
  constructor(private readonly requisitions: RequisitionsService) {}

  @Get()
  @Permissions({ resource: R, action: 'canRead' })
  list(@Query() q: AdminRequisitionsQueryDto, @CurrentUser() staff: UserEntity) {
    return this.requisitions.adminList(q, staff);
  }

  @Get('stats')
  @Permissions({ resource: R, action: 'canRead' })
  stats(@Query() q: RequisitionStatsQueryDto) {
    return this.requisitions.stats(q);
  }

  @Post()
  @Permissions({ resource: R, action: 'canCreate' })
  create(@Body() dto: AdminCreateRequisitionDto, @CurrentUser() staff: UserEntity) {
    return this.requisitions.adminCreate(dto, staff);
  }

  @Get(':id')
  @Permissions({ resource: R, action: 'canRead' })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.requisitions.adminDetail(id);
  }

  /** Attribuer la réquisition au service commercial d'UNE entreprise (companyId requis) */
  @Patch(':id/release')
  @Permissions({ resource: RR, action: 'canManage' })
  release(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReleaseRequisitionDto, @CurrentUser() staff: UserEntity) {
    return this.requisitions.releaseToCommercial(id, staff, true, dto.companyId);
  }

  @Patch(':id/unrelease')
  @Permissions({ resource: RR, action: 'canManage' })
  unrelease(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() staff: UserEntity) {
    return this.requisitions.releaseToCommercial(id, staff, false);
  }
}

/**
 * 🏭 CARNET DES FOURNISSEURS — BACK-OFFICE (service commercial de l'entreprise active) (permission REQUISITION_SUPPLIERS)
 *   GET    /commercial/requisition-suppliers              (?search=&city=&country=&category=&isActive=&minRating=&sort=rating|name|recent|used)
 *   GET    /commercial/requisition-suppliers/suggest      (?itemId= | ?location=&product=) fournisseurs proposés pour un produit demandé
 *   POST   /commercial/requisition-suppliers
 *   GET    /commercial/requisition-suppliers/:id          détail + utilisation + évaluations + historique des prix
 *   PATCH  /commercial/requisition-suppliers/:id
 *   DELETE /commercial/requisition-suppliers/:id          désactivé s'il a déjà servi
 *   POST   /commercial/requisition-suppliers/:id/ratings  { rating 1-5, comment, requisitionId }
 */
@Controller('commercial/requisition-suppliers')
@UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
export class CommercialRequisitionSuppliersController {
  constructor(private readonly suppliers: RequisitionSuppliersService) {}

  /** Carnet concerné : carnet de l'entreprise active (service commercial) */
  private owner(user: UserEntity): string | null {
    return activeCompany(user);
  }

  @Get()
  @Permissions({ resource: RS, action: 'canRead' })
  list(@Query() q: RequisitionSuppliersQueryDto, @CurrentUser() user: UserEntity) {
    return this.suppliers.list(q, this.owner(user));
  }

  @Get('suggest')
  @Permissions({ resource: RS, action: 'canRead' })
  suggest(@Query() q: SuggestSuppliersQueryDto, @CurrentUser() user: UserEntity) {
    return this.suppliers.suggest(q, this.owner(user));
  }

  @Post()
  @Permissions({ resource: RS, action: 'canCreate' })
  create(@Body() dto: CreateRequisitionSupplierDto, @CurrentUser() user: UserEntity) {
    return this.suppliers.create(dto, user, this.owner(user));
  }

  @Get(':id')
  @Permissions({ resource: RS, action: 'canRead' })
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.suppliers.detail(id, this.owner(user));
  }

  @Patch(':id')
  @Permissions({ resource: RS, action: 'canUpdate' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRequisitionSupplierDto, @CurrentUser() user: UserEntity) {
    return this.suppliers.update(id, dto, this.owner(user));
  }

  @Delete(':id')
  @Permissions({ resource: RS, action: 'canDelete' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.suppliers.remove(id, this.owner(user));
  }

  @Post(':id/ratings')
  @Permissions({ resource: RS, action: 'canUpdate' })
  rate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RateSupplierDto, @CurrentUser() user: UserEntity) {
    return this.suppliers.rate(id, dto, user, this.owner(user));
  }
}

/**
 * 📤 RÉQUISITIONS — BACK-OFFICE, SERVICE COMMERCIAL de l'entreprise à qui Help a attribué la réquisition.
 * Entreprise active ; seule la permission compte (pas la branche). Après « close », tout est en lecture seule.
 *   GET    /commercial/requisitions/available                         (?closed=true|false&mine=&status=&deliveryCity=&search=&page=&limit=) + counts { open, closed }
 *   GET    /commercial/requisitions/available/:id                     détail complet (avec SES fournisseurs trouvés)
 *   POST   /commercial/requisitions/available/:id/assign              { userId } membre de l'entreprise (vide = retirer)
 *   PATCH  /commercial/requisitions/available/:id/items/:itemId       { status, staffNote }
 *   POST   /commercial/requisitions/available/:id/items/:itemId/photos     (multipart « photos »)
 *   DELETE /commercial/requisitions/available/:id/items/:itemId/photos?url=
 *   POST   /commercial/requisitions/available/:id/offers              { lines[], deliveryFee, serviceFee, deliveryDays, validUntil, note }  (USD)
 *   POST   /commercial/requisitions/available/:id/offers/:offerId/withdraw
 *   POST   /commercial/requisitions/available/:id/offers/:offerId/accept   accepter pour le client
 *   POST   /commercial/requisitions/available/:id/manual-payment      paiement manuel EN ENTIER { method, reference, paidAt }
 *   POST   /commercial/requisitions/available/:id/deliver             { linkedOrderId, linkedShipmentId, note }
 *   POST   /commercial/requisitions/available/:id/not-found           { reason }
 *   POST   /commercial/requisitions/available/:id/cancel              { reason }
 *   POST   /commercial/requisitions/available/:id/comments            { message, visibleToClient }
 *   POST   /commercial/requisitions/available/:id/close               { note } valider la fin du traitement (livrée, introuvable ou annulée)
 *   POST|PATCH|DELETE /commercial/requisitions/available/:id/items/:itemId/suppliers[/:linkId]   (REQUISITION_SUPPLIERS)
 *   Permissions RELEASED_REQUISITIONS : canRead voir · canCreate offres · canUpdate le reste.
 */
@Controller('commercial/requisitions')
@UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
export class RequisitionsCommercialController {
  constructor(
    private readonly requisitions: RequisitionsService,
    private readonly payments: RequisitionsPaymentService,
  ) {}

  @Get('available')
  @Permissions({ resource: RR, action: 'canRead' })
  available(@Query() q: AvailableRequisitionsQueryDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.availableForCommercial(q, user);
  }

  @Get('available/:id')
  @Permissions({ resource: RR, action: 'canRead' })
  availableDetail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.availableDetail(id, user);
  }

  @Post('available/:id/assign')
  @Permissions({ resource: RR, action: 'canUpdate' })
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.assign(id, dto, user, activeCompany(user));
  }

  @Patch('available/:id/items/:itemId')
  @Permissions({ resource: RR, action: 'canUpdate' })
  updateItem(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Body() dto: UpdateRequisitionItemDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.updateItem(id, itemId, dto, user, activeCompany(user));
  }

  @Post('available/:id/items/:itemId/photos')
  @Permissions({ resource: RR, action: 'canUpdate' })
  @UseInterceptors(FilesInterceptor('photos', 5))
  addPhotos(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @UploadedFiles() files: Express.Multer.File[], @CurrentUser() user: UserEntity) {
    return this.requisitions.companyAddItemPhotos(id, itemId, files, activeCompany(user));
  }

  @Delete('available/:id/items/:itemId/photos')
  @Permissions({ resource: RR, action: 'canUpdate' })
  removePhoto(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Query('url') url: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.companyRemoveItemPhoto(id, itemId, url, activeCompany(user));
  }

  @Post('available/:id/offers')
  @Permissions({ resource: RR, action: 'canCreate' })
  createOffer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateOfferDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.createOffer(id, dto, user, activeCompany(user));
  }

  @Post('available/:id/offers/:offerId/withdraw')
  @Permissions({ resource: RR, action: 'canUpdate' })
  withdrawOffer(@Param('id', ParseUUIDPipe) id: string, @Param('offerId', ParseUUIDPipe) offerId: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.withdrawOffer(id, offerId, user, activeCompany(user));
  }

  @Post('available/:id/offers/:offerId/accept')
  @Permissions({ resource: RR, action: 'canUpdate' })
  acceptOffer(@Param('id', ParseUUIDPipe) id: string, @Param('offerId', ParseUUIDPipe) offerId: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.acceptOffer(id, offerId, user, false, activeCompany(user));
  }

  @Post('available/:id/manual-payment')
  @Permissions({ resource: RR, action: 'canUpdate' })
  manualPayment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ManualRequisitionPaymentDto, @CurrentUser() user: UserEntity) {
    return this.payments.manual(id, dto, user, activeCompany(user));
  }

  @Post('available/:id/deliver')
  @Permissions({ resource: RR, action: 'canUpdate' })
  deliver(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DeliverRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.deliver(id, dto, user, activeCompany(user));
  }

  @Post('available/:id/not-found')
  @Permissions({ resource: RR, action: 'canUpdate' })
  notFound(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequisitionReasonDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.closeNotFound(id, dto.reason, user, activeCompany(user));
  }

  @Post('available/:id/cancel')
  @Permissions({ resource: RR, action: 'canUpdate' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequisitionReasonDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.companyCancel(id, dto.reason, user, activeCompany(user));
  }

  @Post('available/:id/comments')
  @Permissions({ resource: RR, action: 'canUpdate' })
  comment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequisitionCommentDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.comment(id, dto, user, activeCompany(user));
  }

  /** ✅ Valider la fin du traitement : la réquisition passe en lecture seule */
  @Post('available/:id/close')
  @Permissions({ resource: RR, action: 'canUpdate' })
  close(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.closeByCompany(id, dto, user, activeCompany(user));
  }

  // ---- Fournisseurs trouvés par le service commercial (permission REQUISITION_SUPPLIERS, sans condition de branche) ----
  @Post('available/:id/items/:itemId/suppliers')
  @Permissions({ resource: RS, action: 'canCreate' })
  addItemSupplier(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Body() dto: AddItemSupplierDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.addItemSupplier(id, itemId, dto, user, { companyId: activeCompany(user) });
  }

  @Patch('available/:id/items/:itemId/suppliers/:linkId')
  @Permissions({ resource: RS, action: 'canUpdate' })
  updateItemSupplier(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
    @Body() dto: UpdateItemSupplierDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.requisitions.updateItemSupplier(id, itemId, linkId, dto, user, { companyId: activeCompany(user) });
  }

  @Delete('available/:id/items/:itemId/suppliers/:linkId')
  @Permissions({ resource: RS, action: 'canDelete' })
  removeItemSupplier(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Param('linkId', ParseUUIDPipe) linkId: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.removeItemSupplier(id, itemId, linkId, user, { companyId: activeCompany(user) });
  }
}

/**
 * 🛒 RÉQUISITIONS — CLIENT (application)
 *   POST   /requisitions                               { title, items[{ name, description, quantity, searchLocation, searchNote, exampleUrl }], deliveryCity, … }
 *   GET    /requisitions/mine                          (?status=)
 *   GET    /requisitions/payments/:paymentId/status    suivi d'un paiement Mobile Money
 *   GET    /requisitions/:id
 *   PATCH  /requisitions/:id                           (tant qu'aucune offre n'est acceptée)
 *   POST   /requisitions/:id/items/:itemId/photos      (multipart « photos », 5 max par produit)
 *   DELETE /requisitions/:id/items/:itemId/photos?url=
 *   POST   /requisitions/:id/cancel                    { reason }
 *   POST   /requisitions/:id/offers/:offerId/accept
 *   POST   /requisitions/:id/offers/:offerId/decline   { reason }
 *   POST   /requisitions/:id/pay                       paiement EN ENTIER { paymentMethod: FPAY | MOBILE_MONEY, access_token | provider + phone }
 *   POST   /requisitions/:id/resend                    renvoyer une ancienne demande (livrée, introuvable, annulée) { itemIds, quantities, neededBy… }
 */
@Controller('requisitions')
@UseGuards(AuthentificationGuard)
export class RequisitionsController {
  constructor(
    private readonly requisitions: RequisitionsService,
    private readonly payments: RequisitionsPaymentService,
  ) {}

  @Post()
  create(@Body() dto: CreateRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.create(dto, user);
  }

  @Get('mine')
  mine(@Query() q: MyRequisitionsQueryDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.mine(q, user);
  }

  @Get('payments/:paymentId/status')
  paymentStatus(@Param('paymentId', ParseUUIDPipe) paymentId: string, @CurrentUser() user: UserEntity) {
    return this.payments.checkStatus(paymentId, user);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.myDetail(id, user);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.update(id, dto, user);
  }

  @Post(':id/items/:itemId/photos')
  @UseInterceptors(FilesInterceptor('photos', 5))
  addPhotos(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @UploadedFiles() files: Express.Multer.File[],
    @CurrentUser() user: UserEntity,
  ) {
    return this.requisitions.addItemPhotos(id, itemId, files, user);
  }

  @Delete(':id/items/:itemId/photos')
  removePhoto(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Query('url') url: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.removeItemPhoto(id, itemId, url, user);
  }

  @Post(':id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequisitionReasonDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.cancelMine(id, dto.reason, user);
  }

  @Post(':id/offers/:offerId/accept')
  accept(@Param('id', ParseUUIDPipe) id: string, @Param('offerId', ParseUUIDPipe) offerId: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.acceptOffer(id, offerId, user, true);
  }

  @Post(':id/offers/:offerId/decline')
  decline(@Param('id', ParseUUIDPipe) id: string, @Param('offerId', ParseUUIDPipe) offerId: string, @Body() dto: RequisitionReasonDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.declineOffer(id, offerId, dto.reason, user);
  }

  /** 🔁 Renvoyer une ancienne réquisition : nouvelle demande avec les mêmes produits */
  @Post(':id/resend')
  resend(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResendRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.resend(id, dto, user);
  }

  @Post(':id/pay')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PayRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.payments.pay(id, dto, user);
  }
}
