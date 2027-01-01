// create-order.dto.ts
import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
  Min,
  Length,
  Matches,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateOrderItemDto } from 'src/order-item/dto/create-order-item.dto';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { CompanyActivity } from 'src/company/enum/activity.company.enum';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { OrderExpeditionChoiceDto } from 'src/order-expedition/order-expedition.dto';

export class CreateOrderDto {
  /** 📦 Expédition (commande SHOP) : entreprise d'expédition choisie par ville de départ des vendeurs éloignés */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderExpeditionChoiceDto)
  expeditions?: OrderExpeditionChoiceDto[];

  @Type(() => Number)
  @IsNumber()
  @IsNotEmpty()
  totalAmount: number;

  @IsNotEmpty()
  addressUserId: string;

  @IsOptional()
  @IsEnum(CompanyType, {
    message: `Le type d'entreprise doit être l'une des valeurs suivantes : ${Object.values(CompanyType).join(', ')}`,
  })
  type?: CompanyType;

  @IsOptional()
  @IsEnum(CompanyActivity, {
    message: `Company activité doit être l'une des valeurs suivantes : ${Object.values(CompanyActivity).join(', ')}`,
  })
  shopType?: CompanyActivity;

  @IsString()
  @IsNotEmpty()
  currency: string;

  @IsOptional()
  @IsString()
  @Length(4, 4, { message: 'Le PIN doit contenir exactement 4 chiffres' })
  @Matches(/^\d+$/, { message: 'Le PIN doit contenir uniquement des chiffres' })
  pin?: string;

  @IsOptional()
  @IsString()
  whatsapp_number?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  orderItems: CreateOrderItemDto[];

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsEnum(PaymentMethod, {
    message: `paymentMethod doit être ${Object.values(PaymentMethod).join(', ')}`,
  })
  paymentMethod?: PaymentMethod;

  // Nouveaux champs
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  shippingCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  appliedFeeRate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  grandTotal?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  transactionFee?: number;

  /** ✅ Moyen de paiement enregistré de l'utilisateur (Mobile Money, FPay, Cash) : remplit mode, opérateur, numéro */
  @IsOptional()
  @IsUUID()
  paymentMethodId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Le token d\'accès FPay est requis pour le paiement FPAY' })
  access_token?: string;

  /**
   * ✅ Entreprise de livraison choisie par le client (type LOGISTIC_AGENCY).
   * Utilisé notamment pour les commandes SHOP : l'agence logistique sélectionnée
   * pourra retrouver et traiter la livraison.
   */
  @IsOptional()
  @IsUUID('4', { message: 'deliveryCompanyId doit être un UUID valide' })
  deliveryCompanyId?: string;

  /** 📝 Note pour le restaurant / la boutique (facultatif, 500 caractères max.) */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerNote?: string;

  /** 🍽️ Jour du programme de repas confirmé (rempli par le backend, ne pas envoyer depuis l'application) */
  @IsOptional()
  @IsUUID()
  mealPlanDayId?: string;
}
