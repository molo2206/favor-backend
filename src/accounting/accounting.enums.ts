/** 📒 Comptabilité (SYSCOHADA révisé) — énumérations */

export enum AccAccountType {
  EQUITY = 'EQUITY', // classe 1
  FIXED_ASSET = 'FIXED_ASSET', // classe 2
  STOCK = 'STOCK', // classe 3
  THIRD_PARTY = 'THIRD_PARTY', // classe 4
  TREASURY = 'TREASURY', // classe 5
  EXPENSE = 'EXPENSE', // classe 6 (et 81, 83, 85, 87, 89)
  INCOME = 'INCOME', // classe 7 (et 82, 84, 86, 88)
  OFF_BALANCE = 'OFF_BALANCE', // classe 9
}

/** Sous-comptes créés automatiquement : à quoi ils sont rattachés */
export enum AccAccountRefType {
  BRANCH = 'BRANCH', // caisse d'une branche (571xxx)
  COUNTRY = 'COUNTRY', // TVA d'un pays (4431xxx, 4452xxx…)
  PROVIDER = 'PROVIDER', // opérateur Mobile Money / banque (5216xxx, 5211xxx)
  THIRD_PARTY = 'THIRD_PARTY', // compte individuel d'un tiers
}

export enum AccJournalType {
  SALES = 'SALES',
  PURCHASES = 'PURCHASES',
  CASH = 'CASH',
  BANK = 'BANK',
  MOBILE_MONEY = 'MOBILE_MONEY',
  WALLET = 'WALLET',
  MISC = 'MISC',
  OPENING = 'OPENING',
}

export enum AccThirdPartyType {
  CLIENT = 'CLIENT',
  PARTNER = 'PARTNER', // entreprise partenaire
  VENDOR = 'VENDOR', // vendeur (boutique, atelier)
  DRIVER = 'DRIVER', // chauffeur
  SUPPLIER = 'SUPPLIER', // fournisseur
  INVESTOR = 'INVESTOR', // investisseur / associé
  EMPLOYEE = 'EMPLOYEE',
  OTHER = 'OTHER',
}

export enum AccPeriodStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

export enum AccEntryStatus {
  DRAFT = 'DRAFT', // brouillon : ne compte pas encore
  PENDING = 'PENDING', // automatique en attente (taux manquant…)
  VALIDATED = 'VALIDATED', // compte dans les états
  REVERSED = 'REVERSED', // annulée par une écriture inverse
}

export enum AccEntryOrigin {
  MANUAL = 'MANUAL',
  AUTO = 'AUTO',
  REVERSAL = 'REVERSAL',
  OPENING = 'OPENING',
}
