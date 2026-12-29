import { Transform, Type } from 'class-transformer';
import { IsNumber, IsOptional, IsPositive, IsString, Matches } from 'class-validator';

export class CreateTauxCompanyDto {
  /** Taux du jour : combien d'unités de la devise choisie pour 1 USD (ex. 2300 CDF, 600 XOF) */
  @Type(() => Number)
  @IsNumber()
  @IsPositive({ message: 'Le taux doit être supérieur à 0' })
  value: number;

  /** Devise choisie par l'entreprise (ex. CDF, XOF, UGX). Par défaut : CDF */
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z]{3}$/, { message: 'La devise doit être un code de 3 lettres (ex. CDF, XOF, USD)' })
  currency?: string;
}
