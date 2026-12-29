import {
  IsOptional,
  IsString,
  IsUUID,
  IsInt,
  Min,
  Max,
  MaxLength,
  IsEnum,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ProductVideoVisibility } from '../enum/product-video.enum';
import { CompanyType } from 'src/company/enum/type.company.enum';

/** Préparer un upload vidéo Cloudflare (route séparée, avant/pendant la création produit). */
export class CreateVideoUploadDto {
  // Produit auquel rattacher la vidéo (optionnel : peut être lié plus tard à la création du produit).
  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  caption?: string;

  @IsOptional()
  @IsEnum(ProductVideoVisibility)
  visibility?: ProductVideoVisibility;
}

/** Ajouter un commentaire (ou une réponse si parentId). */
export class CreateCommentDto {
  @IsString()
  @MaxLength(2000)
  content: string;

  @IsOptional()
  @IsUUID()
  parentId?: string;
}

/** Pagination générique pour le feed et les commentaires. */
export class FeedQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  /**
   * ✅ Filtre du fil Reels par type d'entreprise (onglets Boutique / Restaurant / Marché).
   *    Absent = « Tout ». Une valeur inconnue renvoie 400 (@IsEnum).
   */
  @IsOptional()
  @IsEnum(CompanyType, {
    message: `type doit être l'une des valeurs : ${Object.values(CompanyType).join(', ')}`,
  })
  type?: CompanyType;

  /** ✅ Accepté sans effet de validation (envoyé par les apps). */
  @IsOptional()
  @IsString()
  countryId?: string;

  /** ✅ Accepté sans effet de validation (envoyé par les apps). */
  @IsOptional()
  @IsString()
  language?: string;

  /**
   * ✅ Graine de mélange du fil (façon TikTok « Pour toi »).
   *    Le client la génère UNE fois par session et la renvoie à CHAQUE page →
   *    ordre varié non chronologique, mais pagination cohérente (pas de doublons).
   *    Absente : une graine stable est dérivée côté serveur (utilisateur + heure).
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  seed?: number;
}

/** Réglage des commentaires par le propriétaire. */
export class CommentsSettingsDto {
  @IsOptional()
  commentsEnabled?: boolean;
}
