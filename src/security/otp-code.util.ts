import { randomInt } from 'crypto';

/**
 * 🛡️ Code OTP aléatoire (générateur cryptographique).
 *  OTP_DIGITS : nombre de chiffres (6 par défaut, entre 4 et 8).
 *  Laissez 6 : un code à 4 chiffres n'a que 10 000 possibilités (deviné en quelques minutes sans limite d'essais).
 */
export function generateOtpCode(): string {
  const digits = Math.min(8, Math.max(4, Number(process.env.OTP_DIGITS) || 6));
  return String(randomInt(0, 10 ** digits)).padStart(digits, '0');
}
