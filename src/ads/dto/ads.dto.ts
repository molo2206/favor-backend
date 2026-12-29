import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { AdBannerTarget, AdCampaignStatus, AdFormat, AdPaymentMethod, AdPlacement } from '../ads.enums';

const cleanPhone = ({ value }: { value: any }) => (typeof value === 'string' ? value.replace(/[\s\-().]/g, '') : value);
const PHONE = /^\+?[0-9]{8,15}$/;
/** Accepte un tableau JSON, une liste séparée par des virgules ou une seule valeur (multipart) */
const toArray = ({ value }: { value: any }) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    const s = value.trim();
    if (s.startsWith('[')) {
      try {
        return JSON.parse(s);
      } catch {
        return [s];
      }
    }
    return s.split(',').map((v) => v.trim()).filter(Boolean);
  }
  return [value];
};

// ============================================================
// FORFAITS (admin)
// ============================================================
export class CreateAdPlanDto {
  @IsString() @Matches(/^[A-Z0-9_]{2,50}$/)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  code: string;

  @IsString() @MinLength(2) @MaxLength(120)
  name: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsEnum(AdFormat)
  format: AdFormat;

  @IsEnum(AdPlacement)
  placement: AdPlacement;

  /** Vide = toutes les villes */
  @IsOptional() @IsUUID()
  cityId?: string;

  @IsOptional() @IsUUID()
  countryId?: string;

  @IsOptional() @IsUUID()
  categoryId?: string;

  /** SHOP, RESTAURANT, GROCERY, CAR, SERVICE, HOTEL… ; vide = tous */
  @IsOptional() @IsString() @MaxLength(30)
  companyType?: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(365)
  durationDays: number;

  @Type(() => Number) @IsNumber() @Min(0)
  price: number;

  @IsOptional() @IsString() @Matches(/^[A-Z0-9]{2,10}$/)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  currency?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50)
  maxItems?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  priority?: number;

  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1') @IsBoolean()
  isActive?: boolean;

  @IsOptional() @Type(() => Number) @IsInt()
  position?: number;
}

export class UpdateAdPlanDto extends PartialType(CreateAdPlanDto) { }

export class AdPlansQueryDto {
  @IsOptional() @IsEnum(AdFormat)
  format?: AdFormat;

  @IsOptional() @IsEnum(AdPlacement)
  placement?: AdPlacement;

  /** Catégorie ciblée (pour les tarifs par catégorie) */
  @IsOptional() @IsUUID()
  categoryId?: string;
}

// ============================================================
// CAMPAGNES (entreprise)
// ============================================================
export class CreateAdCampaignDto {
  @IsEnum(AdFormat)
  format: AdFormat;

  @IsEnum(AdPlacement)
  placement: AdPlacement;

  @IsUUID()
  planId: string;

  @IsString() @MinLength(2) @MaxLength(150)
  title: string;

  /** PRODUCT : produits de l'entreprise à sponsoriser */
  @IsOptional() @Transform(toArray) @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true })
  productIds?: string[];

  /** Ciblage : catégorie (pages de catégorie, tarifs par catégorie) */
  @IsOptional() @IsUUID()
  categoryId?: string;

  /** Ciblage : mots-clés de recherche (séparés par des virgules) */
  @IsOptional() @IsString() @MaxLength(500)
  keywords?: string;

  /** Ciblage : une autre ville que celle de l'entreprise (par défaut : ville de l'entreprise) */
  @IsOptional() @IsUUID()
  cityId?: string;

  /** BANNER : destination du clic */
  @IsOptional() @IsEnum(AdBannerTarget)
  bannerTargetType?: AdBannerTarget;

  @IsOptional() @IsUUID()
  bannerTargetId?: string;

  @IsOptional() @IsUrl({ require_protocol: true, protocols: ['https'] }) @MaxLength(500)
  bannerUrl?: string;
}

export class UpdateAdCampaignDto extends PartialType(CreateAdCampaignDto) { }

export class MyAdCampaignsQueryDto {
  @IsOptional() @IsEnum(AdCampaignStatus)
  status?: AdCampaignStatus;

  @IsOptional() @IsEnum(AdFormat)
  format?: AdFormat;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;
}

export class PayAdCampaignDto {
  @IsEnum(AdPaymentMethod)
  @IsIn([AdPaymentMethod.FPAY, AdPaymentMethod.MOBILE_MONEY])
  paymentMethod: AdPaymentMethod;

  /** FPAY : jeton FPay */
  @IsOptional() @IsString()
  access_token?: string;

  /** MOBILE_MONEY : opérateur Pawapay (ex. VODACOM_MPESA_COD, AIRTEL_COD, ORANGE_COD) */
  @IsOptional() @IsString() @MaxLength(60)
  provider?: string;

  /** MOBILE_MONEY : numéro qui paie */
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE)
  phone?: string;

  /** Frais de transaction calculés par le front (ajoutés au prix du forfait) */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  transactionFee?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  appliedFeeRate?: number;

  /** Devise envoyée par le front (sinon celle du forfait) */
  @IsOptional() @IsString() @Matches(/^[A-Z0-9]{2,10}$/)
  currency?: string;

  /** Moyen de paiement enregistré de l'utilisateur */
  @IsOptional() @IsUUID()
  paymentMethodId?: string;
}

// ============================================================
// ADMIN
// ============================================================
export class AdminAdCampaignsQueryDto extends MyAdCampaignsQueryDto {
  @IsOptional() @IsUUID()
  companyId?: string;

  @IsOptional() @IsUUID()
  cityId?: string;
  /** INTERNAL (entreprises) ou EXTERNAL (annonceurs externes) */
  @IsOptional() @IsString()
  source?: string;
}

export class RejectAdCampaignDto {
  @IsString() @MinLength(3) @MaxLength(500)
  reason: string;
}

export class ManualAdPaymentDto {
  /** Référence du reçu (espèces, virement…) */
  @IsOptional() @IsString() @MaxLength(100)
  reference?: string;
}

// ============================================================
// PUBLIC (diffusion et mesure)
// ============================================================
export class SponsoredQueryDto {
  @IsOptional() @IsUUID()
  cityId?: string;

  @IsOptional() @IsUUID()
  countryId?: string;

  @IsOptional() @IsUUID()
  categoryId?: string;

  @IsOptional() @IsEnum(AdPlacement)
  placement?: AdPlacement;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10)
  limit?: number;
}

export class AdEventsDto {
  /** Campagnes affichées à l'écran */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true })
  impressions?: string[];

  /** Campagnes cliquées */
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true })
  clicks?: string[];
}
