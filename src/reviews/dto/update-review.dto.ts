import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateReviewDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La note doit être un entier entre 1 et 5.' })
  @Min(1, { message: 'La note minimale est 1.' })
  @Max(5, { message: 'La note maximale est 5.' })
  rating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'Le commentaire ne peut dépasser 2000 caractères.' })
  comment?: string;

  /** Remplace les photos existantes si fourni. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];
}
