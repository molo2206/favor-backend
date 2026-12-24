import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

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

/** 📋 Liste des versements de tous les shipments (admin) */
export class ShipmentPaymentsQueryDto {
  /** Du (date de paiement, AAAA-MM-JJ) */
  @IsOptional() @IsDateString() from?: string;
  /** Au (inclus) */
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** MANUAL | MOBILE_MONEY */
  @IsOptional() @IsIn(['MANUAL', 'MOBILE_MONEY']) method?: string;
  /** SUCCESS (défaut) | CANCELLED | ALL */
  @IsOptional() @IsIn(['SUCCESS', 'CANCELLED', 'ALL']) status?: string;
  @IsOptional() @IsString() @MaxLength(30) currency?: string;
  /** N° du shipment, client, téléphone, référence du versement */
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsUUID() collectedById?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}
