/** Format publicitaire */
export enum AdFormat {
  PRODUCT = 'PRODUCT', // produit sponsorisé (recherche, catégories)
  COMPANY = 'COMPANY', // boutique sponsorisée
  BANNER = 'BANNER', // bannière (accueil, catégories)
}

/** Emplacement */
export enum AdPlacement {
  SEARCH = 'SEARCH', // résultats de recherche
  CATEGORY = 'CATEGORY', // pages de catégorie
  HOME = 'HOME', // accueil (bannières, boutiques mises en avant)
}

export enum AdCampaignStatus {
  DRAFT = 'DRAFT', // créée, pas encore payée
  PENDING_REVIEW = 'PENDING_REVIEW', // payée, en attente de validation admin
  ACTIVE = 'ACTIVE', // diffusée
  PAUSED = 'PAUSED', // mise en pause par l'entreprise (la durée continue)
  REJECTED = 'REJECTED', // refusée par l'admin
  EXPIRED = 'EXPIRED', // durée terminée
  CANCELLED = 'CANCELLED', // annulée avant paiement
}

export enum AdBannerTarget {
  PRODUCT = 'PRODUCT',
  COMPANY = 'COMPANY',
  CATEGORY = 'CATEGORY',
  URL = 'URL',
}

export enum AdPaymentMethod {
  FPAY = 'FPAY',
  MOBILE_MONEY = 'MOBILE_MONEY',
  MANUAL = 'MANUAL', // validé par un administrateur (espèces, agence…)
}

export enum AdPaymentStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
}

/** Statuts que l'entreprise peut encore payer */
export const AD_PAYABLE_STATUSES = [AdCampaignStatus.DRAFT];
/** Statuts pendant lesquels la campagne est diffusée */
export const AD_SERVING_STATUSES = [AdCampaignStatus.ACTIVE];

/** Origine d'une campagne */
export enum AdSource {
  INTERNAL = 'INTERNAL', // entreprise de la plateforme (forfait payé en ligne, validation admin)
  EXTERNAL = 'EXTERNAL', // annonceur externe (créée par l'admin, contrat, paiements enregistrés à la main)
}

/** Mode de paiement d'un annonceur externe (enregistré par l'admin) */
export enum AdExternalPaymentMethod {
  CASH = 'CASH',
  BANK_TRANSFER = 'BANK_TRANSFER',
  MOBILE_MONEY = 'MOBILE_MONEY',
  OTHER = 'OTHER',
}
