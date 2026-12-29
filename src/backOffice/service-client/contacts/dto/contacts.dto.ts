import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ContactRefType } from '../enums/contact-ref-type.enum';
import { ObjectivePeriodicity } from '../enums/objective-periodicity.enum';

/** Créer / modifier un objectif de contact */
export class UpsertObjectiveDto {
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  /** Filtres by-destination (type, city, country, shippingCompanyId, onlySellers…) */
  @IsOptional() @IsObject() filters?: Record<string, any>;
  @IsOptional() @IsEnum(ObjectivePeriodicity) periodicity?: ObjectivePeriodicity;
  @IsOptional() @IsInt() @Min(0) targetCount?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Dates prévues (facultatives), format AAAA-MM-JJ */
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  /** Responsable : seul un SUPER_ADMIN peut créer / attribuer un objectif pour quelqu'un d'autre */
  @IsOptional() @IsString() ownerId?: string;
}

/** Conclure / annuler un objectif */
export class CompleteObjectiveDto {
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

/** Historique d'un objectif */
export class ObjectiveHistoryQueryDto {
  @IsOptional() @IsString() periodKey?: string;
  @IsOptional() @IsString() clientUserId?: string;
  @IsOptional() @IsString() agentId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

/** Disponibiliser une LTA au service client d'une entreprise précise */
export class ReleaseLtaDto {
  @IsString() companyId: string;
}

/** Marquer un client « contacté » (+ note facultative) */
export class MarkContactedDto {
  @IsString() clientUserId: string;
  @IsOptional() @IsEnum(ContactRefType) refType?: ContactRefType;
  @IsOptional() @IsString() refId?: string;
  /** Rattacher le contact à un objectif (période courante calculée automatiquement) */
  @IsOptional() @IsString() objectiveId?: string;
  @IsOptional() @IsString() note?: string;
  /** false pour décocher (par défaut true) */
  @IsOptional() @IsBoolean() contacted?: boolean;
}

/** État « contacté » pour une liste de clients (à fusionner avec by-destination) */
export class ContactStatusDto {
  @IsArray() @ArrayNotEmpty() @IsString({ each: true }) clientUserIds: string[];
  /** Si fourni → état pour la période EN COURS de cet objectif */
  @IsOptional() @IsString() objectiveId?: string;
  @IsOptional() @IsEnum(ContactRefType) refType?: ContactRefType;
  @IsOptional() @IsString() refId?: string;
}
