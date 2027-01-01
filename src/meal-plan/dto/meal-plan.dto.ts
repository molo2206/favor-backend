import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { OrderItemAttributeInputDto } from 'src/order-item/dto/create-order-item.dto';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export class MealPlanItemDto {
  @IsUUID()
  productId: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  quantity: number;

  @IsOptional()
  @IsUUID()
  variationId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemAttributeInputDto)
  attributes?: OrderItemAttributeInputDto[];

  /** 📝 ex. « sans piment » */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerNote?: string;
}

export class MealPlanDayDto {
  /** Date du repas AAAA-MM-JJ (heure de Goma / Kinshasa) */
  @Matches(DATE_RE, { message: 'date au format AAAA-MM-JJ' })
  date: string;

  /** Heure du repas HH:mm, ex. 12:30 */
  @Matches(TIME_RE, { message: 'mealTime au format HH:mm' })
  mealTime: string;

  @IsUUID()
  companyId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => MealPlanItemDto)
  items: MealPlanItemDto[];

  /** 📝 Note pour le restaurant : « sans oignon », « allergie », « couverts »… */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerNote?: string;

  /** Autre adresse pour ce repas (sinon celle du programme) */
  @IsOptional()
  @IsString()
  addressUserId?: string;
}

export class CreateMealPlanDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsBoolean()
  repeatWeekly?: boolean;

  @IsString()
  @IsNotEmpty()
  addressUserId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(21)
  @ValidateNested({ each: true })
  @Type(() => MealPlanDayDto)
  days: MealPlanDayDto[];
}

export class UpdateMealPlanDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsBoolean()
  repeatWeekly?: boolean;

  @IsOptional()
  @IsString()
  addressUserId?: string;
}

export class UpdateMealPlanDayDto {
  @IsOptional()
  @Matches(TIME_RE, { message: 'mealTime au format HH:mm' })
  mealTime?: string;

  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => MealPlanItemDto)
  items?: MealPlanItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerNote?: string;

  @IsOptional()
  @IsString()
  addressUserId?: string;

  /** true : le changement vaut aussi pour les semaines suivantes (programme répété) */
  @IsOptional()
  @IsBoolean()
  applyToFollowingWeeks?: boolean;
}

/** Confirmation d'un jour : même paiement qu'une commande Restaurant normale */
export class ConfirmMealPlanDayDto {
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @IsUUID()
  paymentMethodId?: string;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  whatsapp_number?: string;

  @IsOptional()
  @IsString()
  @Length(4, 4)
  @Matches(/^\d+$/)
  pin?: string;

  @IsOptional()
  @IsString()
  access_token?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  shippingCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  transactionFee?: number;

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
}
