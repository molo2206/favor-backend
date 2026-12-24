import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { AuthentificationGuard } from 'src/users/utility/guards/authentification.guard';
import { AuthorizeGuard } from 'src/users/utility/guards/authorization.guard';
import { AuthorizeRoles } from 'src/users/utility/decorators/authorize.roles.decorator';
import { CurrentUser } from 'src/users/utility/decorators/current-user-decorator';
import { UserRole } from 'src/users/enum/user-role-enum';
import { UserEntity } from 'src/users/entities/user.entity';
import { HolidayGreetingsService } from './holiday-greetings.service';

export class UpdateHolidayGreetingDto {
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @IsOptional() @IsString() @MaxLength(150) title?: string;
  /** {{year}} = année en cours */
  @IsOptional() @IsString() @MaxLength(500) body?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) month?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) day?: number;
  /** HH:mm, heure de Goma */
  @IsOptional() @IsString() @MaxLength(5) sendTime?: string;
  @IsOptional() @Transform(({ value }) => (value === true || value === 'true' || value === '1' || value === 1 ? true : value === false || value === 'false' || value === '0' || value === 0 ? false : value)) @IsBoolean() enabled?: boolean;
  /** Remplacer l'image (adresse publique) */
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string;
}

/**
 * 🎄 MESSAGES DE FÊTES (Help : ADMIN / SUPER_ADMIN)
 *   GET   /admin/holiday-greetings              liste (+ aperçu, envoyé cette année ?)
 *   PATCH /admin/holiday-greetings/:id          form-data (ou JSON) : image (fichier), label, title, body, month, day, sendTime, enabled, imageUrl
 *   POST  /admin/holiday-greetings/:id/test     m'envoyer le message pour vérifier
 *   POST  /admin/holiday-greetings/:id/send-now envoyer maintenant à tout le monde (une fois par an)
 */
@Controller('admin/holiday-greetings')
@UseGuards(AuthentificationGuard, AuthorizeGuard)
@AuthorizeRoles([UserRole.ADMIN, UserRole.SUPER_ADMIN])
export class HolidayGreetingsController {
  constructor(private readonly greetings: HolidayGreetingsService) {}

  @Get()
  list() {
    return this.greetings.list();
  }

  /** Modifier le message ; l'image s'envoie en form-data dans le champ « image » */
  @Patch(':id')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 10 * 1024 * 1024 } }))
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHolidayGreetingDto, @UploadedFile() image?: Express.Multer.File) {
    return this.greetings.update(id, dto, image);
  }

  @Post(':id/test')
  test(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.greetings.test(id, user);
  }

  @Post(':id/send-now')
  sendNow(@Param('id', ParseUUIDPipe) id: string) {
    return this.greetings.sendNow(id);
  }
}
