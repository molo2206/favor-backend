import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize-roles.decorator';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  Query,
  Patch, UseGuards} from '@nestjs/common';
import { PricingService } from './pricing.service';
import { CreatePricingDto } from './dto/create-pricing.dto';
import { UpdatePricingDto } from './dto/update-pricing.dto';

@Controller('pricings')
export class PricingController {
  constructor(private readonly pricingService: PricingService) {}

  @Post()
  @UseGuards(AuthentificationGuard) // 🛡️ 28/12/2026
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  create(@Body() dto: CreatePricingDto) {
    return this.pricingService.create(dto);
  }

  @Get()
  findAll(@Query() query: { page?: string; limit?: string; cityId?: string; categoryId?: string }) {
    return this.pricingService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.pricingService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(AuthentificationGuard) // 🛡️ 28/12/2026
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  update(@Param('id') id: string, @Body() dto: UpdatePricingDto) {
    return this.pricingService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(AuthentificationGuard) // 🛡️ 28/12/2026
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  remove(@Param('id') id: string) {
    return this.pricingService.remove(id);
  }

  // Endpoint pour récupérer le tarif actif
  @Get('by-city-category/search')
  getPricing(
    @Query('cityId') cityId: string,
    @Query('categoryId') categoryId: string,
  ) {
    return this.pricingService.getPricing(cityId, categoryId);
  }
}
