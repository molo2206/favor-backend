import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize-roles.decorator';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  Query, UseGuards} from '@nestjs/common';
import { CreateServiceZoneDto } from './dto/create-service-zone.dto';
import { UpdateServiceZoneDto } from './dto/update-service-zone.dto';
import { ServiceZonesService } from './service-zone.service';

@Controller('service-zones')
export class ServiceZonesController {
  constructor(private readonly service: ServiceZonesService) {}

  @Post()
  @UseGuards(AuthentificationGuard) // 🛡️ 28/12/2026
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  create(@Body() dto: CreateServiceZoneDto) {
    return this.service.create(dto);
  }

  @Get()
  findAll(@Query() query: { page?: string; limit?: string }) {
    return this.service.findAll(query);
  }

  @Get('check')
  checkLocation(
    @Query('lat') lat: number,
    @Query('lng') lng: number,
  ) {
    return this.service.findZoneByLocation(Number(lat), Number(lng));
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  @UseGuards(AuthentificationGuard) // 🛡️ 28/12/2026
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  update(@Param('id') id: string, @Body() dto: UpdateServiceZoneDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(AuthentificationGuard) // 🛡️ 28/12/2026
  @AuthorizeRoles(['ADMIN', 'SUPER_ADMIN'])
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
