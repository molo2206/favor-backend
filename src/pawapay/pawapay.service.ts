import { Injectable, BadRequestException } from '@nestjs/common';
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

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    @InjectRepository(CountryProvider)
    private readonly countryRepo: Repository<CountryProvider>,
    @InjectRepository(NetworkProvider)
    private readonly networkRepo: Repository<NetworkProvider>,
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
  ): Promise<any> {
    // 🌍 RÈGLE : mobile money du pays détecté (IP prioritaire, sinon countryCode). Non bloquant si pays inconnu.
    await this.assertMobileMoneyCountry(data);

    // 1️⃣ Création du dépôt
    const depositId = uuidv4();
    const clientReferenceId = `INV-${Date.now()}`;
    const metadata = [
      { orderId: `ORD-${Date.now()}` },
      { customerId: 'favorhelp31@gmail.com', isPII: true },
    ];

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
    const deposit = await lastValueFrom(
      this.httpService.post(`${this.baseUrl}/v2/deposits`, body, {
        headers: this.headers,
        signal,
      }),
    ).then((r) => r.data);

    console.log('[PawaPay] Dépôt créé :', deposit.depositId);

    // ✅ Polling jusqu'au statut final
    const finalStatus = await this.pollDepositStatus(deposit.depositId, signal);

    // ✅ AFFICHER LE STATUT COMPLET
    console.log('[PawaPay] 📊 Statut final complet:', JSON.stringify(finalStatus, null, 2));

    // ✅ EXTRAIRE LE MESSAGE D'ERREUR SI PRÉSENT
    const status = finalStatus?.data?.status;
    const failureReason = finalStatus?.data?.failureReason;

    if (failureReason) {
      console.error(`[PawaPay] ❌ Échec: ${failureReason.failureCode} - ${failureReason.failureMessage}`);
    }

    return {
      deposit,
      finalStatus,
      status,
      failureReason: failureReason || null,
      message: failureReason?.failureMessage || null,
      success: status === 'COMPLETED',
    };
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
