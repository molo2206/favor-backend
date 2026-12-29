/** 🛒 Réquisitions des clients : un client demande des produits qui ne sont pas (forcément) dans le catalogue */

export enum RequisitionStatus {
  NEW = 'NEW', // nouvelle demande
  IN_PROGRESS = 'IN_PROGRESS', // prise en charge, recherche en cours
  OFFER_SENT = 'OFFER_SENT', // au moins une offre envoyée au client
  ACCEPTED = 'ACCEPTED', // le client a accepté une offre : le commercial crée la commande
  ORDERED = 'ORDERED', // 🛒 commande créée : Help la traite (paiement, livraison)
  PAID = 'PAID', // (ancien) payée dans la réquisition
  DELIVERED = 'DELIVERED', // livrée au client
  NOT_FOUND = 'NOT_FOUND', // produits introuvables : demande clôturée
  CANCELLED = 'CANCELLED', // annulée (client ou back-office)
}

/** D'où vient la demande */
export enum RequisitionChannel {
  APP = 'APP', // le client dans l'application
  BACK_OFFICE = 'BACK_OFFICE', // saisie par un agent
  WHATSAPP = 'WHATSAPP', // reçue par WhatsApp, saisie par un agent
  PHONE = 'PHONE', // reçue par téléphone, saisie par un agent
}

export enum RequisitionItemStatus {
  PENDING = 'PENDING', // à chercher
  FOUND = 'FOUND',
  NOT_FOUND = 'NOT_FOUND',
}

export enum RequisitionOfferStatus {
  PROPOSED = 'PROPOSED',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED', // refusée par le client (ou une autre offre a été acceptée)
  WITHDRAWN = 'WITHDRAWN', // retirée par le back-office
}

export enum RequisitionPaymentMethod {
  FPAY = 'FPAY',
  MOBILE_MONEY = 'MOBILE_MONEY',
  MANUAL = 'MANUAL', // enregistré par le back-office (espèces, virement…)
}

export enum RequisitionPaymentStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
}

/** Mode d'un paiement manuel */
export enum RequisitionManualMethod {
  CASH = 'CASH',
  BANK_TRANSFER = 'BANK_TRANSFER',
  MOBILE_MONEY = 'MOBILE_MONEY',
  OTHER = 'OTHER',
}

/** Une demande se modifie (client) tant qu'elle n'a pas d'offre acceptée */
export const REQ_EDITABLE = [RequisitionStatus.NEW, RequisitionStatus.IN_PROGRESS, RequisitionStatus.OFFER_SENT];
/** Statuts « ouverts » (ni payée, ni close) */
export const REQ_OPEN = [RequisitionStatus.NEW, RequisitionStatus.IN_PROGRESS, RequisitionStatus.OFFER_SENT, RequisitionStatus.ACCEPTED];

/** Ressource de permission : la même que la gestion des commandes */
export const REQUISITIONS_RESOURCE = 'ORDERS';

