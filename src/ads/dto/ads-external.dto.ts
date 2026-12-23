import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUrl, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { AdCampaignStatus, AdExternalPaymentMethod } from '../ads.enums';

const toBool = ({ value }: { value: any }) => (value === undefined || value === null || value === '' ? undefined : ['true', '1', 'yes', true, 1].includes(value));

// ============================================================
// ANNONCEURS EXTERNES
// ============================================================
export class CreateAdAdvertiserDto {
  @IsString() @MaxLength(150) name: string;
  @IsOptional() @IsString() @MaxLength(150) contactName?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(150) email?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsString() @MaxLength(100) sector?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}

export class UpdateAdAdvertiserDto {
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) contactName?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(150) email?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsString() @MaxLength(100) sector?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}

export class AdAdvertisersQueryDto {
  @IsOptional() @IsString() search?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}

// ============================================================
// CAMPAGNES EXTERNES (bannières)
// ============================================================
export class CreateExternalCampaignDto {
  @IsUUID() advertiserId: string;
  @IsString() @MaxLength(150) title: string;
  /** Où la bannière s'affiche : HOME (accueil) ou CATEGORY (pages de catégorie) */
  @IsIn(['HOME', 'CATEGORY']) placement: 'HOME' | 'CATEGORY';
  /** Lien ouvert au clic (site de l'annonceur) */
  @IsUrl({ require_protocol: true }) @MaxLength(500) url: string;
  /** Début et fin de diffusion (choisis librement ; début dans le futur = campagne programmée) */
  @IsDateString() startsAt: string;
  @IsDateString() endsAt: string;
  /** Montant du contrat (USD) */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) contractAmount?: number;
  /** Ciblage facultatif */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  /** 1 à 10 : plus la priorité est haute, plus la bannière passe souvent devant */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) priority?: number;
}

export class UpdateExternalCampaignDto {
  @IsOptional() @IsString() @MaxLength(150) title?: string;
  @IsOptional() @IsIn(['HOME', 'CATEGORY']) placement?: 'HOME' | 'CATEGORY';
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(500) url?: string;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @IsDateString() endsAt?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) contractAmount?: number;
  /** Envoyer une chaîne vide pour retirer un ciblage */
  @IsOptional() @IsString() cityId?: string;
  @IsOptional() @IsString() countryId?: string;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) priority?: number;
}

export class ExternalCampaignsQueryDto {
  @IsOptional() @IsUUID() advertiserId?: string;
  @IsOptional() @IsEnum(AdCampaignStatus) status?: AdCampaignStatus;
  @IsOptional() @IsString() search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

/** Paiement reçu d'un annonceur externe (enregistré par l'admin) — EN ENTIER : le montant est celui du contrat */
export class AddExternalPaymentDto {
  /** Facultatif : s'il est envoyé, il doit être égal au montant du contrat */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) amount?: number;
  @IsEnum(AdExternalPaymentMethod) method: AdExternalPaymentMethod;
  /** N° de reçu, de virement, de transaction… */
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  /** Date du paiement (défaut : maintenant) */
  @IsOptional() @IsDateString() paidAt?: string;
}
