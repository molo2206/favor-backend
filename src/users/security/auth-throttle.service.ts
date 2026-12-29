import { HttpException, HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { SecurityAlertService } from 'src/security/security-alert.service';

/**
 * 🛡️ LIMITE DE TENTATIVES — connexion, réinitialisation de mot de passe, vérification de code.
 *
 * Contre la force brute (incident du 28/12/2026 : des centaines d'essais de mots de passe et de codes OTP).
 *  • Par IP        : au plus AUTH_IP_MAX tentatives (défaut 20) par fenêtre de AUTH_WINDOW_MIN minutes (défaut 10).
 *  • Par compte    : après AUTH_ID_MAX_FAILS échecs (défaut 5), le compte visé est bloqué AUTH_LOCK_MIN minutes (défaut 15),
 *                    quelle que soit l'IP (l'attaquant ne peut pas contourner en changeant d'adresse).
 *  • Codes OTP     : après OTP_MAX_FAILS mauvais codes (défaut 5) pour un même e-mail / téléphone, les codes en cours
 *                    sont annulés (l'appelant le fait) : il faut en redemander un.
 *  • Une réussite efface les échecs du compte.
 *
 * Mémoire du processus (PM2 en mode fork, un seul processus) : remis à zéro au redémarrage.
 * AUTH_THROTTLE_ENABLED=false pour désactiver.
 */
type Bucket = { count: number; resetAt: number };

@Injectable()
export class AuthThrottleService {
  private readonly logger = new Logger('AuthThrottle');
  private readonly ip = new Map<string, Bucket>();
  private readonly fails = new Map<string, Bucket>();
  private readonly locks = new Map<string, number>();
  private lastSweep = Date.now();

  constructor(@Optional() private readonly alerts?: SecurityAlertService) {}

  private n(name: string, def: number) {
    const v = Number(process.env[name]);
    return Number.isFinite(v) && v > 0 ? v : def;
  }

  private get enabled() {
    return String(process.env.AUTH_THROTTLE_ENABLED ?? 'true').toLowerCase() !== 'false';
  }

  private key(id: string) {
    return String(id || '')
      .trim()
      .toLowerCase()
      .replace(/[\s()-]/g, '');
  }

  private sweep(now: number) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, b] of this.ip) if (b.resetAt <= now) this.ip.delete(k);
    for (const [k, b] of this.fails) if (b.resetAt <= now) this.fails.delete(k);
    for (const [k, t] of this.locks) if (t <= now) this.locks.delete(k);
  }

  private tooMany(minutes: number, lang = 'fr'): HttpException {
    const m = Math.max(1, Math.ceil(minutes));
    const msg: Record<string, string> = {
      fr: `Trop de tentatives. Réessayez dans ${m} minute(s).`,
      en: `Too many attempts. Try again in ${m} minute(s).`,
      sw: `Majaribio mengi mno. Jaribu tena baada ya dakika ${m}.`,
      es: `Demasiados intentos. Inténtelo de nuevo en ${m} minuto(s).`,
      ar: `محاولات كثيرة جداً. أعد المحاولة بعد ${m} دقيقة.`,
    };
    return new HttpException({ statusCode: 429, message: msg[lang] || msg.fr, retryAfterMinutes: m }, HttpStatus.TOO_MANY_REQUESTS);
  }

  /** À appeler AVANT de vérifier le mot de passe / le code. Lève 429 si l'IP ou le compte est bloqué. */
  assertAllowed(action: string, ip: string | null | undefined, identifier: string | null | undefined, lang = 'fr') {
    if (!this.enabled) return;
    const now = Date.now();
    this.sweep(now);
    const id = this.key(identifier || '');
    const lock = id ? this.locks.get(`${action}:${id}`) : undefined;
    if (lock && lock > now) {
      this.logger.warn(`⛔ ${action} refusé (compte bloqué) id=${id} ip=${ip}`);
      throw this.tooMany((lock - now) / 60000, lang);
    }
    if (ip) {
      const win = this.n('AUTH_WINDOW_MIN', 10) * 60000;
      const k = `${action}:${ip}`;
      const b = this.ip.get(k);
      if (!b || b.resetAt <= now) this.ip.set(k, { count: 1, resetAt: now + win });
      else if (++b.count > this.n('AUTH_IP_MAX', 20)) {
        if (b.count === this.n('AUTH_IP_MAX', 20) + 1) {
          this.logger.warn(`⛔ ${action} : trop de tentatives depuis ip=${ip}`);
          void this.alerts?.raise({
            type: 'LOGIN_BURST',
            severity: 'CRITICAL',
            title: 'Rafale de tentatives de connexion',
            message: `Plus de ${this.n('AUTH_IP_MAX', 20)} tentatives (${action}) en ${this.n('AUTH_WINDOW_MIN', 10)} minutes depuis la même adresse IP.`,
            ip: ip ?? null,
            dedupKey: `burst:${action}:${ip}`,
          });
        }
        throw this.tooMany((b.resetAt - now) / 60000, lang);
      }
    }
  }

  /** Échec (mauvais mot de passe / mauvais code). Renvoie le nombre d'échecs du compte dans la fenêtre. */
  fail(action: string, ip: string | null | undefined, identifier: string | null | undefined): number {
    if (!this.enabled) return 0;
    const id = this.key(identifier || '');
    if (!id) return 0;
    const now = Date.now();
    const lockMs = this.n('AUTH_LOCK_MIN', 15) * 60000;
    const k = `${action}:${id}`;
    const b = this.fails.get(k);
    const count = !b || b.resetAt <= now ? 1 : b.count + 1;
    this.fails.set(k, { count, resetAt: now + lockMs });
    if (count >= this.n('AUTH_ID_MAX_FAILS', 5)) {
      this.locks.set(k, now + lockMs);
      this.logger.warn(`🔒 ${action} : compte ${id} bloqué ${lockMs / 60000} min après ${count} échecs (dernière ip=${ip})`);
      void this.alerts?.raise({
        type: 'ACCOUNT_LOCKED',
        severity: 'WARNING',
        title: 'Compte bloqué après des échecs répétés',
        message: `${action} : le compte ${id} est bloqué ${lockMs / 60000} minutes après ${count} échecs.`,
        ip: ip ?? null,
        dedupKey: `locked:${action}:${id}`,
      });
    }
    return count;
  }

  /** Réussite : efface les échecs et le blocage du compte */
  success(action: string, identifier: string | null | undefined) {
    const id = this.key(identifier || '');
    if (!id) return;
    this.fails.delete(`${action}:${id}`);
    this.locks.delete(`${action}:${id}`);
  }

  get otpMaxFails() {
    return this.n('OTP_MAX_FAILS', 5);
  }
}
