/**
 * 🧾 Facture d'un shipment : lien public et état d'envoi au client.
 *  - Lien : SHIPMENT_TRACKING_URL (.env) + base64(id du shipment)
 *  - invoiceSendStatus : PENDING | SENT_WHATSAPP | SENT_MANUAL | NOT_SENT | FAILED
 */
export const INVOICE_SENT_STATUSES = ['SENT_WHATSAPP', 'SENT_MANUAL'];
export const INVOICE_TO_SEND_STATUSES = ['PENDING', 'NOT_SENT', 'FAILED'];

export function buildShipmentInvoiceLink(shipmentId?: string | null): string | null {
  const base = (process.env.SHIPMENT_TRACKING_URL || '').trim();
  if (!base || !shipmentId) return null;
  return base + Buffer.from(String(shipmentId), 'utf8').toString('base64');
}

/** Ajoute invoiceSent (true/false) et invoiceLink à un shipment (objet modifié et renvoyé) */
export function withInvoiceInfo<T extends Record<string, any>>(shipment: T | null | undefined): T | null | undefined {
  if (!shipment || typeof shipment !== 'object') return shipment;
  const status = String((shipment as any).invoiceSendStatus || 'PENDING').toUpperCase();
  (shipment as any).invoiceSent = INVOICE_SENT_STATUSES.includes(status);
  (shipment as any).invoiceLink = buildShipmentInvoiceLink((shipment as any).id);
  return shipment;
}

/**
 * Filtre « invoiceStatus » accepté par les listes :
 *  TO_SEND (à envoyer) | SENT (envoyée) | ou un statut exact (PENDING, NOT_SENT, FAILED, SENT_WHATSAPP, SENT_MANUAL)
 *  Retourne la liste des statuts à garder, ou null si pas de filtre.
 */
export function resolveInvoiceStatusFilter(invoiceStatus?: string | null): string[] | null {
  const v = String(invoiceStatus || '').trim().toUpperCase();
  if (!v) return null;
  if (v === 'TO_SEND') return INVOICE_TO_SEND_STATUSES;
  if (v === 'SENT') return INVOICE_SENT_STATUSES;
  const all = [...INVOICE_TO_SEND_STATUSES, ...INVOICE_SENT_STATUSES];
  return all.includes(v) ? [v] : null;
}
