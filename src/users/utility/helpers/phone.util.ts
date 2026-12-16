// src/users/utility/helpers/phone.util.ts
//
// ✅ Normalisation des numéros de téléphone, avec prise en charge du nouveau plan
//    de numérotation du BÉNIN (indicatif 229) : depuis la réforme, tous les numéros
//    reçoivent le préfixe « 01 ». Un ancien numéro « 229XXXXXXXX » (8 chiffres après
//    l'indicatif) correspond donc exactement au nouveau « 22901XXXXXXXX ».
//
//    But : à l'inscription, un numéro saisi avec « 01 » doit être reconnu comme un
//    doublon s'il existe déjà sans « 01 » en base (et inversement) ; au login, on doit
//    retrouver le compte quel que soit le format saisi.

/** Ne garde que les chiffres (retire +, espaces, tirets, parenthèses, 00 inclus tel quel). */
export function phoneDigits(phone?: string | null): string {
  return String(phone ?? '').replace(/\D/g, '');
}

/**
 * Formes équivalentes « béninoises » d'une suite de chiffres (indicatif compris).
 *  - 229 + 8 chiffres (ancien)      → ajoute 229 + 01 + 8 chiffres (nouveau)
 *  - 229 + 01 + 8 chiffres (nouveau) → ajoute 229 + 8 chiffres (ancien)
 * Renvoie les alternatives (sans l'entrée d'origine).
 */
function beninAlternates(digits: string): string[] {
  const out = new Set<string>();
  if (digits.startsWith('229')) {
    const rest = digits.slice(3); // partie nationale
    if (rest.startsWith('01') && rest.length === 10) {
      out.add('229' + rest.slice(2)); // sans le 01
    } else if (rest.length === 8) {
      out.add('22901' + rest); // avec le 01
    }
  }
  return [...out];
}

/**
 * Liste des représentations à comparer en base pour un même abonné.
 * Couvre : chiffres seuls, préfixe « + », préfixe « 00 », les variantes Bénin 01/sans 01,
 * et la valeur brute telle que saisie (au cas où elle contienne un formatage particulier).
 */
export function phoneMatchVariants(phone?: string | null): string[] {
  const d = phoneDigits(phone);
  if (!d) return [];
  const bases = new Set<string>([d, ...beninAlternates(d)]);
  const variants = new Set<string>();
  for (const b of bases) {
    variants.add(b);
    variants.add('+' + b);
    variants.add('00' + b);
  }
  const raw = String(phone ?? '').trim();
  if (raw) variants.add(raw);
  return [...variants];
}

/**
 * Vrai si deux numéros désignent le même abonné (en tenant compte du 01 béninois).
 */
export function samePhone(a?: string | null, b?: string | null): boolean {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;
  return beninAlternates(da).includes(db) || beninAlternates(db).includes(da);
}

/**
 * Vrai si les deux numéros sont le MÊME abonné béninois mais écrits dans des formats
 * différents (l'un avec « 01 », l'autre sans) — pour afficher un message clair.
 */
export function isBeninOtherFormat(a?: string | null, b?: string | null): boolean {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (!da || !db || da === db) return false;
  return beninAlternates(da).includes(db);
}
