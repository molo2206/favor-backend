// src/order-expedition/order-expedition.dto.ts
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ExpeditionHandoverMode } from './order-expedition.enums';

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
