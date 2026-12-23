import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { LtaChargeAllocation, LtaChargeScope } from '../lta-accounting.enums';

/** 💰 Tarif : gain par kg (en dollars) pour une ville */
export class CreateLtaRateDto {
  @IsUUID() cityId: string;
  @Type(() => Number) @IsNumber() @Min(0) ratePerKg: number;
  /** AIR, SEA ou ALL (défaut : ALL) */
  @IsOptional() @IsIn(['AIR', 'SEA', 'ALL']) transportMode?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** SUPER_ADMIN uniquement : tarif d'une autre entreprise */
  @IsOptional() @IsUUID() companyId?: string;
}

export class UpdateLtaRateDto {
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) ratePerKg?: number;
  @IsOptional() @IsIn(['AIR', 'SEA', 'ALL']) transportMode?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** 📋 Catalogue des charges (SUPER_ADMIN) */
export class CreateLtaChargeTypeDto {
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsEnum(LtaChargeScope) appliesTo?: LtaChargeScope;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() position?: number;
}

export class UpdateLtaChargeTypeDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsEnum(LtaChargeScope) appliesTo?: LtaChargeScope;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() position?: number;
}

/** 🧾 Charge appliquée à une LTA / sous-LTA */
export class ApplyLtaChargeDto {
  @IsUUID() chargeTypeId: string;
  /** Montant de la charge pour cette LTA, en dollars (USD), OBLIGATOIRE */
  @Type(() => Number) @IsNumber() @Min(0) amount: number;
  @IsOptional() @IsEnum(LtaChargeAllocation) allocation?: LtaChargeAllocation;
  /** Obligatoire si allocation = CITY */
  @IsOptional() @IsString() @MaxLength(120) cityName?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** 🧾 Plusieurs charges d'un coup sur une LTA / sous-LTA */
export class ApplyLtaChargesBulkDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ApplyLtaChargeDto)
  charges: ApplyLtaChargeDto[];
}

export class UpdateLtaChargeDto {
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsEnum(LtaChargeAllocation) allocation?: LtaChargeAllocation;
  @IsOptional() @IsString() @MaxLength(120) cityName?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** 📊 Résumé sur une période */
export class LtaAccountingSummaryDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** true = sous-LTA seulement ; false = LTA mères seulement ; absent = toutes */
  @IsOptional() @IsIn(['true', 'false']) subLta?: string;
  /** SUPER_ADMIN : une entreprise précise */
  @IsOptional() @IsUUID() companyId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) limit?: number;
}
