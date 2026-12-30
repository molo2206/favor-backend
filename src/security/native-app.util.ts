/**
 * 📱 Applications natives qui envoient par erreur x-platform « admin » ou « group » (30/12/2026).
 *
 * L'application cliente Favor Help (Android okhttp, iPhone « favor_help/37 CFNetwork ») envoie x-platform: admin.
 * Sans correction, ses clients reçoivent la demande de 2FA du back-office, le refus des connexions Google / Apple
 * sans jeton et le refus ORIGIN_STRICT. Une requête SANS Origin, avec un User-Agent d'application native
 * (NATIVE_APP_UA_REGEX) et x-platform admin, est donc traitée comme « mobile », sauf pour les comptes ADMIN / SUPER_ADMIN.
 * L'application mobile Group (x-platform group) n'est pas convertie : elle passe par la pause de la 2FA.
 *
 * Un navigateur envoie toujours Origin et un User-Agent « Mozilla » : le back-office web n'est pas concerné.
 * Les routes du back-office et sensibles gardent la 2FA (règle par route, indépendante de x-platform).
 *
 *   NATIVE_APP_PLATFORM_FIX = on (défaut) | off
 *   NATIVE_APP_UA_REGEX     = défaut « okhttp|CFNetwork|Dalvik|Dart/|favor_help »
 */
const DEFAULT_UA = 'okhttp|CFNetwork|Dalvik|Dart/|favor_help';

export function isNativeAppRequest(req: any): boolean {
  if (String(process.env.NATIVE_APP_PLATFORM_FIX ?? 'on').trim().toLowerCase() === 'off') return false;
  const headers = req?.headers ?? {};
  if (headers.origin) return false;
  const ua = String(headers['user-agent'] ?? '');
  if (!ua || /mozilla/i.test(ua)) return false;
  let re: RegExp;
  try {
    re = new RegExp(process.env.NATIVE_APP_UA_REGEX || DEFAULT_UA, 'i');
  } catch {
    re = new RegExp(DEFAULT_UA, 'i');
  }
  return re.test(ua);
}

/**
 * x-platform convertis en « mobile » pour une application native : NATIVE_APP_PLATFORMS (défaut « admin »).
 * « group » n'en fait PAS partie : l'application mobile Group garde x-platform group (pause de la 2FA
 * ADMIN_2FA_PAUSED_PLATFORMS=group, droits d'entreprise du back-office Group).
 */
export function nativeConvertedPlatforms(): string[] {
  return String(process.env.NATIVE_APP_PLATFORMS ?? 'admin')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
}

export function nativeAppPlatform(platform: any, req: any, role?: any): string {
  const p = String(platform ?? '').trim().toLowerCase();
  if (!p || !nativeConvertedPlatforms().includes(p)) return p;
  if (!isNativeAppRequest(req)) return p;
  if (role && ['ADMIN', 'SUPER_ADMIN'].includes(String(role).toUpperCase())) return p;
  return 'mobile';
}
