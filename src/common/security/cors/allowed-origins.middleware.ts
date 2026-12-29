import type { Request, Response, NextFunction } from 'express';

/**
 * 🛡️ Sites web autorisés à appeler l'API (CORS), gérés DANS l'application — 29/12/2026.
 *
 * Remplace le filtrage d'Apache (SetEnvIf Origin + RewriteRule [F] + en-têtes CORS) : Apache se contente de
 * transmettre. La liste se modifie dans le .env ou depuis l'administration (Paramètres système, catégorie
 * Sécurité) sans redémarrer : elle est relue à chaque requête.
 *
 *   CORS_ALLOWED_ORIGINS = adresses exactes séparées par des virgules, ex.
 *                          https://www.favorhelp.com,https://app.favor-group.com,http://localhost:3001
 *                          « *.vercel.app » autorisé : https://<n'importe quoi>.vercel.app
 *   CORS_MODE            = enforce (défaut) : un site hors liste reçoit 403 et la requête n'atteint pas l'API ;
 *                          off : tout site est accepté (les en-têtes CORS sont renvoyés à tous).
 *
 * Toujours acceptés : les requêtes SANS en-tête Origin (apps mobiles, PawaPay, F-Pay, serveurs, curl) et
 * celles venant de l'API elle-même (ex. la page d'invitation servie par le backend).
 */
const DEFAULT_ORIGINS = [
  'https://www.favorhelp.com',
  'https://favorhelp.com',
  'https://admin.favorhelp.com',
  'https://admin-test.favorhelp.com',
  'https://privacy.favorhelp.com',
  'https://app.favor-group.com',
  'https://app-test.favor-group.com',
  'https://favor-help.vercel.app',
  'https://favor-help-omega.vercel.app',
  'https://favor-admin-pi.vercel.app',
  'https://group.vercel.app',
  'https://group-xi-five.vercel.app',
  'https://test-admin-jade.vercel.app',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
  'http://localhost:5173',
  'http://localhost:8081',
  'http://localhost:19006',
];

const ALLOW_HEADERS =
  'Content-Type, Authorization, X-Requested-With, Accept, Accept-Language, lang, sid, EIO, x-platform, platform, ' +
  'x-platform-type, x-device-token, x-branch-id, x-company-id, x-lang';

function allowedList(): string[] {
  const raw = String(process.env.CORS_ALLOWED_ORIGINS ?? '').trim();
  const list = raw ? raw.split(/[,\s]+/) : DEFAULT_ORIGINS;
  return list.map((o) => o.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
}

function matches(origin: string, rule: string): boolean {
  if (rule === origin) return true;
  // « *.vercel.app » ou « https://*.vercel.app »
  const m = rule.match(/^(https?:\/\/)?\*\.(.+)$/);
  if (!m) return false;
  const scheme = m[1] ?? 'https://';
  if (!origin.startsWith(scheme)) return false;
  const host = origin.slice(scheme.length);
  return host.endsWith('.' + m[2]) && !host.slice(0, -(m[2].length + 1)).includes('/');
}

export function isOriginAllowed(origin: string, req?: Request): boolean {
  const o = origin.trim().replace(/\/+$/, '').toLowerCase();
  // L'API elle-même (page d'invitation, documentation…)
  const host = String(req?.headers['x-forwarded-host'] ?? req?.headers.host ?? '').split(',')[0].trim().toLowerCase();
  if (host && (o === `https://${host}` || o === `http://${host}`)) return true;
  return allowedList().some((rule) => matches(o, rule));
}

export function allowedOriginsMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (!origin) return next(); // apps mobiles, serveurs, PawaPay, F-Pay…

    const mode = String(process.env.CORS_MODE ?? 'enforce').trim().toLowerCase();
    const ok = mode === 'off' || isOriginAllowed(String(origin), req);

    res.setHeader('Vary', 'Origin');
    if (!ok) {
      res.status(403).json({ statusCode: 403, code: 'ORIGIN_NOT_ALLOWED', message: `Site non autorisé : ${origin}` });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', String(origin));
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      const asked = req.headers['access-control-request-headers'];
      res.setHeader('Access-Control-Allow-Headers', asked ? String(asked) : ALLOW_HEADERS);
      res.setHeader('Access-Control-Max-Age', '86400');
      res.status(204).end();
      return;
    }
    next();
  };
}
