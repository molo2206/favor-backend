/** Statut d'un abonnement d'entreprise */
export enum SubscriptionStatus {
  PENDING = 'PENDING',   // créé, paiement en attente
  TRIAL = 'TRIAL',       // essai gratuit en cours
  ACTIVE = 'ACTIVE',     // payé et en cours de validité
  PAST_DUE = 'PAST_DUE', // expiré mais dans la période de grâce (lecture seule)
  EXPIRED = 'EXPIRED',   // expiré, accès bloqué
  CANCELLED = 'CANCELLED',
}

/** Périodicité de facturation */
export enum BillingPeriod {
  MONTHLY = 'MONTHLY',
  YEARLY = 'YEARLY',
}

/** Statut d'un paiement d'abonnement (calqué sur le paiement de commande) */
export enum SubscriptionPaymentStatus {
  PENDING = 'PENDING',
  PAID = 'PAID',
  FAILED = 'FAILED',
}

/** Origine d'un module acquis par une entreprise */
export enum ModuleSource {
  PLAN = 'PLAN',         // inclus dans le plan souscrit
  ALACARTE = 'ALACARTE', // acheté à la carte
}
