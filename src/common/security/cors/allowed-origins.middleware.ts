import type { Request, Response, NextFunction } from 'express';
import { isNativeAppRequest } from '../../../security/native-app.util';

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
 * Toujours acceptés : les requêtes venant de l'API elle-même (ex. la page d'invitation servie par le backend).
 * La liste par défaut ne contient AUCUNE adresse localhost : en TEST, ajoutez-les dans CORS_ALLOWED_ORIGINS.
 *
 * 🛡️ Requêtes SANS en-tête Origin (29/12/2026) — ORIGIN_STRICT_MODE = off (défaut) | warn | block :
 *   - acceptées pour les applications mobiles (x-platform absent ou différent d'un site web) ;
 *   - REFUSÉES (block) quand x-platform est celui d'un site web (ORIGIN_STRICT_WEB_PLATFORMS, défaut admin,group,web) :
 *     un site web passe toujours par le navigateur, qui envoie Origin. Sans Origin = script, serveur ou front
 *     non autorisé (ex. un front lancé sur localhost:8893 qui appelle l'API depuis son serveur) ;
 *   - toujours acceptées : ORIGIN_STRICT_EXCLUDE_PATHS (retours de paiement) et ORIGIN_STRICT_ALLOW_IPS (F-Pay…).
 *   warn : rien n'est bloqué, chaque requête qui le serait est écrite dans le journal (« [ORIGIN-STRICT] »).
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


function csv(name: string, def: string): string[] {
  return String(process.env[name] ?? def)
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
}

function clientIp(req: Request): string {
  const real = String(req.headers['x-real-ip'] ?? '').trim();
  if (real) return real;
  const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  return fwd || String((req as any).ip ?? req.socket?.remoteAddress ?? '');
}

const strictLogged = new Map<string, number>();

/** Requête sans Origin : true = à refuser (mode block) */
function noOriginViolation(req: Request): boolean {
  const mode = String(process.env.ORIGIN_STRICT_MODE ?? 'off').trim().toLowerCase();
  if (mode !== 'warn' && mode !== 'block') return false;

  const raw = req.headers['x-platform'] || req.headers['platform'] || req.headers['x-platform-type'];
  const platform = String(Array.isArray(raw) ? raw[0] : raw || '').trim().toLowerCase();
  if (!platform || !csv('ORIGIN_STRICT_WEB_PLATFORMS', 'admin,group,web').includes(platform)) return false;
  // 📱 Application native (okhttp, CFNetwork…) qui annonce admin / group : ce n'est pas un site web
  if (isNativeAppRequest(req)) return false;

  const path = String(req.originalUrl || req.url || '').split('?')[0].toLowerCase();
  const excluded = csv('ORIGIN_STRICT_EXCLUDE_PATHS', '/api/v1/pawapay/callback,/api/v1/fpay/link-user');
  if (excluded.some((x) => path === x || path.startsWith(x.replace(/\/+$/, '') + '/'))) return false;

  const ip = clientIp(req);
  const ips = csv('ORIGIN_STRICT_ALLOW_IPS', '127.0.0.1,::1');
  if (ips.some((x) => ip === x || (x.endsWith('.') && ip.startsWith(x)))) return false;

  const key = `${ip}|${platform}|${path}`;
  const now = Date.now();
  if ((strictLogged.get(key) ?? 0) < now - 10 * 60000) {
    if (strictLogged.size > 5000) strictLogged.clear();
    strictLogged.set(key, now);
    console.warn(`[ORIGIN-STRICT] ${mode === 'block' ? 'REFUSÉ' : 'serait refusé'} : sans Origin, x-platform=${platform}, ip=${ip}, ${req.method} ${path}`);
  }
  return mode === 'block';
}

export function allowedOriginsMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (!origin) {
      // apps mobiles, PawaPay, F-Pay… ; refusé si c'est un « site web » sans Origin (ORIGIN_STRICT_MODE=block)
      if (noOriginViolation(req)) {
        res.status(403).json({ statusCode: 403, code: 'ORIGIN_REQUIRED', message: 'Site non autorisé.' });
        return;
      }
      return next();
    }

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
