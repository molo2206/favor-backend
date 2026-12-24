import { Type } from 'class-transformer';
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';

/** 💵 Enregistrer un versement (partiel ou le reste) sur l'expédition */
export class CreateShipmentPartialPaymentDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre.' })
  @Min(0.01, { message: 'Le montant doit être supérieur à 0.' })
  amount: number;

  /** 🏢 Branche où le montant est payé (Beni, Cotonou…) : choisie par celui qui encaisse */
  @IsUUID('all', { message: 'Choisissez la branche où le montant est payé.' })
  branchId: string;

  /** MANUAL (cash, banque…) ou MOBILE_MONEY (reçu sur le téléphone : capture obligatoire en preuve, champ « proof ») */
  @IsIn(['MANUAL', 'MOBILE_MONEY'])
  method: 'MANUAL' | 'MOBILE_MONEY';

  /** Manuel : mode (CASH, BANK…) ; Mobile Money : opérateur (M-PESA, ORANGE MONEY, AIRTEL MONEY…) */
  @IsOptional() @IsString() @MaxLength(60)
  provider?: string;

  /** Mobile Money : numéro qui a payé (facultatif) */
  @IsOptional() @IsString() @MaxLength(30)
  phone?: string;

  /** N° de reçu, bordereau ou n° de transaction Mobile Money */
  @IsOptional() @IsString() @MaxLength(100)
  reference?: string;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

export class CancelShipmentPaymentDto {
  @IsNotEmpty({ message: 'Indiquez le motif de l\'annulation.' }) @IsString() @MaxLength(500)
  reason: string;
}
