// src/order-expedition/order-expedition.dto.ts
import { Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { ExpeditionConversionMode, ExpeditionHandoverMode } from './order-expedition.enums';

/** Choix de l'entreprise d'expédition pour une ville de départ, envoyé à la création de la commande */
export class OrderExpeditionChoiceDto {
  /** Ville de départ (celle des vendeurs) */
  @IsUUID() originCityId: string;
  @IsUUID() shippingCompanyId: string;
}

export class ChooseExpeditionCompanyDto {
  @IsUUID() shippingCompanyId: string;
}

export class SetHandoverDto {
  @IsEnum(ExpeditionHandoverMode) mode: ExpeditionHandoverMode;
}

export class ReceiveVendorDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ShippingCompaniesQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}

/** « Transformer en shipment » : directement (sans supply) ou par supply */
export class ConvertGroupToShipmentDto {
  /** DIRECT (défaut) : shipment créé directement · SUPPLY : shipment + un supply par vendeur */
  @IsOptional() @IsEnum(ExpeditionConversionMode) mode?: ExpeditionConversionMode;
  /** Changer l'entreprise d'expédition au moment de la transformation (facultatif) */
  @IsOptional() @IsUUID() shippingCompanyId?: string;
  /** Poids total (kg) et frais d'expédition, si déjà connus (sinon l'entreprise les mettra plus tard) */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) weight?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) shippingPrice?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
