import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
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

const toBool = ({ value }: any) =>
  value === true || value === 'true' || value === '1' || value === 1 ? true : value === false || value === 'false' || value === '0' || value === 0 ? false : value;

export class CreateHolidayGreetingDto {
  /** Identifiant unique de la fête : CHRISTMAS, NEW_YEAR, INDEPENDENCE_DAY… (lettres majuscules, chiffres, _) */
  @IsNotEmpty({ message: 'Indiquez le code de la fête (ex. CHRISTMAS).' }) @IsString() @MaxLength(40)
  @Matches(/^[A-Za-z0-9_]+$/, { message: 'Code : lettres, chiffres et _ seulement.' })
  code: string;
  @IsNotEmpty({ message: 'Indiquez le nom de la fête.' }) @IsString() @MaxLength(100) label: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(12) month: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(31) day: number;
  /** HH:mm, heure de Goma (défaut 09:00) */
  @IsOptional() @IsString() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Heure au format HH:mm.' }) sendTime?: string;
  @IsNotEmpty({ message: 'Indiquez le titre.' }) @IsString() @MaxLength(150) title: string;
  /** {{year}} = année en cours */
  @IsNotEmpty({ message: 'Indiquez le texte.' }) @IsString() @MaxLength(500) body: string;
  @IsOptional() @Transform(toBool) @IsBoolean() enabled?: boolean;
  /** Adresse d'une image déjà en ligne (sinon envoyez le fichier « image ») */
  @IsOptional() @IsString() @MaxLength(500) imageUrl?: string;
}

/**
 * 🎄 MESSAGES DE FÊTES (Help : ADMIN / SUPER_ADMIN)
 *   POST  /admin/holiday-greetings              form-data : image (fichier), code, label, month, day, sendTime, title, body, enabled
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

  /** Créer un message de fête ; l'image s'envoie en form-data dans le champ « image » */
  @Post()
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 10 * 1024 * 1024 } }))
  create(@Body() dto: CreateHolidayGreetingDto, @UploadedFile() image?: Express.Multer.File) {
    return this.greetings.create(dto, image);
  }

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
