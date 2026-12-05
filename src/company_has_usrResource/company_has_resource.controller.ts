import { Controller, Get, Post, Body, Patch, Param, Delete, UseGuards } from '@nestjs/common';
import { CompanyHasResourceService } from './company_has_resource.service';
import { CreateCompanyHasResourceDto } from './dto/create-company_has_resource.dto';
import { UpdateCompanyHasResourceDto } from './dto/update-company_has_resource.dto';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';

/**
 * Permissions entreprise ↔ ressource. Écritures réservées ADMIN / SUPER_ADMIN,
 * lectures réservées aux utilisateurs authentifiés.
 */
@Controller('company-has-resource')
@UseGuards(AuthentificationGuard)
export class CompanyHasResourceController {
  constructor(private readonly companyHasResourceService: CompanyHasResourceService) {}

  @Post()
  @UseGuards(AuthentificationGuard, AuthorizeGuard)
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  create(@Body() createCompanyHasResourceDto: CreateCompanyHasResourceDto) {
    return this.companyHasResourceService.create(createCompanyHasResourceDto);
  }

  @Get()
  findAll() {
    return this.companyHasResourceService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.companyHasResourceService.findOne(+id);
  }

  @Patch(':id')
  @UseGuards(AuthentificationGuard, AuthorizeGuard)
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  update(@Param('id') id: string, @Body() updateCompanyHasResourceDto: UpdateCompanyHasResourceDto) {
    return this.companyHasResourceService.update(+id, updateCompanyHasResourceDto);
  }

  @Delete(':id')
  @UseGuards(AuthentificationGuard, AuthorizeGuard)
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  remove(@Param('id') id: string) {
    return this.companyHasResourceService.remove(+id);
  }
}
