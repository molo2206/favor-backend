import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Attribut choisi pour un nouvel article (même forme qu'à la création de la commande) */
export class EditOrderItemAttributeDto {
  @IsUUID()
  attributeId: string;

  @IsOptional()
  @IsUUID()
  attributeValueId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  value?: string | null;
}

/**
 * Une ligne de modification :
 *  - article existant : orderItemId + quantity (0 ou remove=true → l'article est retiré)
 *  - nouvel article   : productId + quantity (+ price, variationId, attributes)
 */
export class EditOrderItemDto {
  @IsOptional()
  @IsUUID()
  orderItemId?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  quantity: number;

  @IsOptional()
  @IsBoolean()
  remove?: boolean;

  /** Prix unitaire d'un NOUVEL article (dans la devise de la commande). Ignoré pour un article existant. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price?: number;

  @IsOptional()
  @IsUUID()
  variationId?: string | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EditOrderItemAttributeDto)
  attributes?: EditOrderItemAttributeDto[];

  /** 📝 Note pour le restaurant / la boutique (envoyer "" pour l'effacer) */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerNote?: string;
}

export class EditOrderDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EditOrderItemDto)
  items?: EditOrderItemDto[];

  /** Nouvelle adresse de livraison (une adresse du client) */
  @IsOptional()
  @IsUUID()
  addressUserId?: string;

  /** Motif : obligatoire pour le gestionnaire (« à la demande du client par téléphone »…) */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  /** 📝 Note pour le restaurant / la boutique (envoyer "" pour l'effacer) */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerNote?: string;
}
