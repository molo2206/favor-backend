import { BadRequestException } from '@nestjs/common';

/**
 * 🚫 Périmètre F-Pay dans Favor Help (décision du 28/12/2026)
 *  - Le paiement « avec mon compte F-Pay » (portefeuille lié) n'est gardé que pour les COMMANDES et les CHAUFFEURS.
 *  - Ailleurs (colis, publicités, annonces, réquisitions, réservations, abonnements, colis logistique) :
 *    refus avec ce message, le client paie par Mobile Money (PawaPay).
 *  - Aucun paiement Mobile Money n'est plus recopié dans F-Pay.
 */
export function fpayWalletDisabledMessage(lang: string = 'fr'): string {
  return String(lang || 'fr').startsWith('en')
    ? 'Payment with an F-Pay account is no longer available here. Please pay with Mobile Money.'
    : "Le paiement par compte F-Pay n'est plus disponible ici. Payez par Mobile Money.";
}

export function fpayWalletDisabled(lang: string = 'fr'): BadRequestException {
  return new BadRequestException(fpayWalletDisabledMessage(lang));
}
