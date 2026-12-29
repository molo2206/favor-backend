import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import * as crypto from 'crypto';
import {
  VideoProvider,
  DirectUploadResult,
  ProviderVideoStatus,
} from './video-provider.interface';

/**
 * Implémentation Cloudflare Stream.
 * Doc : https://developers.cloudflare.com/stream/
 * - Upload direct : POST /accounts/{id}/stream/direct_upload → { uid, uploadURL }
 * - Statut        : GET  /accounts/{id}/stream/{uid}
 * - Suppression   : DELETE /accounts/{id}/stream/{uid}
 * - Webhook signé : en-tête "Webhook-Signature: time=...,sig1=..."
 *   signature = HMAC-SHA256( `${time}.${rawBody}` , secret ) en hex minuscule.
 */
@Injectable()
export class CloudflareStreamProvider implements VideoProvider {
  readonly name = 'cloudflare';
  private readonly logger = new Logger('CloudflareStream');

  private readonly accountId: string;
  private readonly apiToken: string;
  private readonly customerSubdomain: string;
  private readonly webhookSecret: string;

  constructor(
    private readonly config: ConfigService,
    private readonly http: HttpService,
  ) {
    // ✅ Blindage : un account id Cloudflare est une chaîne hex de 32 caractères.
    //    On n'en garde QUE cette portion, pour qu'une valeur .env polluée (ex. une autre
    //    variable collée faute de retour à la ligne) ne casse plus l'URL de l'API.
    const rawAccountId = this.config.get<string>('CLOUDFLARE_ACCOUNT_ID') || '';
    const matchedId = rawAccountId.match(/[a-f0-9]{32}/i);
    this.accountId = matchedId ? matchedId[0] : rawAccountId.trim();
    this.apiToken = (this.config.get<string>('CLOUDFLARE_API_TOKEN') || '').trim();
    this.customerSubdomain = (
      this.config.get<string>('CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN') || ''
    ).trim();
    this.webhookSecret = (this.config.get<string>('VIDEO_WEBHOOK_SECRET') || '').trim();
  }

  private get apiBase(): string {
    return `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/stream`;
  }

  private authHeaders() {
    return {
      Authorization: `Bearer ${this.apiToken}`,
      'Content-Type': 'application/json',
    };
  }

  private assertConfigured() {
    if (!this.accountId || !this.apiToken) {
      throw new InternalServerErrorException(
        'Cloudflare Stream non configuré : CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN manquants.',
      );
    }
  }

  async createDirectUpload(params: {
    maxDurationSeconds: number;
    allowedOrigins?: string[];
    creatorId?: string;
    meta?: Record<string, string>;
    fileSizeBytes?: number;
    watermarkUid?: string;
  }): Promise<DirectUploadResult> {
    this.assertConfigured();
    // Avec une taille de fichier → endpoint TUS résumable (pour tus-js-client).
    if (params.fileSizeBytes && params.fileSizeBytes > 0) {
      return this.createTusUpload(params);
    }
    // Sinon → upload direct simple (un seul envoi, ≤200 Mo, pas de reprise).
    const body: any = {
      maxDurationSeconds: params.maxDurationSeconds,
      requireSignedURLs: false,
    };
    if (params.allowedOrigins?.length) body.allowedOrigins = params.allowedOrigins;
    if (params.creatorId) body.creator = params.creatorId;
    if (params.meta) body.meta = params.meta;
    if (params.watermarkUid) body.watermark = { uid: params.watermarkUid };

    try {
      const res = await this.http.axiosRef.post(`${this.apiBase}/direct_upload`, body, {
        headers: this.authHeaders(),
      });
      const r = res.data?.result;
      if (!r?.uid || !r?.uploadURL) {
        throw new Error('Réponse Cloudflare invalide (uid/uploadURL manquants).');
      }
      return { providerUid: r.uid, uploadUrl: r.uploadURL, expiresAt: r.expiry };
    } catch (e: any) {
      this.logger.error(`createDirectUpload: ${e?.response?.data ? JSON.stringify(e.response.data) : e?.message}`);
      throw new InternalServerErrorException("Impossible de préparer l'upload vidéo.");
    }
  }

  /**
   * Création d'un upload direct TUS (direct creator upload résumable).
   * POST {apiBase}?direct_user=true avec en-têtes TUS. Cloudflare renvoie :
   *   - en-tête `Location`        → l'URL TUS que le client utilise (sans clé API)
   *   - en-tête `stream-media-id` → l'uid de la vidéo
   */
  private async createTusUpload(params: {
    maxDurationSeconds: number;
    creatorId?: string;
    meta?: Record<string, string>;
    fileSizeBytes?: number;
    watermarkUid?: string;
  }): Promise<DirectUploadResult> {
    // Upload-Metadata : paires "clé base64(valeur)" séparées par des virgules.
    const b64 = (v: string) => Buffer.from(String(v), 'utf8').toString('base64');
    // ⚠️ IMPORTANT : ne JAMAIS envoyer la clé de signature d'URL ici. En TUS, la seule
    //    présence de cette métadonnée rend la vidéo privée (même avec la valeur "false"),
    //    ce qui provoque un 401 à la lecture. Son absence = vidéo publique (voulu pour les Reels).
    const metaPairs: string[] = [
      `maxDurationSeconds ${b64(String(params.maxDurationSeconds))}`,
    ];
    if (params.watermarkUid) metaPairs.push(`watermark ${b64(params.watermarkUid)}`);
    if (params.creatorId) metaPairs.push(`creator ${b64(params.creatorId)}`);
    if (params.meta) {
      for (const [k, val] of Object.entries(params.meta)) {
        if (val) metaPairs.push(`${k} ${b64(String(val))}`);
      }
    }

    try {
      const res = await this.http.axiosRef.post(`${this.apiBase}?direct_user=true`, null, {
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          'Tus-Resumable': '1.0.0',
          'Upload-Length': String(params.fileSizeBytes),
          'Upload-Metadata': metaPairs.join(','),
        },
        // Cloudflare renvoie 201 sans corps ; l'info est dans les en-têtes.
        validateStatus: (s) => s >= 200 && s < 300,
      });
      const location = res.headers['location'] || res.headers['Location'];
      const uid = res.headers['stream-media-id'] || res.headers['Stream-Media-Id'];
      if (!location || !uid) {
        throw new Error('Réponse TUS Cloudflare invalide (Location / stream-media-id manquants).');
      }
      return { providerUid: String(uid), uploadUrl: String(location) };
    } catch (e: any) {
      this.logger.error(`createTusUpload: ${e?.response?.data ? JSON.stringify(e.response.data) : e?.message}`);
      throw new InternalServerErrorException("Impossible de préparer l'upload vidéo (TUS).");
    }
  }

  async getStatus(providerUid: string): Promise<ProviderVideoStatus> {
    this.assertConfigured();
    try {
      const res = await this.http.axiosRef.get(`${this.apiBase}/${providerUid}`, {
        headers: this.authHeaders(),
      });
      return this.normalize(providerUid, res.data?.result);
    } catch (e: any) {
      this.logger.error(`getStatus: ${e?.response?.data ? JSON.stringify(e.response.data) : e?.message}`);
      return { providerUid, ready: false, failed: false };
    }
  }

  async deleteVideo(providerUid: string): Promise<void> {
    if (!providerUid) return;
    this.assertConfigured();
    try {
      await this.http.axiosRef.delete(`${this.apiBase}/${providerUid}`, {
        headers: this.authHeaders(),
      });
    } catch (e: any) {
      this.logger.warn(`deleteVideo (${providerUid}): ${e?.message}`);
    }
  }

  verifyWebhookSignature(rawBody: Buffer | string, signatureHeader?: string): boolean {
    // Si aucun secret configuré, on n'impose pas la vérification (dev).
    if (!this.webhookSecret) return true;
    if (!signatureHeader) return false;

    // Format Cloudflare : "time=1609459200,sig1=abcdef..."
    const parts = Object.fromEntries(
      signatureHeader.split(',').map((kv) => {
        const idx = kv.indexOf('=');
        return [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()];
      }),
    );
    const time = parts['time'];
    const sig = parts['sig1'];
    if (!time || !sig) return false;

    const body = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const expected = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(`${time}.${body}`, 'utf8')
      .digest('hex');

    try {
      return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    } catch {
      return false;
    }
  }

  parseWebhook(payload: any): ProviderVideoStatus | null {
    const uid = payload?.uid;
    if (!uid) return null;
    return this.normalize(uid, payload);
  }

  buildHlsUrl(providerUid: string): string {
    if (!this.customerSubdomain) return '';
    return `https://${this.customerSubdomain}/${providerUid}/manifest/video.m3u8`;
  }

  buildThumbnailUrl(providerUid: string): string {
    if (!this.customerSubdomain) return '';
    return `https://${this.customerSubdomain}/${providerUid}/thumbnails/thumbnail.jpg`;
  }

  buildDashUrl(providerUid: string): string {
    if (!this.customerSubdomain) return '';
    return `https://${this.customerSubdomain}/${providerUid}/manifest/video.mpd`;
  }

  buildPlayerUrl(providerUid: string): string {
    if (!this.customerSubdomain) return `https://iframe.cloudflarestream.com/${providerUid}`;
    return `https://${this.customerSubdomain}/${providerUid}/iframe`;
  }

  buildDownloadUrl(providerUid: string): string {
    if (!this.customerSubdomain) return '';
    return `https://${this.customerSubdomain}/${providerUid}/downloads/default.mp4`;
  }

  /**
   * Active le téléchargement MP4 d'une vidéo (idempotent).
   *   POST /stream/{uid}/downloads → crée le MP4 s'il n'existe pas, sinon renvoie son état.
   *   Réponse : result.default = { status, url, percentComplete }.
   */
  async enableDownload(
    providerUid: string,
  ): Promise<{ url: string; ready: boolean; percentComplete: number }> {
    const fallback = { url: this.buildDownloadUrl(providerUid), ready: false, percentComplete: 0 };
    if (!providerUid || !this.accountId || !this.apiToken) return fallback;
    try {
      const res = await this.http.axiosRef.post(
        `${this.apiBase}/${providerUid}/downloads`,
        {},
        { headers: this.authHeaders() },
      );
      const d = res.data?.result?.default ?? res.data?.result ?? {};
      const pct = Number(d?.percentComplete ?? 0);
      const status = String(d?.status || '').toLowerCase();
      return {
        url: d?.url || this.buildDownloadUrl(providerUid),
        ready: status === 'ready' || pct >= 100,
        percentComplete: Number.isFinite(pct) ? pct : 0,
      };
    } catch (e: any) {
      this.logger.warn(
        `enableDownload (${providerUid}): ${e?.response?.data?.errors?.[0]?.message || e?.message}`,
      );
      return fallback;
    }
  }

  /** Normalise une réponse Cloudflare (API ou webhook) vers notre format commun. */
  private normalize(providerUid: string, r: any): ProviderVideoStatus {
    const state = String(r?.status?.state || '').toLowerCase();
    const ready = r?.readyToStream === true || state === 'ready';
    const failed = state === 'error';
    return {
      providerUid,
      ready,
      failed,
      hlsUrl: r?.playback?.hls || this.buildHlsUrl(providerUid),
      dashUrl: r?.playback?.dash || this.buildDashUrl(providerUid),
      thumbnailUrl: r?.thumbnail || this.buildThumbnailUrl(providerUid),
      playerUrl: this.buildPlayerUrl(providerUid),
      duration: typeof r?.duration === 'number' ? r.duration : null,
      width: r?.input?.width ?? null,
      height: r?.input?.height ?? null,
      failureReason: r?.status?.errorReasonText || null,
    };
  }
}
