// create-exchange-rate.dto.ts
import { IsNotEmpty, IsString, IsNumber, IsOptional, IsBoolean, Min, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateExchangeRateDto {
  @ApiProperty({ example: 'USD', description: 'Devise de référence : 1 baseCurrency = value currency (défaut USD)', required: false })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{2,10}$/, { message: 'baseCurrency doit être un code devise de 2 à 10 caractères' })
  baseCurrency?: string;

  @ApiProperty({ example: 'USD', description: 'Devise' })
  @IsNotEmpty()
  @IsString()
  currency: string;

  @ApiProperty({ example: 2850, description: 'Taux de change' })
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  value: number;

  @ApiProperty({ example: true, description: 'Statut', required: false })
  @IsOptional()
  @IsBoolean()
  status?: boolean;
}