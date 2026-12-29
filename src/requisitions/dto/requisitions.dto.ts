import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsNumber, IsOptional,
  IsString, IsUrl, IsUUID, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { RequisitionChannel, RequisitionItemStatus, RequisitionManualMethod, RequisitionPaymentMethod, RequisitionStatus } from '../requisitions.enums';

const cleanPhone = ({ value }: { value: any }) => (typeof value === 'string' ? value.replace(/[\s\-().]/g, '') : value);
const PHONE = /^\+?[0-9]{8,15}$/;
const toBool = ({ value }: { value: any }) => (value === undefined || value === null || value === '' ? undefined : ['true', '1', 'yes', true, 1].includes(value));

// ============================================================
// PRODUITS DEMANDÉS
// ============================================================
export class RequisitionItemDto {
  @IsString() @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) quantity?: number;
  /** Où chercher ce produit (ville, pays, marché, boutique… ; texte libre / Google Maps) */
  @IsOptional() @IsString() @MaxLength(200) searchLocation?: string;
  @IsOptional() @IsString() @MaxLength(500) searchNote?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(500) exampleUrl?: string;
}

// ============================================================
// CLIENT (application)
// ============================================================
export class CreateRequisitionDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RequisitionItemDto)
  items: RequisitionItemDto[];
  @IsOptional() @IsString() @MaxLength(150) deliveryCity?: string;
  @IsOptional() @IsString() @MaxLength(300) deliveryAddress?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) budgetMax?: number;
  @IsOptional() @IsDateString() neededBy?: string;
  @IsOptional() @IsString() @MaxLength(5000) note?: string;
  /** Téléphone de contact (sinon celui du compte) */
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE) clientPhone?: string;
}

/** 🎤 Réquisition par audio (multipart/form-data, champ « audios ») : aucun article à écrire */
export class CreateAudioRequisitionDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(150) deliveryCity?: string;
  @IsOptional() @IsString() @MaxLength(300) deliveryAddress?: string;
  @IsOptional() @IsString() @MaxLength(5000) note?: string;
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE) clientPhone?: string;
  /** Durées en secondes, dans l'ordre des fichiers (ex. « 45,120 ») : utilisées si le serveur ne peut pas les lire */
  @IsOptional() @IsString() @MaxLength(200) durations?: string;
}

/** 🎤 Ajouter un audio à une réquisition (corriger ou compléter) */
export class AddRequisitionAudioDto {
  @IsOptional() @IsString() @MaxLength(200) durations?: string;
}

/** 🚫 Retirer un audio contraire à notre éthique : motif obligatoire */
export class RemoveRequisitionAudioDto {
  @IsString() @MaxLength(500) reason: string;
}

/** ✍️ Le commercial complète une réquisition reçue en audio (après avoir vu le client sur WhatsApp) */
export class CompleteRequisitionDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  /** Articles ajoutés */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RequisitionItemDto)
  items?: RequisitionItemDto[];
  /** Articles retirés (seulement ceux qui ne sont dans aucune offre en cours) */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true })
  removeItemIds?: string[];
  @IsOptional() @IsString() @MaxLength(150) deliveryCity?: string;
  @IsOptional() @IsString() @MaxLength(300) deliveryAddress?: string;
}

export class UpdateRequisitionDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  /** Remplace la liste des produits (uniquement tant qu'aucune offre n'est acceptée) */
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RequisitionItemDto)
  items?: RequisitionItemDto[];
  @IsOptional() @IsString() @MaxLength(150) deliveryCity?: string;
  @IsOptional() @IsString() @MaxLength(300) deliveryAddress?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) budgetMax?: number;
  @IsOptional() @IsDateString() neededBy?: string;
  @IsOptional() @IsString() @MaxLength(5000) note?: string;
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE) clientPhone?: string;
}

export class RequisitionReasonDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class MyRequisitionsQueryDto {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

/** Paiement EN ENTIER de l'offre acceptée */
export class PayRequisitionDto {
  @IsEnum(RequisitionPaymentMethod) @IsIn([RequisitionPaymentMethod.FPAY, RequisitionPaymentMethod.MOBILE_MONEY])
  paymentMethod: RequisitionPaymentMethod;
  /** FPAY : jeton FPay */
  @IsOptional() @IsString() access_token?: string;
  /** MOBILE_MONEY : opérateur Pawapay (ex. VODACOM_MPESA_COD) et numéro qui paie */
  @IsOptional() @IsString() @MaxLength(60) provider?: string;
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE) phone?: string;
  /** Frais de transaction calculés par le front (ajoutés au montant) */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) transactionFee?: number;
  /** Moyen de paiement enregistré de l'utilisateur */
  @IsOptional() @IsUUID() paymentMethodId?: string;
  @IsOptional() @IsString() currency?: string;
}

// ============================================================
// BACK-OFFICE
// ============================================================
export class AdminCreateRequisitionDto extends CreateRequisitionDto {
  /** Client qui a un compte (sinon nom + téléphone) */
  @IsOptional() @IsUUID() clientUserId?: string;
  @IsOptional() @IsString() @MaxLength(150) clientName?: string;
  @IsOptional() @IsEmail() @MaxLength(150) clientEmail?: string;
  /** Canal : BACK_OFFICE (défaut), WHATSAPP ou PHONE */
  @IsOptional() @IsIn([RequisitionChannel.BACK_OFFICE, RequisitionChannel.WHATSAPP, RequisitionChannel.PHONE]) channel?: RequisitionChannel;
  /** Agent qui suit la demande (défaut : la personne qui l'enregistre) */
  @IsOptional() @IsUUID() assignedToId?: string;
}

export class AdminUpdateRequisitionDto extends UpdateRequisitionDto {
  @IsOptional() @IsString() @MaxLength(150) clientName?: string;
  @IsOptional() @IsEmail() @MaxLength(150) clientEmail?: string;
}

export class AdminRequisitionsQueryDto {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsEnum(RequisitionChannel) channel?: RequisitionChannel;
  @IsOptional() @IsUUID() assignedToId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() mine?: boolean;
  @IsOptional() @Transform(toBool) @IsBoolean() unassigned?: boolean;
  /** Référence, client (nom, téléphone), produit demandé */
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsString() deliveryCity?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AssignRequisitionDto {
  /** null / absent : plus personne */
  @IsOptional() @IsUUID() userId?: string | null;
}

export class UpdateRequisitionItemDto {
  @IsOptional() @IsEnum(RequisitionItemStatus) status?: RequisitionItemStatus;
  @IsOptional() @IsString() @MaxLength(500) staffNote?: string;
}

export class OfferLineDto {
  /** Produit de la demande : son fournisseur retenu et le produit du catalogue donnent le nom et le PRIX (prix du catalogue) */
  @IsUUID() itemId: string;
  @Type(() => Number) @IsInt() @Min(1) quantity: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CreateOfferDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => OfferLineDto)
  lines: OfferLineDto[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class ManualRequisitionPaymentDto {
  @IsEnum(RequisitionManualMethod) method: RequisitionManualMethod;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  @IsOptional() @IsDateString() paidAt?: string;
}

export class DeliverRequisitionDto {
  @IsOptional() @IsUUID() linkedOrderId?: string;
  @IsOptional() @IsUUID() linkedShipmentId?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RequisitionCommentDto {
  @IsString() @MaxLength(1000) message: string;
  /** true : le client voit ce commentaire dans son suivi */
  @IsOptional() @Transform(toBool) @IsBoolean() visibleToClient?: boolean;
}

export class RequisitionStatsQueryDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export const REQUISITION_STATUSES = Object.values(RequisitionStatus) as string[];

/** 📤 Disponibiliser une réquisition au service commercial d'UNE entreprise */
export class ReleaseRequisitionDto {
  @IsUUID() companyId: string;
}

export class AvailableRequisitionsQueryDto {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() deliveryCity?: string;
  /** true : clôturées ; false : en cours ; absent : toutes */
  @IsOptional() @Transform(({ value }) => (value === undefined || value === '' ? undefined : value === true || value === 'true' || value === '1')) @IsBoolean() closed?: boolean;
  /** Seulement celles attribuées à moi */
  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === '1') @IsBoolean() mine?: boolean;
  /** true : seulement les demandes audio à compléter */
  @IsOptional() @Transform(({ value }) => (value === undefined || value === '' ? undefined : value === true || value === 'true' || value === '1')) @IsBoolean() toComplete?: boolean;
  /** Référence, client, produit demandé */
  @IsOptional() @IsString() search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

/** 🔁 Renvoyer une ancienne réquisition : tout est repris, ces champs permettent d'ajuster */
export class ResendRequisitionDto {
  /** Ne reprendre que certains produits (défaut : tous) */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) itemIds?: string[];
  /** Nouvelles quantités : { "<itemId>": 3 } */
  @IsOptional() quantities?: Record<string, number>;
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(150) deliveryCity?: string;
  @IsOptional() @IsString() @MaxLength(300) deliveryAddress?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) budgetMax?: number;
  @IsOptional() @IsDateString() neededBy?: string;
  @IsOptional() @IsString() @MaxLength(5000) note?: string;
}

// ============================================================
// 🏭 FOURNISSEURS TROUVÉS (carnet du sourcing)
// ============================================================
export class CreateRequisitionSupplierDto {
  @IsString() @MaxLength(150) name: string;
  @IsOptional() @IsString() @MaxLength(150) contactName?: string;
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE) phone?: string;
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE) whatsapp?: string;
  @IsOptional() @IsEmail() @MaxLength(150) email?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsString() @MaxLength(150) city?: string;
  @IsOptional() @IsString() @MaxLength(100) country?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  /** Ce qu'il vend : « électronique, téléphones » */
  @IsOptional() @IsString() @MaxLength(500) categories?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365) usualDeliveryDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) terms?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
  /** Entreprise de la plateforme, si c'en est une */
  @IsOptional() @IsUUID() companyId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}

export class UpdateRequisitionSupplierDto {
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(150) contactName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() whatsapp?: string;
  @IsOptional() @IsString() @MaxLength(150) email?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsString() @MaxLength(150) city?: string;
  @IsOptional() @IsString() @MaxLength(100) country?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
  @IsOptional() @IsString() @MaxLength(500) categories?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365) usualDeliveryDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) terms?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
  @IsOptional() @IsString() companyId?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
}

export class RequisitionSuppliersQueryDto {
  /** Nom, contact, téléphone, ce qu'il vend */
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
  /** Note minimale (1 à 5) */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(5) minRating?: number;
  /** rating | name | recent | used */
  @IsOptional() @IsIn(['rating', 'name', 'recent', 'used']) sort?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

/** Suggestions pour un produit demandé : lieu de recherche + nom du produit */
export class SuggestSuppliersQueryDto {
  @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() product?: string;
  /** Ou directement un produit d'une réquisition */
  @IsOptional() @IsUUID() itemId?: string;
}

export class RateSupplierDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
  @IsOptional() @IsUUID() requisitionId?: string;
}

/** 🏭 Fournisseur d'un produit : une entreprise de la table company, et le produit de son catalogue */
export class AddItemSupplierDto {
  /** Entreprise fournisseur */
  @IsUUID() supplierCompanyId: string;
  /** Produit de son catalogue (peut être choisi plus tard) */
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsUUID() variationId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) availableQuantity?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365) deliveryDays?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Le retenir pour ce produit (les autres ne le sont plus) */
  @IsOptional() @Transform(toBool) @IsBoolean() isSelected?: boolean;
}

export class UpdateItemSupplierDto {
  /** Choisir (ou changer) le produit du catalogue de l'entreprise fournisseur */
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsUUID() variationId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) availableQuantity?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365) deliveryDays?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() isSelected?: boolean;
}

/** ✅ Valider la fin du traitement (service commercial) */
export class CloseRequisitionDto {
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

// ============================================================
// 🏢 FOURNISSEURS = ENTREPRISES · 📦 PRODUITS DU CATALOGUE · 🛒 COMMANDE
// ============================================================
export class SupplierCompaniesQueryDto {
  /** Nom ou téléphone de l'entreprise */
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class SupplierProductsQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

/** 🛒 Créer la commande à partir de l'offre acceptée */
export class CreateRequisitionOrderDto {
  /** Adresse enregistrée du client (address_user) */
  @IsUUID() addressUserId: string;
  /** Numéro WhatsApp du client (facultatif) */
  @IsOptional() @Transform(cleanPhone) @Matches(PHONE, { message: 'Numéro WhatsApp invalide' }) whatsappNumber?: string;
}
