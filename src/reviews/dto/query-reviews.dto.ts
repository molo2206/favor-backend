import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class QueryReviewsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  /** Filtrer par nombre d'étoiles (1 à 5). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  stars?: number;

  /** Tri : récents / mieux notés / plus utiles. */
  @IsOptional()
  @IsIn(['recent', 'top', 'helpful'])
  sort?: 'recent' | 'top' | 'helpful' = 'recent';

  /** '1' ou 'true' → uniquement les avis avec photos. */
  @IsOptional()
  @IsIn(['1', 'true'])
  withPhotos?: string;
}
