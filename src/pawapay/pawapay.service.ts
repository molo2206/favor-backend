import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'crypto';
import { In, IsNull, LessThan, MoreThan } from 'typeorm';
import { PaymentAttemptEntity, PaymentAttemptType } from './entity/payment-attempt.entity';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { lastValueFrom } from 'rxjs';
import { v4 as uuidv4 } from 'uuid';
import { InjectRepository } from '@nestjs/typeorm';
import { CountryProvider } from './entity/country-provider.entity';
import { NetworkProvider } from './entity/network-provider.entity';
import { Repository } from 'typeorm';
import { UpdateNetworkDto } from './dto/update-network.dto';
import { CreateNetworkDto } from './dto/create-network.dto';
import { UpdateCountryDto } from './dto/update-country.dto';
import { CreateCountryDto } from './dto/create-country.dto';
import { firstValueFrom } from 'rxjs';

export type OperationType = 'DEPOSIT' | 'REFUND' | 'PAYOUT';

/** ✅ Contexte d'un paiement : relie le dépôt PawaPay à sa vraie référence et active l'anti double débit */
export type DepositContext = {
  type: PaymentAttemptType | string;
  referenceId?: string | null; // id de l'objet payé (si déjà existant)
  referenceLabel?: string | null; // n° de facture / suivi envoyé à PawaPay
  userId?: string | null;
  /** true : refuser un nouveau débit si un paiement est déjà réussi / en cours pour la même référence */
  guard?: boolean;
  /** Empreinte de la demande (création de commande : la commande n'existe pas encore) */
  fingerprint?: string | null;
  /** Demande à rejouer à la confirmation (création de commande) */
  payload?: any;
  lang?: string | null;
};

/** Traitement à exécuter quand un paiement est CONFIRMÉ (ex. créer la commande) */
export type DepositCompletionHandler = (attempt: PaymentAttemptEntity) => Promise<{ orderId?: string | null } | void>;

const PAWAPAY_FINAL = ['COMPLETED', 'FAILED', 'CANCELED', 'EXPIRED', 'REJECTED'];
/** Paiement encore « en cours » (pas de nouveau débit tant qu'il n'est pas terminé) */
const ATTEMPT_OPEN = ['INITIATED', 'ACCEPTED', 'SUBMITTED', 'PENDING', 'PROCESSING', 'WAITING', 'TIMEOUT', 'UNKNOWN', 'ENQUEUED'];
/** Fenêtre de protection contre le double débit */
const GUARD_WINDOW_MIN = 15;
/** Durée de suivi d'un paiement non confirmé */
const RECONCILE_MAX_HOURS = 24;
type BulkPayoutResult =
  | {
    payoutId: string;
    status: any;
  }
  | {
    payoutId: string;
    error: string;
  };

@Injectable()
export class PawapayService {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly logger = new Logger('PawapayService');
  private readonly completionHandlers = new Map<string, DepositCompletionHandler>();
  private reconciling = false;
  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    @InjectRepository(CountryProvider)
    private readonly countryRepo: Repository<CountryProvider>,
    @InjectRepository(NetworkProvider)
    private readonly networkRepo: Repository<NetworkProvider>,
    @InjectRepository(PaymentAttemptEntity)
    private readonly attemptRepo: Repository<PaymentAttemptEntity>,
  ) {
    this.baseUrl = this.configService.getOrThrow<string>('PAWAPAY_BASE_URL');
    this.token = this.configService.getOrThrow<string>('PAWAPAY_TOKEN');
  }

  private get headers() {
    return {
      Authorization: `Bearer ${this.token}`,
    };
  }

  private async fetchAvailability(): Promise<any[]> {
    const url = `${this.baseUrl}/v2/availability`;
    const res$ = this.httpService.get(url, { headers: this.headers });
    return lastValueFrom(res$).then((r) => r.data);
  }

  async getAvailability(
    country?: string,
    operationType?: OperationType,
  ): Promise<any[]> {
    let data = await this.fetchAvailability();

    if (country) {
      data = data.filter(
        (c) => c.country.toUpperCase() === country.toUpperCase(),
      );
    }

    if (operationType) {
      data = data.map((c) => ({
        ...c,
        providers: c.providers.filter(
          (p) => p.operationTypes?.[operationType] === 'OPERATIONAL',
        ),
      }));
    }

    data = data.filter((c) => c.providers.length > 0);

    return data;
  }

  async getActiveConf(
    country?: string,
    operationType?: 'DEPOSIT' | 'PAYOUT' | 'REFUND',
  ) {
    const url = `${this.baseUrl}/v2/active-conf`;
    const res$ = this.httpService.get(url, { headers: this.headers });
    const data = await lastValueFrom(res$).then((r) => r.data);

    const filteredCountries = data.countries
      .filter((c) => !country || c.country === country)
      .map((country) => ({
        ...country,
        providers: country.providers
          .map((provider) => ({
            ...provider,
            currencies: provider.currencies
              .map((currency) => {
                // Filtrer sur operationType uniquement si présent
                if (!operationType) return currency;

                const op = currency.operationTypes?.[operationType];
                if (!op) return null;

                return {
                  ...currency,
                  operationTypes: { [operationType]: op },
                };
              })
              .filter(Boolean),
          }))
          .filter((provider) => provider.currencies.length > 0),
      }))
      .filter((country) => country.providers.length > 0);

    return {
      companyName: data.companyName,
      signatureConfiguration: data.signatureConfiguration,
      countries: filteredCountries,
    };
  }

  async getWalletBalances(country?: string, provider?: string) {
    const url = `${this.baseUrl}/v2/wallet-balances`;
    const res$ = this.httpService.get(url, { headers: this.headers });
    const data = await lastValueFrom(res$).then((r) => r.data);

    let balances = data.balances;

    if (country) {
      balances = balances.filter((b) => b.country === country);
    }

    if (provider) {
      balances = balances.filter(
        (b) =>
          b.provider &&
          b.provider.toLowerCase().includes(provider.toLowerCase()),
      );
    }

    return { balances };
  }

  /**
   * ✅ Résout STRICTEMENT le pays (CountryProvider + opérateurs) à partir d'une IP :
   *    renvoie null pour une IP locale ou si la détection échoue (on n'impose rien dans ce cas).
   */
  private async resolveCountryProviderStrictByIp(ip?: string): Promise<CountryProvider | null> {
    if (
      !ip || ip === '127.0.0.1' || ip === '::1' || ip === 'localhost' ||
      ip.startsWith('192.168') || ip.startsWith('10.') || ip.startsWith('172.')
    ) return null;
    const iso = await this.resolveCountryIsoByIp(ip);
    if (!iso) return null;
    const code = this.mapIsoToPawapayCode(iso);
    if (!code) return null;
    return this.countryRepo.findOne({ where: { code }, relations: ['networkProviders'] });
  }

  /** ✅ Public : pays (avec ses opérateurs) détecté STRICTEMENT par IP, ou null si indéterminé. */
  async countryByIpStrict(ip?: string): Promise<CountryProvider | null> {
    return this.resolveCountryProviderStrictByIp(ip);
  }

  /**
   * ✅ RÈGLE PLATEFORME : un paiement mobile money doit utiliser un opérateur du PAYS détecté.
   *    - Pays déterminé par l'IP (prioritaire) ou, à défaut, par `countryCode` fourni.
   *    - Si le pays est inconnu (IP locale / détection impossible / code absent) → on NE bloque PAS.
   *    - Sinon, l'`provider` (et la devise) doivent appartenir à ce pays, sinon 400.
   */
  /**
   * Déduit le pays à partir du NUMÉRO mobile money (préfixe international).
   *  Le numéro mobile money est national → c'est le pays de l'utilisateur. Sert de garantie
   *  GLOBALE sur toute la plateforme, même quand l'IP n'est pas transmise à l'appel.
   */
  private async resolveCountryProviderByPhone(phone?: string): Promise<CountryProvider | null> {
    const digits = String(phone || '').replace(/[^0-9]/g, '').replace(/^00/, '');
    if (!digits) return null;
    const countries = await this.countryRepo.find({ relations: ['networkProviders'] });
    // Préfixe le plus spécifique d'abord (ex. "243" avant "24")
    const withPrefix = countries
      .filter((c) => c.prefix)
      .sort((a, b) => String(b.prefix).replace(/[^0-9]/g, '').length - String(a.prefix).replace(/[^0-9]/g, '').length);
    for (const c of withPrefix) {
      const pfx = String(c.prefix).replace(/[^0-9]/g, '');
      if (pfx && digits.startsWith(pfx)) return c;
    }
    return null;
  }

  private async assertMobileMoneyCountry(data: {
    provider: string;
    currency: string;
    phone?: string;
    ip?: string;
    countryCode?: string;
  }): Promise<void> {
    try {
      let country: CountryProvider | null = null;
      // 1) IP (prioritaire) → 2) countryCode explicite → 3) pays du NUMÉRO (garantie globale)
      if (data.ip) country = await this.resolveCountryProviderStrictByIp(data.ip);
      if (!country && data.countryCode) {
        country = await this.countryRepo.findOne({
          where: { code: String(data.countryCode).toUpperCase() },
          relations: ['networkProviders'],
        });
      }
      if (!country && data.phone) {
        country = await this.resolveCountryProviderByPhone(data.phone);
      }
      const providers = (country as any)?.networkProviders;
      if (!country || !Array.isArray(providers) || !providers.length) return; // pays inconnu → pas d'imposition

      const names = providers.map((p: any) => String(p.name).toUpperCase());
      if (!names.includes(String(data.provider).toUpperCase())) {
        throw new BadRequestException(
          `Paiement mobile money refusé : l'opérateur doit appartenir à votre pays (${(country as any).name || (country as any).code}).`,
        );
      }
      // Devise : on ACCEPTE la devise envoyée. On journalise seulement un éventuel écart
      //    (PawaPay validera lui-même la devise et renverra un échec si elle n'est pas supportée).
      //    → pas de refus bloquant côté back sur la seule devise.
      const match = providers.find((p: any) => String(p.name).toUpperCase() === String(data.provider).toUpperCase());
      const currencies: string[] = Array.isArray(match?.currency) ? match.currency.map((c: any) => String(c).toUpperCase()) : [];
      if (currencies.length && data.currency && !currencies.includes(String(data.currency).toUpperCase())) {
        console.warn(
          `[PawaPay] ⚠️ Devise ${data.currency} non listée pour ${data.provider} (${currencies.join(', ')}) — laissée à PawaPay.`,
        );
      }
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      // Toute autre erreur de résolution ne doit pas bloquer un paiement légitime
    }
  }

  async createDepositSimple(
    data: {
      amount: string;
      currency: string;
      provider: string;
      phone: string;
      /** IP du client : si fournie, le pays est déterminé par l'IP et l'opérateur DOIT en être. */
      ip?: string;
      /** À défaut d'IP : code pays (ex. COD) pour imposer l'opérateur de ce pays. */
      countryCode?: string;
    },
    signal?: AbortSignal,
    ctx?: DepositContext,
  ): Promise<any> {
    // 🌍 RÈGLE : mobile money du pays détecté (IP prioritaire, sinon countryCode). Non bloquant si pays inconnu.
    await this.assertMobileMoneyCountry(data);

    const context: DepositContext = ctx || { type: PaymentAttemptType.DIRECT, guard: false };

    // 🛡️ ANTI DOUBLE DÉBIT : un paiement déjà réussi ou encore en cours pour la même référence ?
    if (context.guard) {
      const reused = await this.guardExistingAttempt(data, context);
      if (reused) return reused;
    }

    // 1️⃣ Trace du paiement AVANT l'appel PawaPay (rien n'est perdu en cas de coupure)
    const depositId = uuidv4();
    const label = String(context.referenceLabel || context.referenceId || depositId).slice(0, 100);
    const attempt = await this.attemptRepo.save(
      this.attemptRepo.create({
        gateway: 'PAWAPAY',
        depositId,
        referenceType: String(context.type),
        referenceId: context.referenceId ?? null,
        referenceLabel: label,
        fingerprint: context.fingerprint ?? null,
        userId: context.userId ?? null,
        amount: Number(data.amount),
        currency: String(data.currency || '').toUpperCase(),
        phone: data.phone,
        provider: data.provider,
        status: 'INITIATED',
        payload: context.payload ?? null,
        lang: context.lang ?? null,
      }),
    );

    // ✅ Référence RÉELLE envoyée à PawaPay (retrouvable dans le tableau de bord)
    const clientReferenceId = `${String(context.type)}-${label}`.slice(0, 100);
    const metadata: any[] = [{ orderId: label }, { referenceType: String(context.type) }];
    if (context.userId) metadata.push({ customerId: context.userId, isPII: true });

    const body = {
      depositId,
      payer: {
        type: 'MMO',
        accountDetails: {
          phoneNumber: data.phone,
          provider: data.provider,
        },
      },
      amount: data.amount,
      currency: data.currency,
      preAuthorisationCode: '3c',
      clientReferenceId,
      customerMessage: 'Note of 4 to 22 chars',
      metadata,
    };

    // ✅ Appel direct à l'API Pawapay
    let deposit: any;
    try {
      deposit = await lastValueFrom(
        this.httpService.post(`${this.baseUrl}/v2/deposits`, body, {
          headers: this.headers,
          signal,
          timeout: 20000, // ⏱️ jamais d'attente infinie
        }),
      ).then((r) => r.data);
    } catch (err: any) {
      // Réponse claire de PawaPay (4xx) → refus définitif ; sinon (coupure, délai) → statut inconnu, revérifié ensuite
      const httpStatus = err?.response?.status;
      const definitive = !!httpStatus && httpStatus >= 400 && httpStatus < 500;
      await this.attemptRepo.update(attempt.id, {
        status: definitive ? 'REJECTED' : 'UNKNOWN',
        failureCode: err?.response?.data?.failureReason?.failureCode || err?.code || null,
        failureMessage: err?.response?.data?.failureReason?.failureMessage || err?.message || null,
      });
      throw err;
    }

    console.log('[PawaPay] Dépôt créé :', deposit?.depositId);
    const initialStatus = String(deposit?.status || 'ACCEPTED').toUpperCase();
    await this.attemptRepo.update(attempt.id, {
      status: initialStatus,
      failureCode: deposit?.failureReason?.failureCode ?? null,
      failureMessage: deposit?.failureReason?.failureMessage ?? null,
    });

    // ✅ Polling jusqu'au statut final
    let finalStatus: any;
    try {
      finalStatus = await this.pollDepositStatus(deposit?.depositId || depositId, signal);
    } catch (e) {
      // Annulation côté client : le paiement reste suivi (UNKNOWN → revérifié automatiquement)
      await this.attemptRepo.update(attempt.id, { status: 'UNKNOWN' });
      throw e;
    }

    // ✅ AFFICHER LE STATUT COMPLET
    console.log('[PawaPay] 📊 Statut final complet:', JSON.stringify(finalStatus, null, 2));

    // ✅ EXTRAIRE LE MESSAGE D'ERREUR SI PRÉSENT
    const status = finalStatus?.data?.status;
    const failureReason = finalStatus?.data?.failureReason;

    if (failureReason) {
      console.error(`[PawaPay] ❌ Échec: ${failureReason.failureCode} - ${failureReason.failureMessage}`);
    }

    await this.recordStatus(attempt.id, String(status || 'UNKNOWN').toUpperCase(), failureReason);

    return {
      deposit,
      finalStatus,
      status,
      failureReason: failureReason || null,
      message: failureReason?.failureMessage || null,
      success: status === 'COMPLETED',
      attemptId: attempt.id,
    };
  }

  // ============================================================
  // 🛡️ PAIEMENTS : TRACE, ANTI DOUBLE DÉBIT, RATTRAPAGE
  // ============================================================

  /** Empreinte stable d'une demande (création de commande avant que la commande n'existe) */
  static fingerprintOf(parts: Array<string | number | null | undefined>): string {
    return createHash('sha256').update(parts.map((p) => String(p ?? '')).join('|')).digest('hex');
  }

  /** Enregistre un traitement à exécuter quand un paiement de ce type est confirmé */
  registerCompletionHandler(type: PaymentAttemptType | string, handler: DepositCompletionHandler) {
    this.completionHandlers.set(String(type), handler);
  }

  /** Réponse au format de createDepositSimple pour un paiement déjà réussi (aucun nouveau débit) */
  private completedResult(a: PaymentAttemptEntity) {
    return {
      deposit: { depositId: a.depositId, status: 'COMPLETED' },
      finalStatus: { data: { depositId: a.depositId, status: 'COMPLETED' } },
      status: 'COMPLETED',
      failureReason: null,
      message: null,
      success: true,
      reused: true,
      attemptId: a.id,
    };
  }

  /**
   * Cherche un paiement de la même référence (ou de la même demande) :
   *  - déjà RÉUSSI et pas encore utilisé → on le réutilise (pas de second débit) ;
   *  - déjà réussi ET déjà utilisé → refus (la commande / l'objet existe déjà) ;
   *  - encore EN COURS → revérifié chez PawaPay ; toujours en cours → refus « paiement déjà en cours ».
   */
  private async guardExistingAttempt(data: { amount: string; currency: string }, ctx: DepositContext) {
    const since = new Date(Date.now() - GUARD_WINDOW_MIN * 60000);
    const where: any[] = [];
    if (ctx.referenceId) where.push({ referenceType: String(ctx.type), referenceId: ctx.referenceId, createdAt: MoreThan(since) });
    if (ctx.fingerprint) where.push({ referenceType: String(ctx.type), fingerprint: ctx.fingerprint, createdAt: MoreThan(since) });
    if (!where.length) return null;

    const list = await this.attemptRepo.find({ where, order: { createdAt: 'DESC' }, take: 10 });
    for (const a of list) {
      let st = String(a.status || '').toUpperCase();
      if (ATTEMPT_OPEN.includes(st)) st = await this.refreshAttempt(a);

      if (st === 'COMPLETED') {
        // Montant / devise différents : ce n'est pas la même demande
        if (Number(a.amount).toFixed(2) !== Number(data.amount).toFixed(2) || a.currency !== String(data.currency || '').toUpperCase()) continue;
        if (a.isDuplicate) continue;
        if (!a.orderId && !a.claimedAt) return this.completedResult(a);
        throw new BadRequestException({
          statusCode: 400,
          code: 'PAYMENT_ALREADY_COMPLETED',
          message: 'Ce paiement a déjà été effectué et traité. Vérifiez vos commandes avant de payer à nouveau.',
          depositId: a.depositId,
          orderId: a.orderId ?? null,
        });
      }
      if (ATTEMPT_OPEN.includes(st)) {
        throw new BadRequestException({
          statusCode: 400,
          code: 'PAYMENT_IN_PROGRESS',
          message: 'Un paiement est déjà en cours : validez-le sur votre téléphone. Vous ne serez pas débité deux fois.',
          depositId: a.depositId,
        });
      }
      // échec définitif : un nouvel essai est autorisé
    }
    return null;
  }

  /** Met à jour le statut d'une tentative (et marque la confirmation / les doublons) */
  private async recordStatus(attemptId: string, status: string, failureReason?: any) {
    const patch: Partial<PaymentAttemptEntity> = {
      status,
      lastCheckedAt: new Date(),
      failureCode: failureReason?.failureCode ?? null,
      failureMessage: failureReason?.failureMessage ?? null,
    };
    if (status === 'COMPLETED') patch.completedAt = new Date();
    await this.attemptRepo.update(attemptId, patch);
    if (status === 'COMPLETED') await this.flagDuplicates(attemptId);
  }

  /** Revérifie une tentative chez PawaPay ; renvoie le statut à jour */
  private async refreshAttempt(a: PaymentAttemptEntity): Promise<string> {
    try {
      const res = await this.checkDepositStatus(a.depositId);
      const top = String(res?.status || '').toUpperCase();
      const remote = String(res?.data?.status || '').toUpperCase();
      // NOT_FOUND : PawaPay n'a jamais reçu le dépôt (coupure avant l'envoi) → échoué
      const st = top === 'NOT_FOUND' ? 'FAILED' : remote || String(a.status || 'UNKNOWN').toUpperCase();
      await this.attemptRepo.increment({ id: a.id }, 'checkCount', 1);
      if (st !== a.status || PAWAPAY_FINAL.includes(st)) {
        await this.recordStatus(a.id, st, res?.data?.failureReason);
      } else {
        await this.attemptRepo.update(a.id, { lastCheckedAt: new Date() });
      }
      a.status = st;
      return st;
    } catch (e: any) {
      this.logger.warn(`Vérification du dépôt ${a.depositId} impossible : ${e?.message}`);
      return String(a.status || 'UNKNOWN').toUpperCase();
    }
  }

  /** Second paiement réussi pour une même référence → marqué « en double » et signalé à l'admin */
  private async flagDuplicates(attemptId: string) {
    const a = await this.attemptRepo.findOne({ where: { id: attemptId } });
    if (!a) return;
    const ref = a.referenceId || a.orderId;
    if (!ref) return;
    const others = await this.attemptRepo.find({
      where: [
        { referenceType: a.referenceType, referenceId: ref, status: 'COMPLETED' },
        { referenceType: a.referenceType, orderId: ref, status: 'COMPLETED' },
      ],
      order: { completedAt: 'ASC', createdAt: 'ASC' },
    });
    const unique = [...new Map(others.map((o) => [o.id, o])).values()].filter(
      (o) => Number(o.amount).toFixed(2) === Number(a.amount).toFixed(2) && o.currency === a.currency,
    );
    if (unique.length < 2) return;
    // Le premier paiement réussi est le bon ; les suivants sont des doublons
    for (const dup of unique.slice(1)) {
      if (dup.isDuplicate) continue;
      await this.attemptRepo.update(dup.id, {
        isDuplicate: true,
        needsReview: true,
        reviewReason: `Paiement en double pour ${a.referenceType} ${ref} (premier paiement : ${unique[0].depositId}) — à rembourser`,
      });
      this.logger.error(`⚠️ PAIEMENT EN DOUBLE : dépôt ${dup.depositId} (${dup.amount} ${dup.currency}) pour ${a.referenceType} ${ref}`);
    }
  }

  /**
   * Paiement confirmé → exécute le traitement de son type UNE SEULE FOIS (ex. créer la commande).
   * La réservation (claimedAt) garantit qu'un même paiement ne crée jamais deux commandes,
   * même si la confirmation arrive en même temps par la requête, le callback et la vérification automatique.
   */
  async settleCompletedAttempt(attemptId: string): Promise<void> {
    const a = await this.attemptRepo.findOne({ where: { id: attemptId } });
    if (!a || a.status !== 'COMPLETED' || a.orderId || a.isDuplicate) return;
    const handler = this.completionHandlers.get(a.referenceType);
    if (!handler || !a.payload) return; // pas de création automatique pour ce type

    if (!(await this.claimAttempt(a.id))) return; // déjà pris en charge ailleurs

    try {
      const out = await handler(a);
      if (out && out.orderId) {
        await this.attemptRepo.update(a.id, { orderId: out.orderId, referenceId: a.referenceId || out.orderId });
      }
      this.logger.log(`✅ Paiement ${a.depositId} confirmé : ${a.referenceType} créé${out && out.orderId ? ` (${out.orderId})` : ''}`);
    } catch (e: any) {
      await this.attemptRepo.update(a.id, {
        needsReview: true,
        reviewReason: `Paiement reçu mais ${a.referenceType} non créé : ${String(e?.message || e).slice(0, 200)}`,
      });
      this.logger.error(`❌ Paiement ${a.depositId} reçu mais traitement impossible : ${e?.message}`);
    }
  }

  /** Marque une tentative comme utilisée par l'objet créé (appelé par le code métier après création) */
  async markAttemptUsed(attemptId: string | null | undefined, objectId: string) {
    if (!attemptId || !objectId) return;
    await this.attemptRepo.update(attemptId, { orderId: objectId, claimedAt: new Date() });
    await this.flagDuplicates(attemptId);
  }

  /** Réserve une tentative confirmée pour une création ; false si déjà réservée ailleurs */
  async claimAttempt(attemptId: string): Promise<boolean> {
    const r = await this.attemptRepo
      .createQueryBuilder()
      .update(PaymentAttemptEntity)
      .set({ claimedAt: () => 'NOW()' })
      .where('id = :id AND claimedAt IS NULL AND orderId IS NULL', { id: attemptId })
      .execute();
    return !!r.affected;
  }

  /** Paiement reçu mais création impossible : signalé à l'admin */
  async flagAttemptForReview(attemptId: string, reason: string) {
    await this.attemptRepo.update(attemptId, {
      needsReview: true,
      reviewReason: `Paiement reçu, création échouée : ${String(reason).slice(0, 200)}`,
    });
    this.logger.error(`❌ Paiement reçu (tentative ${attemptId}) mais création échouée : ${reason}`);
  }

  async getAttempt(attemptId: string) {
    return this.attemptRepo.findOne({ where: { id: attemptId } });
  }

  /** 📥 Callback PawaPay : on ne fait pas confiance au corps reçu, on revérifie le statut chez PawaPay */
  async handleDepositCallback(body: any): Promise<{ ok: boolean }> {
    const depositId = String(body?.depositId || body?.data?.depositId || '').trim();
    if (!depositId) return { ok: false };
    const a = await this.attemptRepo.findOne({ where: { depositId } });
    if (!a) {
      this.logger.warn(`Callback PawaPay pour un dépôt inconnu : ${depositId}`);
      return { ok: true };
    }
    const st = await this.refreshAttempt(a);
    if (st === 'COMPLETED') await this.settleCompletedAttempt(a.id);
    return { ok: true };
  }

  /** 🔁 Toutes les 2 minutes : paiements non confirmés des dernières 24 h revérifiés chez PawaPay */
  @Cron('0 */2 * * * *')
  async reconcilePendingDeposits() {
    if (this.reconciling) return;
    if (String(process.env.PAWAPAY_RECONCILE_ENABLED ?? 'true').toLowerCase() === 'false') return;
    this.reconciling = true;
    try {
      const since = new Date(Date.now() - RECONCILE_MAX_HOURS * 3600000);
      const olderThan = new Date(Date.now() - 90000); // laisse la requête en cours finir son attente (60 s)
      const open = await this.attemptRepo.find({
        where: { status: In(ATTEMPT_OPEN), createdAt: MoreThan(since), updatedAt: LessThan(olderThan) },
        order: { createdAt: 'ASC' },
        take: 50,
      });
      for (const a of open) {
        const st = await this.refreshAttempt(a);
        if (st === 'COMPLETED') await this.settleCompletedAttempt(a.id);
      }

      // Paiements confirmés sans objet créé (ex. serveur coupé juste après la confirmation)
      const orphans = await this.attemptRepo.find({
        where: {
          status: 'COMPLETED',
          orderId: IsNull(),
          claimedAt: IsNull(),
          isDuplicate: false,
          createdAt: MoreThan(since),
          updatedAt: LessThan(olderThan),
        },
        take: 50,
      });
      for (const a of orphans) {
        if (this.completionHandlers.has(a.referenceType) && a.payload) {
          await this.settleCompletedAttempt(a.id);
        } else if (!a.needsReview && !['RIDE', 'CLASSIFIED', 'DIRECT'].includes(a.referenceType)) {
          // Courses et annonces ont leur propre rattrapage ; les autres : paiement reçu mais jamais utilisé
          await this.attemptRepo.update(a.id, {
            needsReview: true,
            reviewReason: `Paiement confirmé mais non utilisé (${a.referenceType} ${a.referenceId || a.referenceLabel || ''}) : valider manuellement ou rembourser`,
          });
          this.logger.error(`⚠️ Paiement ${a.depositId} confirmé mais non utilisé (${a.referenceType} ${a.referenceId || a.referenceLabel || ''})`);
        }
      }

      // Toujours non confirmés après 24 h : abandonnés
      await this.attemptRepo.update(
        { status: In(ATTEMPT_OPEN), createdAt: LessThan(since) },
        { status: 'EXPIRED', failureMessage: 'Non confirmé après 24 h' },
      );
    } catch (e: any) {
      this.logger.error(`Vérification automatique des paiements : ${e?.message}`);
    } finally {
      this.reconciling = false;
    }
  }

  /** Admin : paiements à examiner (doublons, paiements reçus sans commande…) */
  async listAttemptsToReview() {
    return this.attemptRepo.find({ where: { needsReview: true, resolvedAt: IsNull() }, order: { createdAt: 'DESC' }, take: 200 });
  }

  /** Admin : historique des paiements d'une référence */
  async listAttemptsByReference(referenceId: string) {
    return this.attemptRepo.find({
      where: [{ referenceId }, { orderId: referenceId }, { referenceLabel: referenceId }],
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  /** Admin : marque un cas comme traité (ex. remboursement effectué) */
  async resolveAttempt(attemptId: string, userId: string, note?: string) {
    const a = await this.attemptRepo.findOne({ where: { id: attemptId } });
    if (!a) throw new BadRequestException('Paiement introuvable');
    const resolvedAt = new Date();
    await this.attemptRepo.update(attemptId, { resolvedAt, resolvedBy: userId, resolutionNote: note ?? null });
    return { ...a, resolvedAt, resolvedBy: userId, resolutionNote: note ?? null };
  }

  async createPayoutSimple(
    data: {
      amount: string;
      currency: string;
      provider: string;
      phone: string;
    },
    signal?: AbortSignal,
  ): Promise<any> {
    const payoutId = uuidv4();
    const clientReferenceId = `PAYOUT-${Date.now()}`;

    const metadata = [
      { orderId: `ORD-${Date.now()}` },
      { customerId: 'customer@email.com', isPII: true },
    ];

    const body = {
      payoutId,
      recipient: {
        type: 'MMO',
        accountDetails: {
          provider: data.provider,
          phoneNumber: data.phone,
        },
      },
      amount: data.amount,
      currency: data.currency,
      customerMessage: 'Payment',
      metadata,
    };

    const payout = await lastValueFrom(
      this.httpService.post(`${this.baseUrl}/v2/payouts`, body, {
        headers: this.headers,
        signal,
      }),
    ).then((r) => r.data);

    console.log('[PawaPay] Payout créé :', payout.payoutId);

    // 2️⃣ Polling jusqu’au statut final
    const finalStatus = await this.pollPayoutStatus(payout.payoutId, signal);

    console.log('[PawaPay] Statut final payout :', finalStatus);

    return {
      payout,
      finalStatus,
    };
  }

  async checkDepositStatus(depositId: string, signal?: AbortSignal) {
    return lastValueFrom(
      this.httpService.get(`${this.baseUrl}/v2/deposits/${depositId}`, {
        headers: this.headers,
        signal, // ✔️ doit être présent
      }),
    ).then((r) => r.data);
  }

  private async pollDepositStatus(
    depositId: string,
    signal?: AbortSignal,
    maxRetries = 60, // ✅ 60 tentatives
    intervalMs = 1000, // ✅ 1 seconde
  ) {
    // ✅ Tous les statuts finaux
    const finalStatuses = [
      'COMPLETED',
      'FAILED',
      'CANCELED',
      'EXPIRED',
      'REJECTED',
    ];

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) throw new Error('AbortError');

      console.log(`[Polling] Tentative ${attempt}/${maxRetries} pour depositId: ${depositId}`);

      let statusResponse;
      try {
        statusResponse = await this.checkDepositStatus(depositId, signal);
      } catch (err: any) {
        if (err.name === 'AbortError' || signal?.aborted)
          throw new Error('AbortError');
        console.error('[Polling] ❌ Erreur check status:', err.message);
        if (attempt === maxRetries) break;
        continue;
      }

      const status = statusResponse?.data?.status;
      const failureReason = statusResponse?.data?.failureReason;

      console.log(`[Polling] Statut : ${status}`);

      if (failureReason) {
        console.log(`[Polling] 🔴 Failure: ${failureReason.failureCode} - ${failureReason.failureMessage}`);
      }

      // ✅ Si statut final, retourner immédiatement
      if (finalStatuses.includes(status)) {
        console.log(`[Polling] ✅ Statut final: ${status}`);
        return statusResponse;
      }

      // ✅ Si statut en attente
      console.log(`[Polling] ⏳ En attente: ${status}, prochaine vérification dans 1s (${attempt}/${maxRetries})`);

      if (attempt === maxRetries) {
        console.warn(`[Polling] ⚠️ Max retries atteint (${maxRetries}), dernier statut: ${status}`);
        break;
      }

      if (signal?.aborted) throw new Error('AbortError');

      // ✅ Attendre 1 seconde avant la prochaine tentative
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('AbortError'));
        const timeout = setTimeout(resolve, intervalMs);
        const abortHandler = () => {
          clearTimeout(timeout);
          reject(new Error('AbortError'));
        };
        signal?.addEventListener('abort', abortHandler, { once: true });
      });
    }

    // ✅ Timeout après 60 secondes
    console.warn(`[Polling] ⚠️ TIMEOUT pour depositId: ${depositId} après ${maxRetries} secondes`);
    return {
      data: {
        status: 'TIMEOUT',
        failureReason: {
          failureCode: 'POLLING_TIMEOUT',
          failureMessage: `Le paiement est en attente depuis 60 secondes. Veuillez vérifier le statut manuellement.`
        }
      }
    };
  }

  async checkPayoutStatus(payoutId: string, signal?: AbortSignal) {
    const url = `${this.baseUrl}/v2/payouts/${payoutId}`;
    return lastValueFrom(
      this.httpService.get(url, {
        headers: this.headers,
        signal,
      }),
    ).then((r) => r.data);
  }

  private async pollPayoutStatus(
    payoutId: string,
    signal?: AbortSignal,
    maxRetries = 40,
    intervalMs = 4000,
  ) {
    const finalStatuses = [
      'COMPLETED',
      'FAILED',
      'CANCELED',
      'EXPIRED',
      'REJECTED',
    ];

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) {
        console.warn('[PawaPay][Payout Polling] Annulé');
        throw new Error('AbortError');
      }

      console.log(
        `[PawaPay][Payout Polling] Tentative ${attempt}/${maxRetries}`,
      );

      const statusResponse = await this.checkPayoutStatus(payoutId, signal);
      const status = statusResponse?.data?.status;

      console.log(`[PawaPay][Payout Polling] Statut actuel : ${status}`);

      if (finalStatuses.includes(status)) {
        console.log(`[PawaPay][Payout Polling] Statut final : ${status}`);
        return statusResponse;
      }

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(resolve, intervalMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timeout);
            reject(new Error('AbortError'));
          },
          { once: true },
        );
      });
    }

    return {
      message: 'Statut du payout non confirmé après polling',
      payoutId,
      attempts: maxRetries,
    };
  }

  async handlePayoutWebhook(payload: any) {
    const { payoutId, status } = payload;
    console.log(`Webhook payout reçu : ${payoutId} avec statut ${status}`);

    // Ici : update DB, notifier user, etc.
    return { message: 'Webhook payout traité avec succès' };
  }

  async handleDepositWebhook(payload: any) {
    const { depositId, status } = payload;
    console.log(`Webhook reçu pour ${depositId} avec statut ${status}`);
    return { message: 'Webhook traité avec succès' };
  }

  async createBulkPayout(
    payouts: Array<{
      amount: string;
      currency: string;
      provider: string;
      phone: string;
      orderId?: string;
    }>,
    signal?: AbortSignal,
  ) {
    const body = payouts.map((p) => ({
      payoutId: uuidv4(),
      amount: p.amount,
      currency: p.currency,
      recipient: {
        type: 'MMO',
        accountDetails: {
          provider: p.provider,
          phoneNumber: p.phone,
        },
      },
      customerMessage: 'Payment',
      metadata: [
        { orderId: p.orderId ?? `ORD-${Date.now()}` },
        { customerId: 'favorhelp31@gmail.com', isPII: true },
      ],
    }));

    const response = await lastValueFrom(
      this.httpService.post(`${this.baseUrl}/v2/payouts/bulk`, body, {
        headers: this.headers,
        signal,
      }),
    ).then((r) => r.data);

    console.log('[PawaPay][Bulk Payout] Créés :', body.length);

    return {
      count: body.length,
      payouts: response,
    };
  }

  async pollBulkPayoutStatus(payoutIds: string[], signal?: AbortSignal) {
    const results: BulkPayoutResult[] = [];

    for (const payoutId of payoutIds) {
      try {
        const status = await this.pollPayoutStatus(payoutId, signal);

        results.push({
          payoutId,
          status,
        });
      } catch (e: any) {
        results.push({
          payoutId,
          error: e.message,
        });
      }
    }

    return results;
  }

  // --- CountryProvider CRUD ---
  async createCountry(dto: CreateCountryDto) {
    const country = this.countryRepo.create(dto);
    const saved = await this.countryRepo.save(country);
    return {
      message: 'Country created successfully',
      data: saved,
    };
  }

  async updateCountry(id: string, dto: UpdateCountryDto) {
    const country = await this.countryRepo.findOne({ where: { id } });
    if (!country) {
      return {
        message: 'Country not found',
        data: null,
      };
    }

    await this.countryRepo.update(id, dto);
    const updated = await this.countryRepo.findOne({
      where: { id },
      relations: ['networkProviders'],
    });
    return {
      message: 'Country updated successfully',
      data: updated,
    };
  }

  async getCountry(id: string) {
    const country = await this.countryRepo.findOne({
      where: { id },
      relations: ['networkProviders'],
    });
    if (!country) {
      return {
        message: 'Country not found',
        data: null,
      };
    }
    return {
      message: 'Country retrieved successfully',
      data: country,
    };
  }

  async getAllCountries() {
    const countries = await this.countryRepo.find({
      relations: ['networkProviders'],
    });
    return {
      message: 'Countries retrieved successfully',
      data: countries,
    };
  }

  // --- NetworkProvider CRUD ---
  async createNetwork(dto: CreateNetworkDto) {
    const country = await this.countryRepo.findOne({
      where: { id: dto.countryId },
    });
    if (!country) {
      return {
        message: 'Country not found',
        data: null,
      };
    }

    const network = new NetworkProvider();
    network.name = dto.name;
    network.currency = dto.currency.split(',').map((c) => c.trim());
    network.pourcentage = dto.pourcentage;
    network.image = dto.image;
    network.country = country;

    const saved = await this.networkRepo.save(network);
    return {
      message: 'Network provider created successfully',
      data: saved,
    };
  }

  async updateNetwork(id: string, dto: UpdateNetworkDto) {
    const network = await this.networkRepo.findOne({
      where: { id },
      relations: ['country'],
    });
    if (!network) {
      return {
        message: 'Network provider not found',
        data: null,
      };
    }

    if (dto.name) network.name = dto.name;
    if (dto.currency)
      network.currency = dto.currency.split(',').map((c) => c.trim());
    if (dto.pourcentage !== undefined) network.pourcentage = dto.pourcentage;
    if (dto.image) network.image = dto.image;
    if (dto.countryId) {
      const country = await this.countryRepo.findOne({
        where: { id: dto.countryId },
      });
      if (!country) return { message: 'Country not found', data: null };
      network.country = country;
    }

    const updated = await this.networkRepo.save(network);
    return {
      message: 'Network provider updated successfully',
      data: updated,
    };
  }

  async getNetwork(id: string) {
    const network = await this.networkRepo.findOne({
      where: { id },
      relations: ['country'],
    });
    if (!network) {
      return {
        message: 'Network provider not found',
        data: null,
      };
    }
    return {
      message: 'Network provider retrieved successfully',
      data: network,
    };
  }

  async getAllNetworks() {
    const networks = await this.networkRepo.find({ relations: ['country'] });
    return {
      message: 'Network providers retrieved successfully',
      data: networks,
    };
  }
  private mapIsoToPawapayCode(iso: string): string | null {
    const map: Record<string, string> = {
      CD: 'COD', // RDC
      CG: 'COG', // Congo Brazzaville
      CI: 'CIV', // Côte d’Ivoire
      CM: 'CMR', // Cameroun
      KE: 'KEN', // Kenya
      RW: 'RWA', // Rwanda
      UG: 'UGA', // Ouganda
      TZ: 'TZA', // Tanzanie
      SN: 'SEN', // Sénégal
      SL: 'SLE', // Sierra Leone
      GA: 'GAB', // Gabon
      BJ: 'BEN', // Bénin
      ZM: 'ZMB', // Zambie
    };

    return map[iso.toUpperCase()] ?? null;
  }

  // private ipCache = new Map<string, any>();

  // async getCountryByCode(ip: string) {
  //   try {
  //     // -------------------
  //     // 0) Vérifier le cache
  //     // -------------------
  //     if (this.ipCache.has(ip)) {
  //       return this.ipCache.get(ip);
  //     }

  //     // -------------------
  //     // 1) IP locale / privée
  //     // -------------------
  //     if (
  //       !ip ||
  //       ip === '127.0.0.1' ||
  //       ip === '::1' ||
  //       ip.startsWith('192.168') ||
  //       ip.startsWith('10.') ||
  //       ip.startsWith('172.')
  //     ) {
  //       return await this.getDefaultCountry();
  //     }

  //     // -------------------
  //     // 2) Appel ipapi
  //     // -------------------
  //     const response = await firstValueFrom(
  //       this.httpService.get(`https://ipapi.co/${ip}/json/`, {
  //         timeout: 5000,
  //       }),
  //     );

  //     // Si ipapi renvoie RateLimited
  //     if (response.data?.error) {
  //       console.warn('ipapi limité:', response.data);
  //       return await this.getDefaultCountry();
  //     }

  //     const countryIso = response.data?.country;
  //     if (!countryIso) {
  //       return await this.getDefaultCountry();
  //     }

  //     const pawapayCode = this.mapIsoToPawapayCode(countryIso);
  //     if (!pawapayCode) {
  //       return await this.getDefaultCountry();
  //     }

  //     const country = await this.countryRepo.findOne({
  //       where: { code: pawapayCode },
  //       relations: ['networkProviders'],
  //     });

  //     if (!country) {
  //       return await this.getDefaultCountry();
  //     }

  //     const result = {
  //       message: `Pays "${pawapayCode}" récupéré avec succès`,
  //       data: country,
  //     };

  //     // Sauvegarder dans le cache
  //     this.ipCache.set(ip, result);

  //     return result;
  //   } catch (err: any) {
  //     console.error(
  //       'Erreur récupération pays par IP :',
  //       err.response?.data || err.message,
  //     );
  //     return await this.getDefaultCountry();
  //   }
  // }
  private ipCache = new Map<string, any>();

  /**
   * ✅ Résout le code pays ISO-2 d'une IP en interrogeant plusieurs fournisseurs à la suite.
   *    On s'arrête au premier qui répond ; renvoie null si TOUS échouent (alors seulement
   *    l'appelant retombe sur le pays par défaut). Aucun fournisseur ne nécessite de clé.
   */
  private async resolveCountryIsoByIp(ip: string): Promise<string | null> {
    const providers: Array<{ url: string; pick: (d: any) => string | undefined }> = [
      // ipapi.co (ISO-2) — peut être RateLimited
      { url: `https://ipapi.co/${ip}/json/`, pick: (d) => (d?.error ? undefined : d?.country_code || d?.country) },
      // ipwho.is (ISO-2) — gratuit, sans clé
      { url: `https://ipwho.is/${ip}`, pick: (d) => (d?.success === false ? undefined : d?.country_code) },
      // geojs.io (ISO-2) — gratuit, sans clé
      { url: `https://get.geojs.io/v1/ip/country/${ip}.json`, pick: (d) => d?.country },
      // ip-api.com (ISO-2) — gratuit (HTTP uniquement en offre gratuite)
      { url: `http://ip-api.com/json/${ip}?fields=status,countryCode`, pick: (d) => (d?.status === 'success' ? d?.countryCode : undefined) },
    ];

    for (const p of providers) {
      try {
        const resp = await firstValueFrom(this.httpService.get(p.url, { timeout: 4000 }));
        const iso = p.pick(resp.data);
        if (iso && typeof iso === 'string' && iso.trim().length === 2) {
          console.log(`[PawaPay] Pays IP via ${p.url} → ${iso}`);
          return iso.trim().toUpperCase();
        }
        console.warn(`[PawaPay] Fournisseur IP sans résultat (${p.url})`);
      } catch (e: any) {
        console.warn(`[PawaPay] Fournisseur IP échec (${p.url}): ${e?.response?.status || e?.message}`);
      }
    }
    return null;
  }

  async getCountryByCode(ip: string) {
    try {
      // ✅ Vérifier le cache
      if (this.ipCache.has(ip)) {
        console.log(`[PawaPay] ✅ Pays trouvé en cache pour IP: ${ip}`);
        return this.ipCache.get(ip);
      }

      // ✅ IP locale
      if (
        !ip ||
        ip === '127.0.0.1' ||
        ip === '::1' ||
        ip === 'localhost' ||
        ip.startsWith('192.168') ||
        ip.startsWith('10.') ||
        ip.startsWith('172.')
      ) {
        console.log(`[PawaPay] IP locale détectée: ${ip}`);
        const defaultCountry = await this.getDefaultCountry();
        this.ipCache.set(ip, defaultCountry);
        return defaultCountry;
      }

      console.log(`[PawaPay] Récupération du pays pour l'IP: ${ip}`);

      // ✅ Chaîne de repli multi-fournisseurs (évite l'échec total quand ipapi.co est RateLimited)
      const countryIso = await this.resolveCountryIsoByIp(ip);
      console.log(`[PawaPay] Pays détecté par IP: ${countryIso}`);

      if (!countryIso) {
        const defaultCountry = await this.getDefaultCountry();
        this.ipCache.set(ip, defaultCountry);
        return defaultCountry;
      }

      const pawapayCode = this.mapIsoToPawapayCode(countryIso);
      console.log(`[PawaPay] Code Pawapay: ${pawapayCode}`);

      if (!pawapayCode) {
        const defaultCountry = await this.getDefaultCountry();
        this.ipCache.set(ip, defaultCountry);
        return defaultCountry;
      }

      const country = await this.countryRepo.findOne({
        where: { code: pawapayCode },
        relations: ['networkProviders'],
      });

      if (!country) {
        console.warn(`[PawaPay] Pays non trouvé: ${pawapayCode}`);
        const defaultCountry = await this.getDefaultCountry();
        this.ipCache.set(ip, defaultCountry);
        return defaultCountry;
      }

      console.log(`[PawaPay] ✅ Pays trouvé: ${country.name} (${country.code})`);

      const result = {
        message: `Pays "${pawapayCode}" récupéré avec succès`,
        data: country,
      };

      // ✅ Sauvegarder dans le cache
      this.ipCache.set(ip, result);

      return result;
    } catch (err: any) {
      console.error(
        '[PawaPay] ❌ Erreur récupération pays par IP :',
        err.response?.data || err.message,
      );
      const defaultCountry = await this.getDefaultCountry();
      this.ipCache.set(ip, defaultCountry);
      return defaultCountry;
    }
  }

  // -------------------
  // 3) Fallback pays par défaut
  // -------------------
  private async getDefaultCountry() {
    // ✅ Essayer plusieurs codes possibles
    const defaultCodes = ['COD', 'CD'];

    for (const code of defaultCodes) {
      console.log(`[PawaPay] Recherche du pays par défaut avec le code: ${code}`);

      const country = await this.countryRepo.findOne({
        where: { code: code },
        relations: ['networkProviders'],
      });

      if (country) {
        console.log(`[PawaPay] ✅ Pays par défaut trouvé: ${country.name} (${country.code})`);
        return {
          message: `Pays par défaut "${code}" retourné`,
          data: country,
        };
      }
    }

    // ✅ Si aucun pays trouvé, retourner null avec un message clair
    console.warn('[PawaPay] ⚠️ Aucun pays par défaut trouvé');
    return {
      message: 'Pays par défaut introuvable dans la base. Veuillez créer un pays avec le code "COD".',
      data: null,
    };
  }
}
