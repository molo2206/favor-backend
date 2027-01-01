/** 📝 Nettoie une note client : espaces, caractères de contrôle, 500 caractères max. Vide → null. */
export function cleanCustomerNote(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, 500);
  return s.length ? s : null;
}
