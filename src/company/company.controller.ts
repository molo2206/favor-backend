import { invitationPageHtml } from './invitations/page/invitation-page';
import { CompanyInvitationsService } from './invitations/company-invitations.service';
import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import {
  Controller,
  Post,
  Body,
  UseGuards,
  UseInterceptors,
  Param,
  UsePipes,
  ValidationPipe,
  Put,
  Patch,
  Get,
  Query,
  UploadedFiles,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Req,
  Res,
  Delete,
} from '@nestjs/common';
import { CompanyService } from './company.service';
import {
  AnyFilesInterceptor,
  FileFieldsInterceptor,
} from '@nestjs/platform-express';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserEntity } from 'src/users/entities/user.entity';
import { CreateCompanyDto } from './dto/create-company.dto';
import { CompanyEntity } from './entities/company.entity';
import { CreateUserHasCompanyDto } from 'src/user_has_company/dto/create-user_has_company.dto';
import { UserHasCompanyEntity } from 'src/user_has_company/entities/user_has_company.entity';
import { UserHasCompanyService } from 'src/user_has_company/user_has_company.service';
import { UpdateCompanyStatusDto } from './dto/update-company-status.dto';
import { MailService } from 'src/email/email.service';
import { CreateCountryDto } from './dto/create-country.dto';
import { CreateCityDto } from './dto/create-city.dto';
import { UpdateCountryDto } from './dto/update-country.dto';
import { UpdateCityDto } from './dto/update-city.dto';
import {
  CreateCompanyAdminDto,
  ResourcePermissionDto,
} from './dto/create-company-admin.dto';
import { AuditAction } from 'src/audit/decorator/audit.decorator';
import { ActionType } from 'src/audit/enum/action-type.enum';
import { SetUserCompanyPermissionsDto, SetUserCompanyPermissionsResponseDto } from './dto/setUserCompanyPermissions.dto';
import { AssignUserToCompanyDto } from './dto/assign-user-to-company.dto';
import { UserRole } from 'src/users/enum/user-role-enum';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Permissions } from 'src/users/utility/guards/permissions.guard';
import { CompanyPermissionsGuard } from 'src/users/utility/guards/company-permissions.guard';
import { CreatePartnerDto } from './dto/create-partner.dto';
import { I18nService } from 'src/libs/common/src';
import { Request, Response } from 'express';
import { CreateCompanySettingsDto, UpdateCompanySettingsDto } from './dto/create-company-settings.dto';
import { CreateInvoiceConfigurationDto, UpdateInvoiceConfigurationDto } from './dto/invoice-configuration.dto';
import { PaginatedResponseDto } from 'src/products/dto/paginated-response.dto';

@Controller('company')
export class CompanyController {
  constructor(
    private readonly companyService: CompanyService,
private readonly invitations: CompanyInvitationsService,
    private readonly userHasCompanyService: UserHasCompanyService,
    private readonly mailService: MailService,
    @InjectRepository(UserHasCompanyEntity)
    private readonly userHasCompanyRepository: Repository<UserHasCompanyEntity>,
    private readonly i18n: I18nService,
  ) { }

  private extractLanguage(req: Request): string {
    const acceptLanguage = req.headers['accept-language'];

    if (!acceptLanguage) return 'fr';

    const primary = acceptLanguage
      .split(',')[0]
      .split(';')[0]
      .trim()
      .split('-')[0]
      .toLowerCase();

    const supported = ['fr', 'en', 'sw', 'es', 'ar'];

    return supported.includes(primary) ? primary : 'fr';
  }
  @Post()
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.CREATE, 'company')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  @UseInterceptors(AnyFilesInterceptor())
  async createCompany(
    @Req() req: Request,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() dto: CreateCompanyDto,
    @CurrentUser() currentUser: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    const logo = files.find((file) => file.fieldname === 'logo');
    const banner = files.find((file) => file.fieldname === 'banner');

    const result = await this.companyService.createCompanyWithUser(
      dto,
      currentUser,
      lang,
      logo,
      banner,
    );
    return result;
  }

  @Get('shipping/all')
  async getCompaniesWithShipping() {
    const companies = await this.companyService.getCompaniesWithShippingResource();
    return { message: 'Companies with SHIPPING resource', data: companies };
  }

  @Put()
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'company')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  @UseInterceptors(AnyFilesInterceptor())
  async updateCompany(
    @Req() req: Request,
    @Body() dto: Partial<CreateCompanyDto>,
    @UploadedFiles() files: Express.Multer.File[],
    @CurrentUser() current_user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    const logo = files.find((file) => file.fieldname === 'logo');
    const banner = files.find((file) => file.fieldname === 'banner');

    return this.companyService.updateCompanyWithUser(
      dto,
      current_user,
      lang,
      logo,
      banner,
    );
  }

  @Post('admin')
  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @AuditAction(ActionType.CREATE, 'company')
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  )
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'logo', maxCount: 1 },
      { name: 'banner', maxCount: 1 },
    ]),
  )
  async createCompanyAdmin(
    @Req() req: Request,
    @UploadedFiles()
    files: {
      logo?: Express.Multer.File[];
      banner?: Express.Multer.File[];
    },
    @Body() dto: CreateCompanyAdminDto,
  ) {
    const lang = this.extractLanguage(req);
    const logo = files?.logo?.[0];
    const banner = files?.banner?.[0];

    return this.companyService.createCompanyWithUserAdmin(dto, lang, logo, banner);
  }

  @Put('admin/:id')
  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @AuditAction(ActionType.UPDATE, 'company')
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  )
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'logo', maxCount: 1 },
      { name: 'banner', maxCount: 1 },
    ]),
  )

  async updateCompanyAdmin(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: Partial<CreateCompanyAdminDto>,
    @CurrentUser() currentUser: UserEntity,          // ✅ Utilisateur connecté
    @UploadedFiles()
    files: {
      logo?: Express.Multer.File[];
      banner?: Express.Multer.File[];
    },
  ) {
    const lang = this.extractLanguage(req);
    const logo = files?.logo?.[0];
    const banner = files?.banner?.[0];

    return this.companyService.updateCompanyWithUserAdmin(
      id,
      dto,
      lang,
      logo,
      banner,
      currentUser,                                 // ✅ Passé en 6ème position
    );
  }

  @Patch('me/active-company/:companyId')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'company')
  async setMyActiveCompany(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
    @Param('companyId') companyId: string,
  ) {
    const lang = this.extractLanguage(req);
    const updated = await this.companyService.setActiveCompany(
      user.id,
      companyId,
      lang,
    );
    return updated;
  }

  // 🏢 Changer la BRANCHE active (même logique que active-company)
  @Patch('me/active-branch/:branchId')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'company')
  async setMyActiveBranch(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
    @Param('branchId') branchId: string,
  ) {
    const lang = this.extractLanguage(req);
    return this.companyService.setActiveBranch(user.id, branchId, lang);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch(':id/status')
  async updateStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateCompanyStatusDto,
  ) {
    const lang = this.extractLanguage(req);
    return this.companyService.updateCompanyStatus(id, dto, lang);
  }

  @Post('assign')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.CREATE, 'UserHasCompanyEntity')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  async linkUserToCompany(
    @Req() req: Request,
    @Body() dto: CreateUserHasCompanyDto,
  ): Promise<{ data: UserHasCompanyEntity }> {
    const lang = this.extractLanguage(req);
    return await this.companyService.CreateUserToCompany(dto, lang);
  }

  @Get('validated')
  async getValidatedCompanies(
    @Req() req: Request,
    @Query('type') type?: string,
    @Query('countryId') countryId?: string,
    @Query('cityId') cityId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('page') page = 1,
    @Query('limit') limit = 10,
  ) {
    const lang = this.extractLanguage(req);
    return this.companyService.findCompanyValidatedByType(
      type,
      countryId,
      cityId,
      categoryId,
      Number(page),
      Number(limit),
      lang,
    );
  }

  @Get()
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'UserHasCompanyEntity')
  async getCompaniesByType(
    @Req() req: Request,
    @Query('type') type?: string,
    @Query('search') search?: string,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '10',
  ): Promise<{
    message: string;
    data: PaginatedResponseDto<CompanyEntity>;
  }> {
    const lang = this.extractLanguage(req);

    return this.companyService.findByType(
      type,
      search,
      Number(page),
      Number(limit),
      lang,
    );
  } 
  
  /** ✅ Horaires d'ouverture comme Google (statut, semaine, exceptions) — public */
  @Get(':id/opening-hours')
  async getOpeningHours(@Req() req: Request, @Param('id') id: string) {
    return this.companyService.getOpeningHours(id, this.extractLanguage(req));
  }

  /** ✅ Enregistrer les horaires (propriétaire, collaborateur ou admin) */
  @Put(':id/opening-hours')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'company')
  async updateOpeningHours(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: any,
    @CurrentUser() currentUser: UserEntity,
  ) {
    return this.companyService.updateOpeningHours(id, body, currentUser, this.extractLanguage(req));
  }

  // ============================================================
  // ✉️ INVITATIONS DES COLLABORATEURS
  // ============================================================
  /** Inviter (même chose que POST /company/admin/assign-user) */
  @Post('invitations')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.CREATE, 'company_invitations')
  async createInvitation(@Req() req: Request, @Body() dto: AssignUserToCompanyDto, @CurrentUser() user: UserEntity) {
    return this.invitations.invite(dto, user, this.extractLanguage(req));
  }

  /** Invitations de l'entreprise active (?status=PENDING|ACCEPTED|DECLINED|REVOKED|EXPIRED) */
  @Get('invitations')
  @UseGuards(AuthentificationGuard)
  async listInvitations(@Req() req: Request, @CurrentUser() user: UserEntity, @Query('status') status?: string) {
    return this.invitations.list(user, status, this.extractLanguage(req));
  }

  /** Invitations en attente du compte connecté */
  @Get('invitations/me')
  @UseGuards(AuthentificationGuard)
  async myInvitations(@Req() req: Request, @CurrentUser() user: UserEntity) {
    return this.invitations.mine(user, this.extractLanguage(req));
  }

  /** 🌐 Page HTML de l'invitation (lien de l'e-mail) : Accepter / Refuser, création de compte ou connexion */
  @Get('invitations/page')
  invitationPage(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer'); // le jeton de l'adresse ne fuit pas vers d'autres sites
    res.setHeader('X-Frame-Options', 'DENY');
    return res.send(invitationPageHtml('', this.invitations.redirectUrl()));
  }

  /** Page du lien (sans connexion) : entreprise, invitant, compte existant ou non */
  @Get('invitations/token/:token')
  async previewInvitation(@Req() req: Request, @Param('token') token: string) {
    return this.invitations.preview(token, this.extractLanguage(req));
  }

  /** Accepter : connecté (même e-mail), ou sans compte avec { fullName, phone, password } */
  @Post('invitations/token/:token/accept')
  @AuditAction(ActionType.UPDATE, 'company_invitations')
  async acceptInvitation(
    @Req() req: Request,
    @Param('token') token: string,
    @Body() body: { fullName?: string; phone?: string; password?: string },
  ) {
    const currentUser = (req as any).currentUser ?? null;
    return this.invitations.accept(token, body ?? {}, currentUser, (req as any).ip ?? null, this.extractLanguage(req));
  }

  @Post('invitations/token/:token/decline')
  async declineInvitation(@Req() req: Request, @Param('token') token: string) {
    return this.invitations.decline(token, this.extractLanguage(req));
  }

  @Post('invitations/:id/resend')
  @UseGuards(AuthentificationGuard)
  async resendInvitation(@Req() req: Request, @Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.invitations.resend(id, user, this.extractLanguage(req));
  }

  @Delete('invitations/:id')
  @UseGuards(AuthentificationGuard)
  async revokeInvitation(@Req() req: Request, @Param('id') id: string, @CurrentUser() user: UserEntity) {
    return this.invitations.revoke(id, user, this.extractLanguage(req));
  }

  @Get(':id')
  async getCompanyById(
    @Req() req: Request,
    @Param('id') id: string,
  ): Promise<{ data: CompanyEntity }> {
    const lang = this.extractLanguage(req);
    return this.companyService.findByCompany(id, lang);
  }

  @Get('my/companies')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company')
  async getMyCompanies(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    // ✅ Plateforme (x-platform) : « group » → entreprises FavorGroup ; sinon → FavorHelp
    const platform = String(
      req.headers['x-platform'] || req.headers['platform'] || req.headers['x-platform-type'] || '',
    ).toLowerCase();
    const companies = await this.companyService.findAllByUser(user.id, lang, platform);
    return { data: companies };
  }

  @Get('my/dashboard')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @AuditAction(ActionType.VIEW, 'company')
  async getDashboard(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const lang = this.extractLanguage(req);
    if (!user.activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('company_no_active', lang),
      );
    }
    return await this.companyService.getCompanyDashboard(
      user,
      startDate,
      endDate,
      lang,
    );
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post('country')
  async createCountry(
    @Req() req: Request,
    @Body() dto: CreateCountryDto,
  ) {
    const lang = this.extractLanguage(req);
    const country = await this.companyService.createCountry(dto, lang);
    return {
      message: await this.i18n.translate('company_country_created', lang),
      data: country,
    };
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post('city')
  async createCity(
    @Req() req: Request,
    @Body() dto: CreateCityDto,
  ) {
    const lang = this.extractLanguage(req);
    const city = await this.companyService.createCity(dto, lang);
    return {
      message: await this.i18n.translate('company_city_created', lang),
      data: city,
    };
  }

  @Get('city/by-name')
  async getCityByName(
    @Req() req: Request,
    @Query('name') name: string,
    @Query('countryId') countryId?: string,
  ) {
    const lang = this.extractLanguage(req);
    return this.companyService.getCityByName(name, lang);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch('country/:id')
  async updateCountry(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateCountryDto,
  ) {
    const lang = this.extractLanguage(req);
    return await this.companyService.updateCountry(id, dto, lang);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch('city/:id')
  async updateCity(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateCityDto,
  ) {
    const lang = this.extractLanguage(req);
    return await this.companyService.updateCity(id, dto, lang);
  }

  @Get('country/all')
  async getAllCountries(@Req() req: Request) {
    const lang = this.extractLanguage(req);
    return {
      message: await this.i18n.translate('company_resources_retrieved', lang),
      data: await this.companyService.getAllCountries(lang),
    };
  }

  @Get('city/all')
  async getAllCities(@Req() req: Request) {
    const lang = this.extractLanguage(req);
    return {
      message: await this.i18n.translate('company_resources_retrieved', lang),
      data: await this.companyService.getAllCities(lang),
    };
  }

  @Get('city/by-country/:countryId')
  async getCitiesByCountry(
    @Req() req: Request,
    @Param('countryId') countryId: string,
  ) {
    const lang = this.extractLanguage(req);
    return {
      message: await this.i18n.translate('company_resources_retrieved', lang),
      data: await this.companyService.getCitiesByCountry(countryId, lang),
    };
  }

  @Get('country/one/:id')
  async getCountry(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const lang = this.extractLanguage(req);
    const country = await this.companyService.getCountryById(id, lang);
    return {
      message: await this.i18n.translate('company_resources_retrieved', lang),
      data: country,
    };
  }

  @Get('city/one/:id')
  async getCity(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const lang = this.extractLanguage(req);
    const city = await this.companyService.getCityById(id, lang);
    return {
      message: await this.i18n.translate('company_resources_retrieved', lang),
      data: city,
    };
  }

  @Patch(':type/:id/toggle-status')
  @UseGuards(AuthentificationGuard)
  async toggleStatus(
    @Req() req: Request,
    @Param('type') type: 'country' | 'city',
    @Param('id') id: string,
  ) {
    const lang = this.extractLanguage(req);
    const entity = await this.companyService.toggleStatus(type, id, lang);
    const message = await this.i18n.translate('company_status_updated', lang);
    return {
      message,
      data: entity,
    };
  }

  //============================Permissions=============================

  @Post('admin/permissions')
  @UseGuards(AuthentificationGuard)
  async setUserCompanyPermissions(
    @Req() req: Request,
    @Body() dto: SetUserCompanyPermissionsDto,
    @CurrentUser() currentUser: UserEntity,
  ): Promise<{ message: string; data: SetUserCompanyPermissionsResponseDto }> {
    const lang = this.extractLanguage(req);
    return this.companyService.setUserCompanyPermissions(dto, lang, currentUser);
  }


  @Get('resources/byCompany')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company_resources')
  async getCompanyResources(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    const activeCompanyId = user.activeCompanyId;
    if (!activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('company_no_active', lang),
      );
    }
    const resources = await this.companyService.getCompanyResources(activeCompanyId, lang);
    return {
      message: await this.i18n.translate('company_resources_retrieved', lang),
      data: resources,
    };
  }

  @Post('admin/assign-user')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'company')
  async assignUserToCompany(
    @Req() req: Request,
    @Body() dto: AssignUserToCompanyDto,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    // ✉️ Invitation par e-mail (la personne doit accepter) au lieu de l'ajout direct
    return this.invitations.invite(dto, user, lang);
  }

  @Get('collaborators/bycompany')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company_collaborators')
  async getCompanyCollaborators(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
    // ✅ Filtres facultatifs : ?branchId=&cityId=&role=DELIVER&search=
    @Query('branchId') branchId?: string,
    @Query('cityId') cityId?: string,
    @Query('role') role?: string,
    @Query('search') search?: string,
  ) {
    const lang = this.extractLanguage(req);
    const activeCompanyId = user.activeCompanyId;
    if (!activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('company_no_active', lang),
      );
    }
    const collaborators = await this.companyService.getCompanyCollaborators(activeCompanyId, lang, { branchId, cityId, role, search });
    return {
      message: await this.i18n.translate('company_collaborators_retrieved', lang),
      data: collaborators,
    };
  }

  // ✅ Collaborateurs d'une entreprise donnée (fiche entreprise du back-office).
  //    Admins / super admins : toute entreprise ; autres : uniquement l'entreprise active.
  @Get('collaborators/company/:companyId')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company_collaborators')
  async getCollaboratorsOfCompany(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @CurrentUser() user: UserEntity,
    // ✅ Filtres facultatifs : ?branchId=&cityId=&role=DELIVER&search=
    @Query('branchId') branchId?: string,
    @Query('cityId') cityId?: string,
    @Query('role') role?: string,
    @Query('search') search?: string,
  ) {
    const lang = this.extractLanguage(req);
    const isAdmin = user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
    if (!isAdmin && user.activeCompanyId !== companyId) {
      throw new ForbiddenException(await this.i18n.translate('company_not_authorized', lang));
    }
    const collaborators = await this.companyService.getCompanyCollaborators(companyId, lang, { branchId, cityId, role, search });
    return {
      message: await this.i18n.translate('company_collaborators_retrieved', lang),
      data: collaborators,
    };
  }

  @Get('collaborators/bycompany/:userHasCompanyId')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company_collaborator')
  async getOneCollaboratorByUserHasCompanyId(
    @Req() req: Request,
    @Param('userHasCompanyId') userHasCompanyId: string,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: { id: userHasCompanyId },
      relations: ['company'],
    });
    if (!userHasCompany) {
      throw new NotFoundException(await this.i18n.translate('company_not_found', lang));
    }
    if (
      userHasCompany.company.id !== user.activeCompanyId &&
      user.role !== UserRole.ADMIN
    ) {
      throw new ForbiddenException(await this.i18n.translate('company_not_authorized', lang));
    }

    const collaborator =
      await this.companyService.getOneCollaboratorByUserHasCompanyId(
        userHasCompanyId,
        lang,
      );
    return {
      message: await this.i18n.translate('company_collaborators_retrieved', lang),
      data: collaborator,
    };
  }

  @Patch('collaborators/:userHasCompanyId/permissions')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.UPDATE, 'company_collaborator_permissions')
  async updateUserCompanyPermissions(
    @Req() req: Request,
    @Param('userHasCompanyId') userHasCompanyId: string,
    @Body() body: { branchId?: string; isCrossBranch?: boolean; resources: ResourcePermissionDto[] },
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    const result = await this.companyService.updateUserCompanyPermissions(
      userHasCompanyId,
      body.branchId,
      body.resources,
      user,
      lang,
      body.isCrossBranch,
    );
    return { message: result.message };
  }

  /** ✅ Supprimer un collaborateur de l'entreprise active */
  @Delete('collaborators/:userHasCompanyId')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.DELETE, 'company_collaborator')
  async removeCollaborator(
    @Req() req: Request,
    @Param('userHasCompanyId') userHasCompanyId: string,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    return this.companyService.removeCollaborator(userHasCompanyId, user, lang);
  }

  @Post('partner')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'COMPANY', action: 'canUpdate' })
  async createPartner(
    @Req() req: Request,
    @Body() dto: CreatePartnerDto,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    return this.companyService.createPartner(dto, user, lang);
  }

  @Get('partners/all')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'COMPANY', action: 'canUpdate' })
  async getPartners(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);
    return this.companyService.getPartners(user, lang);
  }

  @Post('settings')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @AuditAction(ActionType.CREATE, 'company_settings')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  async createCompanySettings(
    @Req() req: Request,
    @Body() dto: CreateCompanySettingsDto,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    // Vérifier que l'utilisateur a accès à cette entreprise
    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: dto.companyId }
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    return this.companyService.createCompanySettings(dto, lang);
  }

  @Patch('settings/:companyId')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @AuditAction(ActionType.UPDATE, 'company_settings')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  async updateCompanySettings(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @Body() dto: UpdateCompanySettingsDto,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    // Vérifier que l'utilisateur a accès à cette entreprise
    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: companyId }
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    return this.companyService.updateCompanySettings(companyId, dto, lang);
  }

  @Get('settings/:companyId')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company_settings')
  async getCompanySettings(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    // Vérifier que l'utilisateur a accès à cette entreprise
    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: companyId }
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    return this.companyService.getCompanySettings(companyId, lang);
  }

  @Get('settings/one/:id')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company_settings')
  async getOneCompanySettings(
    @Req() req: Request,
    @Param('id') id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    // Récupérer les paramètres pour vérifier l'accès
    const settings = await this.companyService.getOneCompanySettings(id, lang);

    // Vérifier que l'utilisateur a accès à cette entreprise
    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: settings.data.companyId }
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    return settings;
  }

  @Get('settings/me')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'company_settings')
  async getMyCompanySettings(
    @Req() req: Request,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    if (!user.activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('company_no_active', lang),
      );
    }

    return this.companyService.getCompanySettings(user.activeCompanyId, lang);
  }

  @Patch('settings/me')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'COMPANY', action: 'canUpdate' })
  @AuditAction(ActionType.UPDATE, 'company_settings')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  async updateMyCompanySettings(
    @Req() req: Request,
    @Body() dto: UpdateCompanySettingsDto,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    if (!user.activeCompanyId) {
      throw new BadRequestException(
        await this.i18n.translate('company_no_active', lang),
      );
    }

    return this.companyService.updateCompanySettings(user.activeCompanyId, dto, lang);
  }

  // ============================================
  // ✅ INVOICE CONFIGURATION
  // ============================================

  /**
   * Récupérer la configuration de facture d'une company
   */
  @Get('invoice-configuration/:companyId')
  @UseGuards(AuthentificationGuard)
  @AuditAction(ActionType.VIEW, 'invoice_configuration')
  async getInvoiceConfiguration(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    // Vérifier que l'utilisateur a accès à cette entreprise
    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: companyId },
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    return this.companyService.getInvoiceConfiguration(companyId, lang);
  }

  /**
   * Créer ou mettre à jour la configuration de facture
   */
  @Post('invoice-configuration/:companyId')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'COMPANY', action: 'canUpdate' })
  @AuditAction(ActionType.UPDATE, 'invoice_configuration')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  @UseInterceptors(AnyFilesInterceptor())   // ✅ AJOUT
  async createOrUpdateInvoiceConfiguration(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @Body() dto: CreateInvoiceConfigurationDto,
    @CurrentUser() user: UserEntity,
    @UploadedFiles() files: Express.Multer.File[],   // ✅ AJOUT
  ) {
    const lang = this.extractLanguage(req);

    // Vérifier que l'utilisateur a accès à cette entreprise
    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: companyId },
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    // ✅ Récupérer le fichier logo
    const logoFile = files?.find((file) => file.fieldname === 'logo');

    return this.companyService.createOrUpdateInvoiceConfiguration(
      companyId,
      dto,
      lang,
      logoFile,        // ✅ passer le fichier
    );
  }

  /**
   * Mettre à jour partiellement la configuration de facture
   */
  @Patch('invoice-configuration/:companyId')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'COMPANY', action: 'canUpdate' })
  @AuditAction(ActionType.UPDATE, 'invoice_configuration')
  @UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
  @UseInterceptors(AnyFilesInterceptor())   // ✅ AJOUT
  async updateInvoiceConfiguration(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @Body() dto: UpdateInvoiceConfigurationDto,
    @CurrentUser() user: UserEntity,
    @UploadedFiles() files: Express.Multer.File[],   // ✅ AJOUT
  ) {
    const lang = this.extractLanguage(req);

    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: companyId },
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    // ✅ Récupérer le fichier logo
    const logoFile = files?.find((file) => file.fieldname === 'logo');

    return this.companyService.updateInvoiceConfiguration(
      companyId,
      dto,
      lang,
      logoFile,        // ✅ passer le fichier
    );
  }

  /**
   * Supprimer la configuration de facture
   */
  @Delete('invoice-configuration/:companyId')
  @UseGuards(AuthentificationGuard, CompanyPermissionsGuard)
  @Permissions({ resource: 'COMPANY', action: 'canManage' })
  @AuditAction(ActionType.DELETE, 'invoice_configuration')
  async deleteInvoiceConfiguration(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @CurrentUser() user: UserEntity,
  ) {
    const lang = this.extractLanguage(req);

    const userHasCompany = await this.userHasCompanyRepository.findOne({
      where: {
        user: { id: user.id },
        company: { id: companyId },
      },
    });

    if (!userHasCompany && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        await this.i18n.translate('company_not_authorized', lang),
      );
    }

    return this.companyService.deleteInvoiceConfiguration(companyId, lang);
  }

}
