import { UnauthorizedException } from '@nestjs/common';
import { decode, verify, JwtPayload } from 'jsonwebtoken';
import { JwksClient } from 'jwks-rsa';

/**
 * 🛡️ Vérification côté serveur des jetons Google et Apple (connexion sociale).
 *
 * Avant : le serveur faisait confiance à l'e-mail (Google) ou à l'appleUserId (Apple) envoyés par l'appareil.
 * Maintenant : l'appareil envoie le jeton signé par Google (idToken) ou Apple (identityToken) ; le serveur
 * vérifie la signature (clés publiques officielles), l'émetteur, l'audience (nos identifiants clients) et l'expiration,
 * puis utilise l'e-mail / l'identifiant CONTENUS DANS LE JETON.
 *
 * Variables :
 *   GOOGLE_CLIENT_IDS = ids clients OAuth Google acceptés (Android, iOS, Web), séparés par des virgules
 *   APPLE_CLIENT_IDS  = bundle ids / service ids Apple acceptés, séparés par des virgules
 *   SOCIAL_LOGIN_TOKEN_MODE = required (défaut) | compat
 *     compat : TRANSITION seulement, tant que les apps ne sont pas mises à jour — sans jeton, la connexion n'est
 *     acceptée que pour un simple compte client (voir users.service) ; jamais sur le back-office.
 */

const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const APPLE_ISSUER = 'https://appleid.apple.com';

const googleJwks = new JwksClient({
  jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
  cache: true,
  cacheMaxAge: 6 * 60 * 60 * 1000,
  rateLimit: true,
  jwksRequestsPerMinute: 10,
  timeout: 8000,
});
const appleJwks = new JwksClient({
  jwksUri: 'https://appleid.apple.com/auth/keys',
  cache: true,
  cacheMaxAge: 6 * 60 * 60 * 1000,
  rateLimit: true,
  jwksRequestsPerMinute: 10,
  timeout: 8000,
});

function list(name: string): string[] {
  return String(process.env[name] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function socialTokenMode(): 'required' | 'compat' {
  return String(process.env.SOCIAL_LOGIN_TOKEN_MODE ?? 'required').trim().toLowerCase() === 'compat'
    ? 'compat'
    : 'required';
}

async function verifyWith(
  client: JwksClient,
  token: string,
  issuers: string[],
  audiences: string[],
  provider: string,
): Promise<JwtPayload> {
  if (!audiences.length) {
    throw new UnauthorizedException(
      `Connexion ${provider} indisponible : identifiants clients non configurés sur le serveur.`,
    );
  }
  const header = (decode(token, { complete: true }) as any)?.header;
  if (!header?.kid || header.alg !== 'RS256') {
    throw new UnauthorizedException(`Jeton ${provider} invalide.`);
  }
  let key: string;
  try {
    key = (await client.getSigningKey(header.kid)).getPublicKey();
  } catch {
    throw new UnauthorizedException(`Jeton ${provider} invalide ou clé inconnue.`);
  }
  try {
    return verify(token, key, {
      algorithms: ['RS256'],
      issuer: issuers as [string, ...string[]],
      audience: audiences as [string, ...string[]],
      clockTolerance: 60,
    }) as JwtPayload;
  } catch {
    throw new UnauthorizedException(`Jeton ${provider} invalide ou expiré.`);
  }
}

/** Google : renvoie l'e-mail VÉRIFIÉ du jeton */
export async function verifyGoogleIdToken(idToken: string): Promise<{ email: string; sub: string; name?: string; picture?: string }> {
  const p = await verifyWith(googleJwks, idToken, GOOGLE_ISSUERS, list('GOOGLE_CLIENT_IDS'), 'Google');
  const verified = p.email_verified === true || p.email_verified === 'true';
  if (!p.email || !verified) {
    throw new UnauthorizedException("Jeton Google sans e-mail vérifié.");
  }
  return {
    email: String(p.email).trim().toLowerCase(),
    sub: String(p.sub),
    name: (p as any).name,
    picture: (p as any).picture,
  };
}

/** Apple : renvoie l'identifiant Apple (sub) et l'e-mail éventuel du jeton */
export async function verifyAppleIdentityToken(identityToken: string): Promise<{ sub: string; email?: string }> {
  const p = await verifyWith(appleJwks, identityToken, [APPLE_ISSUER], list('APPLE_CLIENT_IDS'), 'Apple');
  if (!p.sub) throw new UnauthorizedException('Jeton Apple invalide.');
  return { sub: String(p.sub), email: p.email ? String(p.email).trim().toLowerCase() : undefined };
}
