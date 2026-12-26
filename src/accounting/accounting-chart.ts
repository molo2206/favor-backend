import { AccAccountType, AccJournalType } from './accounting.enums';

/**
 * 📒 Plan comptable SYSCOHADA révisé (comptes utiles à l'activité).
 * Les sous-comptes (caisse par branche, TVA par pays, opérateur Mobile Money, tiers…)
 * sont créés automatiquement quand ils sont nécessaires.
 * Les comptes marqués « T » exigent un tiers sur la ligne.
 * ⚠️ Indicatif : à valider par l'expert-comptable (modifiable par Help).
 */
export const SYSCOHADA_CHART: Array<[string, string, ('T' | '')?]> = [
  // CLASSE 1 — Capitaux
  ['10', 'Capital'],
  ['101', 'Capital social'],
  ['104', "Compte de l'exploitant"],
  ['106', 'Réserves'],
  ['11', 'Réserves'],
  ['12', 'Report à nouveau'],
  ['121', 'Report à nouveau créditeur'],
  ['129', 'Report à nouveau débiteur'],
  ['13', "Résultat net de l'exercice"],
  ['131', 'Résultat net : bénéfice'],
  ['139', 'Résultat net : perte'],
  ['14', "Subventions d'investissement"],
  ['16', 'Emprunts et dettes assimilées'],
  ['162', 'Emprunts et dettes auprès des établissements de crédit'],
  ['166', 'Intérêts courus'],
  ['17', 'Dettes de location-acquisition'],
  ['18', 'Dettes liées à des participations'],
  ['19', 'Provisions pour risques et charges'],
  // CLASSE 2 — Immobilisations
  ['21', 'Immobilisations incorporelles'],
  ['213', 'Logiciels et sites internet'],
  ['215', 'Fonds commercial'],
  ['22', 'Terrains'],
  ['23', 'Bâtiments, installations techniques et agencements'],
  ['231', 'Bâtiments industriels, commerciaux et administratifs'],
  ['234', 'Aménagements, agencements et installations'],
  ['24', 'Matériel, mobilier et actifs biologiques'],
  ['241', 'Matériel et outillage industriel et commercial'],
  ['244', 'Matériel et mobilier de bureau'],
  ['2441', 'Matériel de bureau'],
  ['2442', 'Matériel informatique'],
  ['2444', 'Mobilier de bureau'],
  ['245', 'Matériel de transport'],
  ['2451', 'Véhicules de tourisme'],
  ['2452', 'Véhicules utilitaires et motos'],
  ['27', 'Autres immobilisations financières'],
  ['275', 'Dépôts et cautionnements versés'],
  ['28', 'Amortissements'],
  ['2813', 'Amortissements des logiciels et sites internet'],
  ['283', 'Amortissements des bâtiments et agencements'],
  ['2841', 'Amortissements du matériel et outillage'],
  ['2844', 'Amortissements du matériel et mobilier de bureau'],
  ['2845', 'Amortissements du matériel de transport'],
  // CLASSE 3 — Stocks
  ['31', 'Marchandises'],
  ['32', 'Matières premières et fournitures liées'],
  ['33', 'Autres approvisionnements'],
  // CLASSE 4 — Tiers
  ['40', 'Fournisseurs et comptes rattachés'],
  ['401', 'Fournisseurs, dettes en compte', 'T'],
  ['408', 'Fournisseurs, factures non parvenues', 'T'],
  ['409', 'Fournisseurs débiteurs (avances versées)', 'T'],
  ['41', 'Clients et comptes rattachés'],
  ['411', 'Clients', 'T'],
  ['418', 'Clients, produits à recevoir', 'T'],
  ['419', 'Clients créditeurs (avances reçues)', 'T'],
  ['42', 'Personnel'],
  ['421', 'Personnel, avances et acomptes', 'T'],
  ['422', 'Personnel, rémunérations dues', 'T'],
  ['43', 'Organismes sociaux'],
  ['431', 'Sécurité sociale'],
  ['44', 'État et collectivités publiques'],
  ['441', 'État, impôt sur les bénéfices'],
  ['443', 'État, TVA facturée'],
  ['4431', 'TVA facturée sur ventes et services'],
  ['444', 'État, TVA due ou crédit de TVA'],
  ['4441', 'État, TVA due'],
  ['4449', 'État, crédit de TVA à reporter'],
  ['445', 'État, TVA récupérable'],
  ['4452', 'TVA récupérable sur achats'],
  ['4451', 'TVA récupérable sur immobilisations'],
  ['447', 'État, impôts retenus à la source'],
  ['46', 'Associés et groupe'],
  ['461', 'Associés, opérations sur le capital', 'T'],
  ['462', 'Associés, comptes courants', 'T'],
  ['467', 'Débiteurs et créditeurs divers'],
  ['4671', 'Chauffeurs, sommes dues', 'T'],
  ['4672', 'Entreprises partenaires et vendeurs, sommes dues', 'T'],
  ['4678', 'Autres débiteurs et créditeurs divers', 'T'],
  ['47', 'Débiteurs et créditeurs divers'],
  ['471', 'Comptes d\'attente'],
  ['476', 'Charges constatées d\'avance'],
  ['477', 'Produits constatés d\'avance'],
  ['48', 'Créances et dettes hors activités ordinaires'],
  ['481', "Fournisseurs d'investissements", 'T'],
  ['485', "Créances sur cessions d'immobilisations", 'T'],
  ['49', 'Dépréciations des comptes de tiers'],
  ['491', 'Dépréciations des comptes clients'],
  // CLASSE 5 — Trésorerie
  ['52', 'Banques'],
  ['521', 'Banques locales'],
  ['5211', 'Comptes bancaires'],
  ['5216', 'Mobile Money'],
  ['5217', 'Portefeuille FPay'],
  ['57', 'Caisse'],
  ['571', 'Caisses des branches'],
  ['58', 'Régies d\'avances et virements internes'],
  ['585', 'Virements de fonds'],
  // CLASSE 6 — Charges
  ['60', 'Achats et variations de stocks'],
  ['601', 'Achats de marchandises'],
  ['604', 'Achats stockés de matières et fournitures'],
  ['605', 'Autres achats'],
  ['6051', 'Fournitures non stockables, eau'],
  ['6052', 'Fournitures non stockables, électricité'],
  ['6053', 'Carburants et lubrifiants'],
  ['6054', "Fournitures d'entretien et petit équipement"],
  ['6055', 'Fournitures de bureau'],
  ['61', 'Transports'],
  ['612', 'Transports sur ventes'],
  ['614', 'Transports du personnel'],
  ['618', 'Autres frais de transport'],
  ['62', 'Services extérieurs'],
  ['622', 'Locations et charges locatives'],
  ['624', 'Entretien, réparations et maintenance'],
  ['625', "Primes d'assurance"],
  ['627', 'Publicité, publications, relations publiques'],
  ['628', 'Frais de télécommunications'],
  ['63', 'Autres services extérieurs'],
  ['631', 'Frais bancaires'],
  ['6318', 'Frais Mobile Money et paiement en ligne'],
  ['632', "Rémunérations d'intermédiaires et de conseils"],
  ['633', 'Frais de formation du personnel'],
  ['634', 'Redevances pour logiciels et sites internet'],
  ['638', 'Autres charges externes'],
  ['64', 'Impôts et taxes'],
  ['641', 'Impôts et taxes directs'],
  ['646', "Droits d'enregistrement"],
  ['65', 'Autres charges'],
  ['658', 'Charges diverses'],
  ['66', 'Charges de personnel'],
  ['661', 'Rémunérations directes versées au personnel'],
  ['664', 'Charges sociales'],
  ['67', 'Frais financiers et charges assimilées'],
  ['671', 'Intérêts des emprunts'],
  ['676', 'Pertes de change'],
  ['68', 'Dotations aux amortissements'],
  ['681', "Dotations aux amortissements d'exploitation"],
  ['69', 'Dotations aux provisions et dépréciations'],
  // CLASSE 7 — Produits
  ['70', 'Ventes'],
  ['701', 'Ventes de marchandises'],
  ['706', 'Services vendus'],
  ['7061', 'Commissions sur ventes et services des partenaires'],
  ['7062', 'Publicités'],
  ['7063', 'Abonnements'],
  ['7064', 'Locations de véhicules'],
  ['7065', 'Contrôles techniques'],
  ['7068', 'Autres prestations de services'],
  ['75', 'Autres produits'],
  ['758', 'Produits divers'],
  ['77', 'Revenus financiers et produits assimilés'],
  ['771', 'Intérêts de prêts et créances'],
  ['776', 'Gains de change'],
  ['78', 'Transferts de charges'],
  ['79', 'Reprises de provisions et dépréciations'],
  // CLASSE 8 — Autres charges et produits (HAO, impôt sur le résultat)
  ['81', "Valeurs comptables des cessions d'immobilisations"],
  ['811', "Valeurs comptables des cessions d'immobilisations incorporelles"],
  ['812', "Valeurs comptables des cessions d'immobilisations corporelles"],
  ['82', "Produits des cessions d'immobilisations"],
  ['821', "Produits des cessions d'immobilisations incorporelles"],
  ['822', "Produits des cessions d'immobilisations corporelles"],
  ['83', 'Charges hors activités ordinaires'],
  ['84', 'Produits hors activités ordinaires'],
  ['89', 'Impôts sur le résultat'],
  ['891', "Impôts sur les bénéfices de l'exercice"],
];

/** Journaux livrés */
export const DEFAULT_JOURNALS: Array<[string, string, AccJournalType]> = [
  ['VT', 'Ventes et prestations', AccJournalType.SALES],
  ['AC', 'Achats', AccJournalType.PURCHASES],
  ['CA', 'Caisse', AccJournalType.CASH],
  ['BQ', 'Banque', AccJournalType.BANK],
  ['MM', 'Mobile Money', AccJournalType.MOBILE_MONEY],
  ['FP', 'FPay', AccJournalType.WALLET],
  ['OD', 'Opérations diverses', AccJournalType.MISC],
  ['AN', 'À-nouveaux', AccJournalType.OPENING],
];

/** Classe → nature */
export function accountTypeOf(number: string): AccAccountType {
  const c = Number(number[0]);
  if (c === 1) return AccAccountType.EQUITY;
  if (c === 2) return AccAccountType.FIXED_ASSET;
  if (c === 3) return AccAccountType.STOCK;
  if (c === 4) return AccAccountType.THIRD_PARTY;
  if (c === 5) return AccAccountType.TREASURY;
  if (c === 6) return AccAccountType.EXPENSE;
  if (c === 7) return AccAccountType.INCOME;
  if (c === 8) return Number(number[1] ?? 0) % 2 === 1 ? AccAccountType.EXPENSE : AccAccountType.INCOME;
  return AccAccountType.OFF_BALANCE;
}

/** Comptes de rattachement des sous-comptes automatiques */
export const AUTO_PARENTS = {
  BRANCH_CASH: '571',
  BANK: '5211',
  MOBILE_MONEY: '5216',
  FPAY: '5217',
  VAT_COLLECTED: '4431',
  VAT_DEDUCTIBLE: '4452',
  FX_LOSS: '676',
  FX_GAIN: '776',
} as const;

/** Compte collectif par défaut selon le type de tiers */
export const THIRD_PARTY_ACCOUNT: Record<string, string> = {
  CLIENT: '411',
  PARTNER: '4672',
  VENDOR: '4672',
  DRIVER: '4671',
  SUPPLIER: '401',
  INVESTOR: '462',
  EMPLOYEE: '422',
  OTHER: '4678',
};

export const THIRD_PARTY_PREFIX: Record<string, string> = {
  CLIENT: 'CLI',
  PARTNER: 'PAR',
  VENDOR: 'VEN',
  DRIVER: 'CHF',
  SUPPLIER: 'FOU',
  INVESTOR: 'INV',
  EMPLOYEE: 'PER',
  OTHER: 'DIV',
};
