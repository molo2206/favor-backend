import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AccEntryStatus, AccJournalType, AccThirdPartyType } from '../accounting.enums';
import { AccOutflowCategory, AccOutflowFunding, AccOutflowStatus, AccOutflowTreasury } from '../entities/acc-outflow.entity';

const toBool = ({ value }: any) =>
  value === true || value === 'true' || value === '1' || value === 1 ? true : value === false || value === 'false' || value === '0' || value === 0 ? false : value;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MSG = { message: 'Date au format AAAA-MM-JJ.' };
const CUR = /^[A-Za-z]{3,10}$/;

// ───────── Dossiers et pays ─────────
export class CreateLedgerDto {
  @IsNotEmpty() @IsString() @MaxLength(30) @Matches(/^[A-Za-z0-9_-]+$/, { message: 'Code : lettres, chiffres, - et _.' }) code: string;
  @IsNotEmpty() @IsString() @MaxLength(150) name: string;
  @IsOptional() @Matches(CUR, { message: 'Devise invalide (ex. USD).' }) baseCurrency?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) startDate?: string;
}

export class UpdateLedgerDto {
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  /** Modifiable tant qu'aucune écriture n'existe dans le dossier */
  @IsOptional() @Matches(CUR, { message: 'Devise invalide (ex. USD).' }) baseCurrency?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) startDate?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean;
  @IsOptional() @Transform(toBool) @IsBoolean() isDefault?: boolean;
  /** Écritures automatiques (demande startDate) */
  @IsOptional() @Transform(toBool) @IsBoolean() autoPosting?: boolean;
  /** Pays utilisé quand une opération n'en indique pas */
  @IsOptional() @IsUUID() defaultCountryId?: string;
  /** Entreprises de la plateforme (cash encaissé ailleurs = détenu par le partenaire) */
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) platformCompanyIds?: string[];
}

export class UpdateCountrySettingDto {
  /** Déplacer le pays vers un autre dossier (pays devenu société séparée) */
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @Matches(CUR, { message: 'Devise invalide (ex. CDF).' }) localCurrency?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean;
}

// ───────── Plan, journaux, tiers ─────────
export class CreateAccountDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  /** Numéro complet (ex. 6053001) ; il doit commencer par un compte existant */
  @IsNotEmpty() @Matches(/^[1-9]\d{2,19}$/, { message: 'Numéro de compte : chiffres seulement, 3 au minimum.' }) number: string;
  @IsNotEmpty() @IsString() @MaxLength(200) label: string;
  @IsOptional() @Transform(toBool) @IsBoolean() requiresThirdParty?: boolean;
}

export class UpdateAccountDto {
  @IsOptional() @IsString() @MaxLength(200) label?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() requiresThirdParty?: boolean;
  @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean;
}

export class CreateJournalDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsNotEmpty() @Matches(/^[A-Za-z0-9]{2,10}$/, { message: 'Code : 2 à 10 lettres ou chiffres.' }) code: string;
  @IsNotEmpty() @IsString() @MaxLength(100) label: string;
  @IsEnum(AccJournalType) type: AccJournalType;
}

export class UpdateJournalDto {
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean;
}

export class CreateThirdPartyDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsEnum(AccThirdPartyType) type: AccThirdPartyType;
  @IsNotEmpty() @IsString() @MaxLength(200) name: string;
  /** Compte collectif (par défaut selon le type : 411, 401, 4671, 4672, 462…) */
  @IsOptional() @Matches(/^\d{3,20}$/) accountNumber?: string;
  /** Lien vers le système : USER ou COMPANY */
  @IsOptional() @IsIn(['USER', 'COMPANY']) refType?: string;
  @IsOptional() @IsUUID() refId?: string;
  @IsOptional() @IsString() @MaxLength(50) phone?: string;
  @IsOptional() @IsString() @MaxLength(150) email?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsString() @MaxLength(60) taxNumber?: string;
}

export class UpdateThirdPartyDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(50) phone?: string;
  @IsOptional() @IsString() @MaxLength(150) email?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsString() @MaxLength(60) taxNumber?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean;
}

// ───────── TVA et taux de change ─────────
export class CreateTaxRateDto {
  @IsUUID() countryId: string;
  @IsOptional() @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'Code en majuscules (TVA…).' }) code?: string;
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @Type(() => Number) @IsNumber() @Min(0) @Max(100) rate: number;
  @Matches(DATE, DATE_MSG) validFrom: string;
  @IsOptional() @Matches(DATE, DATE_MSG) validTo?: string;
}

export class UpdateTaxRateDto {
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) validTo?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean;
}

export class CreateExchangeRateDto {
  /** 1 currency = rate × baseCurrency (ex. 1 CDF = 0.00036 USD) */
  @Matches(CUR, { message: 'Devise invalide (ex. CDF).' }) currency: string;
  @IsOptional() @Matches(CUR, { message: 'Devise invalide (ex. USD).' }) baseCurrency?: string;
  @Type(() => Number) @IsNumber() @Min(0.000000000001) rate: number;
  @IsOptional() @Matches(DATE, DATE_MSG) rateDate?: string;
}

// ───────── Exercices ─────────
export class OpenFiscalYearDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year: number;
}

// ───────── Écritures ─────────
export class EntryLineDto {
  @IsNotEmpty() @Matches(/^\d{3,20}$/, { message: 'Numéro de compte invalide.' }) accountNumber: string;
  @IsOptional() @IsUUID() thirdPartyId?: string;
  @IsOptional() @IsString() @MaxLength(255) label?: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) debit?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) credit?: number;
  @IsOptional() @Matches(CUR, { message: 'Devise invalide.' }) currency?: string;
  /** Taux appliqué (sinon taux du jour) */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.000000000001) exchangeRate?: number;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsString() @MaxLength(40) activity?: string;
}

export class CreateEntryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsNotEmpty() @IsString() @MaxLength(10) journalCode: string;
  @IsOptional() @Matches(DATE, DATE_MSG) entryDate?: string;
  @IsNotEmpty({ message: "Indiquez le libellé de l'écriture." }) @IsString() @MaxLength(255) label: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  /** true = valider tout de suite ; sinon brouillon */
  @IsOptional() @Transform(toBool) @IsBoolean() validate?: boolean;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => EntryLineDto) lines: EntryLineDto[];
}

export class UpdateEntryDto {
  @IsOptional() @IsString() @MaxLength(10) journalCode?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) entryDate?: string;
  @IsOptional() @IsString() @MaxLength(255) label?: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => EntryLineDto) lines?: EntryLineDto[];
}

export class ReverseEntryDto {
  @IsNotEmpty({ message: "Indiquez le motif de l'annulation." }) @IsString() @MaxLength(255) reason: string;
  /** Date de l'écriture d'annulation (défaut : aujourd'hui) */
  @IsOptional() @Matches(DATE, DATE_MSG) date?: string;
}

export class EntriesQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @IsString() journalCode?: string;
  @IsOptional() @IsEnum(AccEntryStatus) status?: AccEntryStatus;
  @IsOptional() @IsIn(['MANUAL', 'AUTO', 'REVERSAL', 'OPENING']) origin?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) from?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @IsString() @MaxLength(20) accountNumber?: string;
  @IsOptional() @IsUUID() thirdPartyId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

// ───────── États ─────────
export class LedgerReportQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  /** Compte ou début de compte (ex. 571 = toutes les caisses) */
  @IsOptional() @Matches(/^\d{1,20}$/) accountNumber?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) from?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @IsUUID() thirdPartyId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsString() @MaxLength(40) activity?: string;
  @IsOptional() @Matches(CUR) currency?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) limit?: number;
}

export class BalanceQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) from?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  /** Regrouper sur N chiffres (1 = classes, 2 = comptes principaux…) ; vide = comptes détaillés */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) level?: number;
  @IsOptional() @Matches(/^\d{1,20}$/) accountPrefix?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsString() @MaxLength(40) activity?: string;
  /** true = détail par devise d'origine */
  @IsOptional() @Transform(toBool) @IsBoolean() byCurrency?: boolean;
}

export class ThirdPartyBalanceQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @IsEnum(AccThirdPartyType) type?: AccThirdPartyType;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  /** true = seulement les tiers dont le solde n'est pas nul */
  @IsOptional() @Transform(toBool) @IsBoolean() nonZero?: boolean;
}

// ───────── Étape 2 : schémas d'écritures automatiques ─────────
export class UpsertPostingRuleDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsIn(['SHIPMENT_PAYMENT', 'ORDER', 'RIDE', 'TECH_CONTROL_PAYMENT', 'AD_PAYMENT', 'CLASSIFIED_PAYMENT', 'SUBSCRIPTION_PAYMENT', 'DRIVER_CASHOUT'])
  sourceType: string;
  /** Règle propre à une entreprise (sinon règle générale) */
  @IsOptional() @IsUUID() companyId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() enabled?: boolean;
  @IsOptional() @IsIn(['COMMISSION', 'FULL']) mode?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100) commissionRate?: number;
  @IsOptional() @Matches(/^7\d{1,19}$/, { message: 'Compte de produits (classe 7).' }) revenueAccount?: string;
  @IsOptional() @Matches(/^7\d{1,19}$/, { message: 'Compte de produits (classe 7).' }) feeAccount?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() vatApplicable?: boolean;
  @IsOptional() @Transform(toBool) @IsBoolean() vatIncluded?: boolean;
  @IsOptional() @IsString() @MaxLength(40) activity?: string;
}

export class SyncDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) sources?: string[];
}

// ───────── Étape 3 : immobilisations, clôture, lettrage, rapprochements ─────────
export class CreateFixedAssetDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsNotEmpty() @IsString() @MaxLength(200) label: string;
  /** Compte d'immobilisation (ex. 2452 véhicule, 2442 informatique) */
  @Matches(/^2[0-7]\d{1,18}$/, { message: "Compte d'immobilisation (classe 2)." }) accountNumber: string;
  @Matches(DATE, DATE_MSG) acquisitionDate: string;
  /** Mise en service (défaut : date d'acquisition) */
  @IsOptional() @Matches(DATE, DATE_MSG) startDate?: string;
  /** Coût dans la devise de tenue */
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) cost: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) residualValue?: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(600) durationMonths: number;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsString() @MaxLength(40) activity?: string;
  /** Passer aussi l'écriture d'acquisition : compte payé (571001, 5211…) ou 481 avec un tiers */
  @IsOptional() @Matches(/^\d{3,20}$/) paymentAccountNumber?: string;
  @IsOptional() @IsUUID() thirdPartyId?: string;
  @IsOptional() @Matches(CUR) currency?: string;
  /** Montant payé dans la devise indiquée (sinon = coût) */
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amountInCurrency?: number;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
}

export class RunDepreciationDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(12) month: number;
}

export class DisposeAssetDto {
  @Matches(DATE, DATE_MSG) date: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) saleAmount?: number;
  /** Où arrive le prix de cession (sinon 485 créance) */
  @IsOptional() @Matches(/^\d{3,20}$/) paymentAccountNumber?: string;
  @IsOptional() @IsUUID() thirdPartyId?: string;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class LetterDto {
  @IsArray() @ArrayMinSize(2) @IsUUID('all', { each: true }) lineIds: string[];
}

export class AutoLetterDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsUUID() thirdPartyId: string;
}

export class UnletterDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsNotEmpty() @Matches(/^[A-Z]{1,20}$/) code: string;
}

export class ReconcileDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @Matches(/^5\d{2,19}$/, { message: 'Compte de trésorerie (classe 5).' }) accountNumber: string;
  @Matches(DATE, DATE_MSG) statementDate: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) statementBalance: number;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) lineIds?: string[];
  @IsOptional() @IsString() @MaxLength(255) note?: string;
  /** true = clôturer (écart nul obligatoire) */
  @IsOptional() @Transform(toBool) @IsBoolean() close?: boolean;
}

// ───────── États (étapes 3 et 4) ─────────
/** 📊 Tableau de bord pro : période (défaut : mois en cours), pays, branche, devise d'origine */
export class ProDashboardQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) from?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
}

export class PeriodQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) from?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsString() @MaxLength(40) activity?: string;
  @IsOptional() @IsIn(['branch', 'country', 'city', 'activity']) dimension?: string;
  /** 💱 Montants dans cette devise d'origine (ex. CDF), sans conversion */
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
  /** 💱 true : la vue convertie + une vue par devise utilisée */
  @IsOptional() @Transform(toBool) @IsBoolean() byCurrency?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
}

// ═════════════════════ 💸 Sorties manuelles ═════════════════════
export class CreateOutflowDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  /** Date de la sortie (défaut : aujourd'hui) */
  @IsOptional() @Matches(DATE, DATE_MSG) date?: string;
  @IsEnum(AccOutflowCategory) category: AccOutflowCategory;
  /** 💰 D'où sort l'argent parmi les entrées : ORDER, SHIPMENT, RIDE, TECH_CONTROL, AD, SUBSCRIPTION */
  @IsEnum(AccOutflowFunding) fundingSource: AccOutflowFunding;
  /** Motif */
  @IsString() @IsNotEmpty() @MaxLength(255) label: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount: number;
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
  /** D'où sort l'argent : CASH (caisse de la branche), BANK, MOBILE_MONEY */
  @IsEnum(AccOutflowTreasury) treasuryType: AccOutflowTreasury;
  /** Banque ou opérateur Mobile Money (ex. EQUITY, AIRTEL) */
  @IsOptional() @IsString() @MaxLength(60) provider?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  /** Obligatoire pour un versement à un vendeur ou un paiement d'entreprise de transport */
  @IsOptional() @IsUUID() beneficiaryCompanyId?: string;
  @IsOptional() @IsUUID() beneficiaryUserId?: string;
  @IsOptional() @IsString() @MaxLength(200) beneficiaryName?: string;
}

export class UpdateOutflowDto {
  @IsOptional() @Matches(DATE, DATE_MSG) date?: string;
  @IsOptional() @IsEnum(AccOutflowCategory) category?: AccOutflowCategory;
  @IsOptional() @IsEnum(AccOutflowFunding) fundingSource?: AccOutflowFunding;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(255) label?: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount?: number;
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
  @IsOptional() @IsEnum(AccOutflowTreasury) treasuryType?: AccOutflowTreasury;
  @IsOptional() @IsString() @MaxLength(60) provider?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsUUID() beneficiaryCompanyId?: string;
  @IsOptional() @IsUUID() beneficiaryUserId?: string;
  @IsOptional() @IsString() @MaxLength(200) beneficiaryName?: string;
}

export class OutflowsQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @IsEnum(AccOutflowStatus) status?: AccOutflowStatus;
  @IsOptional() @IsEnum(AccOutflowCategory) category?: AccOutflowCategory;
  @IsOptional() @IsEnum(AccOutflowFunding) fundingSource?: AccOutflowFunding;
  @IsOptional() @IsUUID() branchId?: string;
  /** 📍 Ville (commandes : ville de livraison du client) */
  @IsOptional() @IsUUID() cityId?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) from?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

/** 💰 Reste disponible d'une entrée (pour afficher le maximum avant de saisir une sortie) */
export class OutflowAvailableQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsEnum(AccOutflowFunding) fundingSource: AccOutflowFunding;
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
}

/** 🧭 Guide de saisie d'une sortie : reste de l'entrée, solde de la caisse, montant maximum */
export class OutflowGuideQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @IsEnum(AccOutflowFunding) fundingSource?: AccOutflowFunding;
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
  @IsOptional() @IsEnum(AccOutflowTreasury) treasuryType?: AccOutflowTreasury;
  @IsOptional() @IsString() @MaxLength(60) provider?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() countryId?: string;
}

export class CancelOutflowDto {
  @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

// ───────── 🧾 Régularisation des paiements déjà faits hors système (vendeurs et partenaires) ─────────
export class SettlementCandidatesQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  /** Date limite : seules les sommes dues jusqu'à cette date (défaut : aujourd'hui) */
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsString() @MaxLength(10) currency?: string;
  /** VENDORS : vendeurs et partenaires (4672) · DRIVERS : chauffeurs (4671) · vide : les deux */
  @IsOptional() @IsIn(['VENDORS', 'DRIVERS']) kind?: 'VENDORS' | 'DRIVERS';
  /** DUE_TO : Favor lui doit (à payer) · DUE_FROM : il doit à Favor (à encaisser) · vide : les deux */
  @IsOptional() @IsIn(['DUE_TO', 'DUE_FROM']) position?: 'DUE_TO' | 'DUE_FROM';
}

export class SettlementItemDto {
  @IsUUID() thirdPartyId: string;
  @IsString() @IsNotEmpty() @MaxLength(10) currency: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount: number;
}

export class CreateSettlementsDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  /** Date limite des sommes dues que l'on régularise */
  @Matches(DATE, DATE_MSG) to: string;
  /** Date réelle du paiement (défaut : la date limite) */
  @IsOptional() @Matches(DATE, DATE_MSG) paymentDate?: string;
  /** D'où l'argent est sorti : CASH (défaut, caisse principale), BANK, MOBILE_MONEY */
  @IsOptional() @IsEnum(AccOutflowTreasury) treasuryType?: AccOutflowTreasury;
  @IsOptional() @IsString() @MaxLength(60) provider?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsString() @MaxLength(255) note?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => SettlementItemDto) items: SettlementItemDto[];
}

export class SettlementsQueryDto {
  @IsOptional() @IsUUID() ledgerId?: string;
  @IsOptional() @IsUUID() thirdPartyId?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) from?: string;
  @IsOptional() @Matches(DATE, DATE_MSG) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}
