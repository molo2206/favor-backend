// src/order-expedition/order-expedition.enums.ts

/** Statut d'un groupe d'expédition (un colis par ville de départ) */
export enum ExpeditionGroupStatus {
  PLANNED = 'PLANNED', // créé à la commande : choix de l'entreprise d'expédition
  COLLECTING = 'COLLECTING', // commande validée : shipment créé, réception des vendeurs
  READY = 'READY', // tous les vendeurs reçus : poids et frais à mettre, puis départ
  SHIPPED = 'SHIPPED', // le colis est parti
  CANCELLED = 'CANCELLED',
}

/** Remise de la marchandise d'un vendeur à l'entreprise d'expédition */
export enum ExpeditionHandoverMode {
  DROP_OFF = 'DROP_OFF', // le vendeur apporte à la branche de l'entreprise d'expédition
  PICKUP = 'PICKUP', // l'entreprise d'expédition ramasse chez le vendeur
}

export enum ExpeditionHandoverStatus {
  WAITING = 'WAITING',
  RECEIVED = 'RECEIVED',
}

/** Qui a choisi l'entreprise d'expédition */
export enum ExpeditionChosenBy {
  CLIENT = 'CLIENT',
  MANAGER = 'MANAGER',
}

/** Façon dont le colis du groupe a été créé */
export enum ExpeditionConversionMode {
  DIRECT = 'DIRECT', // shipment créé directement depuis le groupe (sans supply)
  SUPPLY = 'SUPPLY', // shipment + un supply par vendeur
}
