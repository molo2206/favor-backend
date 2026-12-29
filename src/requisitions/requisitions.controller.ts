import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import {
  AdminCreateRequisitionDto, AssignRequisitionDto, CreateOfferDto, CreateRequisitionDto,
  MyRequisitionsQueryDto, RequisitionCommentDto, RequisitionReasonDto,
  RequisitionStatsQueryDto, UpdateRequisitionDto, UpdateRequisitionItemDto, AvailableRequisitionsQueryDto, ResendRequisitionDto,
  AddItemSupplierDto, UpdateItemSupplierDto, CloseRequisitionDto,
  CreateRequisitionOrderDto, SupplierCompaniesQueryDto, SupplierProductsQueryDto,
  CreateAudioRequisitionDto, AddRequisitionAudioDto, CompleteRequisitionDto, RemoveRequisitionAudioDto,
} from './dto/requisitions.dto';
import { RequisitionAudioService } from './services/requisition-audio.service';
import { requisitionAudioMulterOptions } from './requisition-audio-upload.options';
import { RequisitionsService } from './services/requisitions.service';
import { RequisitionsPaymentService } from './services/requisitions-payment.service';

const RR = 'RELEASED_REQUISITIONS'; // libellé « Réquisitions » : service commercial de Favor Group
const RS = 'REQUISITION_SUPPLIERS'; // fournisseurs des articles (entreprises + produits du catalogue)
/** Entreprise active de l'utilisateur (obligatoire pour le back-office) */
function activeCompany(user: UserEntity): string {
  const id = (user as any)?.activeCompanyId;
  if (!id) throw new BadRequestException('Aucune entreprise active.');
  return id;
}

/**
 * 🛒 RÉQUISITIONS — SERVICE COMMERCIAL DE FAVOR GROUP (seulement les entreprises FavorGroup)
 * Toutes les réquisitions sont visibles directement dès leur création. Help ne traite plus que la commande créée à la fin.
 *   GET    /commercial/requisitions/available                         liste (?status=&mine=&closed=&search=&deliveryCity=)
 *   GET    /commercial/requisitions/stats                             statistiques
 *   POST   /commercial/requisitions                                   créer une réquisition pour un client
 *   GET    /commercial/requisitions/available/:id                     détail (articles, fournisseurs, offres, historique)
 *   POST   /commercial/requisitions/available/:id/assign              { userId }
 *   PATCH  /commercial/requisitions/available/:id/items/:itemId       { status, staffNote }
 *   POST|DELETE /commercial/requisitions/available/:id/items/:itemId/photos
 *   GET    /commercial/requisitions/supplier-companies                entreprises fournisseurs (?search= nom ou téléphone)
 *   GET    /commercial/requisitions/supplier-companies/:companyId/products   produits de son catalogue (?search=)
 *   POST   /commercial/requisitions/available/:id/items/:itemId/suppliers            { supplierCompanyId, productId?, variationId?, isSelected… }
 *   PATCH  /commercial/requisitions/available/:id/items/:itemId/suppliers/:linkId    { productId, variationId, isSelected… }
 *   DELETE /commercial/requisitions/available/:id/items/:itemId/suppliers/:linkId
 *   POST   /commercial/requisitions/available/:id/offers              { lines[{ itemId, quantity, note }], note } prix du catalogue (une devise)
 *   POST   /commercial/requisitions/available/:id/offers/:offerId/withdraw
 *   POST   /commercial/requisitions/available/:id/offers/:offerId/accept   (pour le client)
 *   GET    /commercial/requisitions/available/:id/client-addresses    adresses du client
 *   POST   /commercial/requisitions/available/:id/create-order        { addressUserId, whatsappNumber } créer la commande
 *   POST   /commercial/requisitions/available/:id/not-found | cancel | comments | close
 *   PATCH  /commercial/requisitions/available/:id/complete            🎤 compléter une demande audio { title, items[], removeItemIds[], deliveryCity, deliveryAddress }
 *   DELETE /commercial/requisitions/available/:id/audios/:audioId    🚫 retirer un audio contraire à l'éthique { reason }
 *   (liste : ?toComplete=true pour les demandes audio à compléter)
 */
@Controller('commercial/requisitions')
@UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
export class RequisitionsCommercialController {
  constructor(
    private readonly requisitions: RequisitionsService,
    private readonly audio: RequisitionAudioService,
  ) {}

  /** 🎤 Compléter une réquisition reçue en audio (après l'échange sur WhatsApp) */
  @Patch('available/:id/complete')
  @Permissions({ resource: RR, action: 'canUpdate' })
  complete(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CompleteRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.audio.complete(id, dto, user, activeCompany(user));
  }

  /** 🚫 Retirer un audio contraire à notre éthique { reason } */
  @Delete('available/:id/audios/:audioId')
  @Permissions({ resource: RR, action: 'canDelete' })
  removeAudio(@Param('id', ParseUUIDPipe) id: string, @Param('audioId', ParseUUIDPipe) audioId: string, @Body() dto: RemoveRequisitionAudioDto, @CurrentUser() user: UserEntity) {
    return this.audio.removeAudio(id, audioId, dto, user, activeCompany(user));
  }

  @Get('available')
  @Permissions({ resource: RR, action: 'canRead' })
  available(@Query() q: AvailableRequisitionsQueryDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.availableForCommercial(q, user);
  }

  @Get('stats')
  @Permissions({ resource: RR, action: 'canRead' })
  async stats(@Query() q: RequisitionStatsQueryDto, @CurrentUser() user: UserEntity) {
    await this.requisitions.assertGroup(activeCompany(user));
    return this.requisitions.stats(q);
  }

  @Post()
  @Permissions({ resource: RR, action: 'canCreate' })
  async create(@Body() dto: AdminCreateRequisitionDto, @CurrentUser() user: UserEntity) {
    await this.requisitions.assertGroup(activeCompany(user));
    return this.requisitions.adminCreate(dto, user);
  }

  @Get('supplier-companies')
  @Permissions({ resource: RS, action: 'canRead' })
  supplierCompanies(@Query() q: SupplierCompaniesQueryDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.searchSupplierCompanies(q, activeCompany(user));
  }

  @Get('supplier-companies/:companyId/products')
  @Permissions({ resource: RS, action: 'canRead' })
  supplierProducts(@Param('companyId', ParseUUIDPipe) companyId: string, @Query() q: SupplierProductsQueryDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.supplierCatalog(companyId, q, activeCompany(user));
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

  @Get('available/:id/client-addresses')
  @Permissions({ resource: RR, action: 'canRead' })
  clientAddresses(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.requisitions.clientAddresses(id, activeCompany(user));
  }

  /** 🛒 Créer la commande à partir de l'offre acceptée (prix du catalogue, une sous-commande par fournisseur) */
  @Post('available/:id/create-order')
  @Permissions({ resource: RR, action: 'canUpdate' })
  createOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRequisitionOrderDto,
    @CurrentUser() user: UserEntity,
    @Headers('accept-language') lang?: string,
  ) {
    return this.requisitions.createOrderFromOffer(id, dto, user, activeCompany(user), lang);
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

  /** ✅ Valider la fin du traitement (commande livrée, introuvable ou annulée) : lecture seule */
  @Post('available/:id/close')
  @Permissions({ resource: RR, action: 'canUpdate' })
  close(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.closeByCompany(id, dto, user, activeCompany(user));
  }

  // ---- Fournisseurs des articles : entreprises + produits de leur catalogue (permission REQUISITION_SUPPLIERS) ----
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
 *   POST   /requisitions/audio                         🎤 demande par audio (multipart : audios[], 5 min max chacun)
 *   POST   /requisitions/:id/audios                    🎤 ajouter un audio
 *   POST   /requisitions/:id/resend                    renvoyer une ancienne demande (livrée, introuvable, annulée) { itemIds, quantities, neededBy… }
 */
@Controller('requisitions')
@UseGuards(AuthentificationGuard)
export class RequisitionsController {
  constructor(
    private readonly requisitions: RequisitionsService,
    private readonly payments: RequisitionsPaymentService,
    private readonly audio: RequisitionAudioService,
  ) {}

  @Post()
  create(@Body() dto: CreateRequisitionDto, @CurrentUser() user: UserEntity) {
    return this.requisitions.create(dto, user);
  }

  /** 🎤 Réquisition par audio (multipart : audios[], durations?, deliveryCity?, deliveryAddress?, note?, clientPhone?, title?) */
  @Post('audio')
  @UseInterceptors(FilesInterceptor('audios', 10, requisitionAudioMulterOptions))
  createAudio(@Body() dto: CreateAudioRequisitionDto, @UploadedFiles() files: Express.Multer.File[], @CurrentUser() user: UserEntity) {
    return this.audio.createFromAudio(dto, files, user);
  }

  /** 🎤 Ajouter un audio à sa réquisition (multipart : audios[], durations?) */
  @Post(':id/audios')
  @UseInterceptors(FilesInterceptor('audios', 10, requisitionAudioMulterOptions))
  addAudio(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddRequisitionAudioDto, @UploadedFiles() files: Express.Multer.File[], @CurrentUser() user: UserEntity) {
    return this.audio.addAudio(id, dto, files, user);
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

}
