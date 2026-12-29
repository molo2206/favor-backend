import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { BillingPeriod } from '../enums/subscription.enums';

// ---------- Admin : modules ----------
export class UpsertModuleDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsBoolean() isCore?: boolean;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) price?: number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** Rattacher des ressources (par leur nom ou id) à un module */
export class AttachResourcesDto {
  @IsArray() @ArrayNotEmpty() @IsString({ each: true })
  resources: string[]; // noms OU ids de ressources
}

// ---------- Admin : plans ----------
export class UpsertPlanDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  @Type(() => Number) @IsNumber() @Min(0) price: number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsEnum(BillingPeriod) billingPeriod?: BillingPeriod;
  @IsOptional() @IsInt() @Min(0) trialDays?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** Définir la liste des modules d'un plan (par code ou id) */
export class SetPlanModulesDto {
  @IsArray() @IsString({ each: true })
  modules: string[]; // codes OU ids de modules
}

// ---------- Entreprise : souscription + paiement ----------
export class SubscribeDto {
  /** Plan choisi (par code ou id) ; facultatif si achat 100 % à la carte */
  @IsOptional() @IsString() plan?: string;
  /** Modules à la carte (codes ou ids) en plus / à la place du plan */
  @IsOptional() @IsArray() @IsString({ each: true }) modules?: string[];

  // --- Paiement (même logique que la commande) ---
  @IsEnum(PaymentMethod) paymentMethod: PaymentMethod; // MOBILE_MONEY | FPAY
  @IsOptional() @IsString() provider?: string; // mobile money : ORANGE, MTN…
  @IsOptional() @IsString() phone?: string;    // mobile money
  @IsOptional() @IsString() access_token?: string; // F-Pay
  @IsOptional() @IsBoolean() autoRenew?: boolean;
}

/** Attribution d'un abonnement à une entreprise par l'admin (sans paiement) */
export class GrantSubscriptionDto {
  @IsString() companyId: string;
  /** Plan attribué (code ou id) ; facultatif si 100 % modules */
  @IsOptional() @IsString() plan?: string;
  /** Modules attribués (codes ou ids) */
  @IsOptional() @IsArray() @IsString({ each: true }) modules?: string[];
  @IsOptional() @IsEnum(BillingPeriod) billingPeriod?: BillingPeriod;
  /** Durée personnalisée en mois (sinon 1 mois / 1 an selon billingPeriod) */
  @IsOptional() @IsInt() @Min(1) months?: number;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
}
