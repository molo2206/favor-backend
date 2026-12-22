/** Statut d'un objectif de contact du service client */
export enum ObjectiveStatus {
  IN_PROGRESS = 'IN_PROGRESS', // en cours
  COMPLETED = 'COMPLETED', // conclu par son responsable (ou un SUPER_ADMIN) : lecture seule
  CANCELLED = 'CANCELLED', // abandonné : lecture seule
}
