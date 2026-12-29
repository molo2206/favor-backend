import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import { UserRole } from 'src/users/enum/user-role-enum';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UsePipes,
  ValidationPipe,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { TypeTransportService } from './type-transport.service';
import { CreateTypeTransportDto } from './dto/create-type-transport.dto';
import { UpdateTypeTransportDto } from './dto/update-type-transport.dto';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { FileInterceptor } from '@nestjs/platform-express';

@Controller('type-transports')
@UsePipes(new ValidationPipe({ transform: true }))
export class TypeTransportController {
  constructor(private readonly typeTransportService: TypeTransportService) {}

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Post()
  @UsePipes(new ValidationPipe({ whitelist: true }))
  @UseInterceptors(FileInterceptor('image'))
  async create(
    @Body() body: CreateTypeTransportDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return await this.typeTransportService.create(body, file);
  }

  @Get()
  @UseGuards(AuthentificationGuard)
  findAll() {
    return this.typeTransportService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.typeTransportService.findOne(id);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Patch(':id')
  @UsePipes(new ValidationPipe({ whitelist: true }))
  @UseInterceptors(FileInterceptor('image'))
  async update(
    @Param('id') id: string,
    @Body() updateTypeTransportDto: UpdateTypeTransportDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.typeTransportService.update(id, updateTypeTransportDto, file);
  }

  @UseGuards(AuthentificationGuard, AuthorizeGuard) // 🛡️ revue des routes (incident 28/12/2026)
  @AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.typeTransportService.remove(id);
  }
}
