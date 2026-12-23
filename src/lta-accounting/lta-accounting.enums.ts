/** 💰 Comptabilité des LTA : énumérations */

/** Où une charge du catalogue peut s'appliquer */
export enum LtaChargeScope {
  LTA = 'LTA',
  SUB_LTA = 'SUB_LTA',
  BOTH = 'BOTH',
}

/** Répartition d'une charge appliquée entre les villes */
export enum LtaChargeAllocation {
  BY_WEIGHT = 'BY_WEIGHT', // au prorata des kg de chaque ville
  CITY = 'CITY', // sur une seule ville
}

/** Mode de transport d'un tarif ('ALL' = tous les modes) */
export const LTA_RATE_ALL_MODES = 'ALL';
