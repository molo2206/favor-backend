/**
 * 🛡️ Adresses e-mail jetables (yopmail, mailinator…) : refusées pour les comptes du back-office
 *  (ADMIN, SUPER_ADMIN et tout compte rattaché à une entreprise). Incident du 28/12/2026 : compte admin
 *  pirate créé avec une adresse @yopmail.com.
 *  DISPOSABLE_EMAIL_EXTRA_DOMAINS : domaines à ajouter (séparés par des virgules).
 */
const BASE = [
  'yopmail.com', 'yopmail.fr', 'yopmail.net', 'cool.fr.nf', 'jetable.fr.nf', 'nospam.ze.tc', 'nomail.xl.cx', 'mega.zik.dj',
  'speed.1s.fr', 'courriel.fr.nf', 'moncourrier.fr.nf', 'monemail.fr.nf', 'monmail.fr.nf',
  'mailinator.com', 'mailinator.net', 'mailinator2.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org',
  'guerrillamail.biz', 'guerrillamailblock.com', 'sharklasers.com', 'grr.la', 'spam4.me', 'pokemail.net',
  '10minutemail.com', '10minutemail.net', '20minutemail.com', 'temp-mail.org', 'temp-mail.io', 'tempmail.com',
  'tempmail.net', 'tempmailo.com', 'tempail.com', 'tempr.email', 'tmpmail.org', 'tmpmail.net', 'temporary-mail.net',
  'throwawaymail.com', 'trashmail.com', 'trashmail.de', 'trashmail.net', 'mytrashmail.com', 'getnada.com', 'nada.email',
  'dispostable.com', 'maildrop.cc', 'mailnesia.com', 'mailcatch.com', 'mintemail.com', 'mohmal.com', 'emailondeck.com',
  'fakeinbox.com', 'fakemail.net', 'spamgourmet.com', 'getairmail.com', 'discard.email', 'emailfake.com', 'mail.tm',
  'mail.gw', 'inboxkitten.com', 'burnermail.io', 'moakt.com', 'tempinbox.com', 'mailpoof.com', 'linshiyouxiang.net',
  'byom.de', 'trbvm.com', 'harakirimail.com', 'mailsac.com', 'spambox.us', 'wegwerfmail.de', 'einrot.com', 'jetable.org',
  'mail-temp.com', 'mvrht.net', 'mailbox.in.ua', 'dropmail.me', '1secmail.com', '1secmail.net', '1secmail.org',
  'emltmp.com', 'tmail.ws', 'tmails.net', 'yomail.info', 'kurzepost.de', 'objectmail.com', 'proxymail.eu', 'rcpt.at',
  'trash-mail.at', 'trashmail.at', 'trashmail.me', 'wegwerfemail.de', 'zehnminutenmail.de', 'anonbox.net',
];

function domains(): Set<string> {
  const extra = String(process.env.DISPOSABLE_EMAIL_EXTRA_DOMAINS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...BASE, ...extra]);
}

export function isDisposableEmail(email?: string | null): boolean {
  const at = String(email ?? '').trim().toLowerCase().split('@');
  if (at.length !== 2 || !at[1]) return false;
  const host = at[1];
  const set = domains();
  // sous-domaines compris (x.yopmail.com)
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    if (set.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}
