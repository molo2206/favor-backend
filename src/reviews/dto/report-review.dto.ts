import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ReportReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Le motif ne peut dépasser 500 caractères.' })
  reason?: string;
}
