/**
 * 💱 Conversion de devises à partir de la table exchange_rates, SANS devise pivot unique.
 *
 * Chaque ligne active est une PAIRE : « 1 baseCurrency = value currency ».
 *   ex. USD → CDF = 2400   (1 USD = 2 400 CDF)
 *       CDF → XOF = 0.26   (1 CDF = 0,26 XOF)
 *       EUR → CDF = 2600   (1 EUR = 2 600 CDF)
 *
 * Pour convertir A → B, dans cet ordre :
 *   1. taux direct A → B ;
 *   2. taux inverse : ligne B → A, on prend 1 / value ;
 *   3. chemin le plus court à travers les paires enregistrées (n'importe quelle devise intermédiaire) ;
 *   4. aucun chemin → null (jamais de montant inventé).
 *
 * Compatibilité : si la colonne baseCurrency n'existe pas encore, chaque ligne est lue comme USD → currency
 * (ancien fonctionnement : value = unités pour 1 USD).
 */

export type RatePair = { base: string; quote: string; value: number };

export type RateResult = {
  rate: number; // 1 unité de `from` = rate unités de `to`
  path: string[]; // ex. ['CDF', 'USD', 'XOF']
  method: 'same' | 'direct' | 'inverse' | 'path';
};

/** Exécute une requête SQL brute (DataSource.query, EntityManager.query, Repository.query…) */
export type RawQuery = (sql: string, params?: any[]) => Promise<any[]>;

export function normCurrency(c?: string | null): string {
  return String(c ?? '').trim().toUpperCase();
}

/** Charge les paires actives (les plus récentes d'abord : en cas de doublon, la plus récente l'emporte). */
export async function loadRatePairs(query: RawQuery): Promise<RatePair[]> {
  let rows: any[] = [];
  try {
    rows = await query(
      'SELECT `baseCurrency`, `currency`, `value` FROM `exchange_rates` WHERE `deleted` = 0 AND `status` = 1 ORDER BY `updatedAt` DESC',
    );
  } catch {
    // Colonne baseCurrency pas encore créée : ancien fonctionnement (tout par rapport au USD)
    try {
      rows = await query(
        'SELECT `currency`, `value` FROM `exchange_rates` WHERE `deleted` = 0 AND `status` = 1 ORDER BY `updatedAt` DESC',
      );
    } catch {
      rows = [];
    }
  }
  const pairs: RatePair[] = [];
  for (const r of rows ?? []) {
    const base = normCurrency(r.baseCurrency) || 'USD';
    const quote = normCurrency(r.currency);
    const value = Number(r.value);
    if (!quote || base === quote || !(value > 0)) continue;
    pairs.push({ base, quote, value });
  }
  return pairs;
}

export class CurrencyGraph {
  /** Arêtes : from → (to → { rate, inverse }) ; une arête directe n'est jamais remplacée par une inverse */
  private readonly edges = new Map<string, Map<string, { rate: number; inverse: boolean }>>();
  private readonly memo = new Map<string, RateResult | null>();

  constructor(pairs: RatePair[]) {
    // 1) Taux directs (le premier rencontré = le plus récent)
    for (const p of pairs) this.addEdge(p.base, p.quote, p.value, false);
    // 2) Taux inverses, seulement là où aucun taux direct n'existe
    for (const p of pairs) this.addEdge(p.quote, p.base, 1 / p.value, true);
  }

  private addEdge(from: string, to: string, rate: number, inverse: boolean) {
    if (!(rate > 0) || !Number.isFinite(rate)) return;
    let m = this.edges.get(from);
    if (!m) {
      m = new Map();
      this.edges.set(from, m);
    }
    if (!m.has(to)) m.set(to, { rate, inverse });
  }

  /** Devises connues (présentes dans au moins une paire active) */
  currencies(): string[] {
    const set = new Set<string>(this.edges.keys());
    for (const m of this.edges.values()) for (const k of m.keys()) set.add(k);
    return [...set].sort();
  }

  has(currency: string): boolean {
    return this.edges.has(normCurrency(currency));
  }

  /** Taux de `from` vers `to` (1 from = rate to), ou null si aucun chemin */
  rate(from: string, to: string): RateResult | null {
    const f = normCurrency(from);
    const t = normCurrency(to);
    if (!f || !t) return null;
    if (f === t) return { rate: 1, path: [f], method: 'same' };

    const key = `${f}>${t}`;
    if (this.memo.has(key)) return this.memo.get(key)!;

    // Recherche en largeur : chemin le plus court (le direct passe avant l'inverse sur une même étape)
    const prev = new Map<string, string>();
    const visited = new Set<string>([f]);
    const queue: string[] = [f];
    let found = false;
    while (queue.length && !found) {
      const cur = queue.shift()!;
      const out = this.edges.get(cur);
      if (!out) continue;
      for (const next of out.keys()) {
        if (visited.has(next)) continue;
        visited.add(next);
        prev.set(next, cur);
        if (next === t) {
          found = true;
          break;
        }
        queue.push(next);
      }
    }

    let result: RateResult | null = null;
    if (found) {
      const path: string[] = [t];
      while (path[0] !== f) path.unshift(prev.get(path[0])!);
      let rate = 1;
      let inverse = false;
      for (let i = 0; i < path.length - 1; i++) {
        const e = this.edges.get(path[i])!.get(path[i + 1])!;
        rate *= e.rate;
        inverse = e.inverse;
      }
      const method: RateResult['method'] = path.length > 2 ? 'path' : inverse ? 'inverse' : 'direct';
      result = { rate, path, method };
    }
    this.memo.set(key, result);
    return result;
  }

  /** Convertit un montant (arrondi à 2 décimales), ou null si aucun chemin */
  convert(amount: number | null | undefined, from: string, to: string): number | null {
    if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return null;
    const r = this.rate(from, to);
    if (!r) return null;
    return Math.round(Number(amount) * r.rate * 100) / 100;
  }

  /** Équivalent de l'ancien « value » : unités de `currency` pour 1 USD (null si inconnu) */
  perUsd(currency: string): number | null {
    const cur = normCurrency(currency);
    if (cur === 'USD') return 1;
    const r = this.rate('USD', cur);
    return r ? r.rate : null;
  }
}
