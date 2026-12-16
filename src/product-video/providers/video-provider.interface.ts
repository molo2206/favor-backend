// Contrat commun à tout fournisseur vidéo (Cloudflare aujourd'hui, Bunny/Mux demain).
// Changer de fournisseur = écrire une nouvelle implémentation, sans toucher au reste du module.

export interface DirectUploadResult {
  // Identifiant de la vidéo chez le fournisseur (uid Cloudflare).
  providerUid: string;
  // URL d'upload à usage unique vers laquelle le client (mobile) envoie le fichier.
  uploadUrl: string;
  // Expiration éventuelle de l'URL d'upload.
  expiresAt?: string;
}

export interface ProviderVideoStatus {
  providerUid: string;
  // true si l'encodage est terminé et la vidéo lisible.
  ready: boolean;
  // true si l'encodage a échoué.
  failed: boolean;
  hlsUrl?: string | null;
  dashUrl?: string | null;
  thumbnailUrl?: string | null;
  playerUrl?: string | null;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  failureReason?: string | null;
}

export interface VideoProvider {
  readonly name: string;

  /**
   * Crée un upload direct et renvoie l'uid + l'URL d'upload.
   * Si fileSizeBytes est fourni, on crée un endpoint TUS résumable (reprise réseau,
   * gros fichiers) — requis pour tus-js-client côté mobile.
   */
  createDirectUpload(params: {
    maxDurationSeconds: number;
    allowedOrigins?: string[];
    creatorId?: string;
    meta?: Record<string, string>;
    fileSizeBytes?: number;
    /** UID d'un "watermark profile" Cloudflare → filigrane incrusté dans la vidéo. */
    watermarkUid?: string;
  }): Promise<DirectUploadResult>;

  /** Récupère l'état courant d'une vidéo chez le fournisseur. */
  getStatus(providerUid: string): Promise<ProviderVideoStatus>;

  /** Supprime la vidéo chez le fournisseur. */
  deleteVideo(providerUid: string): Promise<void>;

  /** Vérifie la signature d'un webhook entrant à partir du corps BRUT. */
  verifyWebhookSignature(rawBody: Buffer | string, signatureHeader?: string): boolean;

  /** Interprète le corps d'un webhook → état normalisé (ou null si non pertinent). */
  parseWebhook(payload: any): ProviderVideoStatus | null;

  /** Construit l'URL HLS à partir d'un uid (utile hors webhook). */
  buildHlsUrl(providerUid: string): string;

  /** Construit l'URL DASH à partir d'un uid. */
  buildDashUrl(providerUid: string): string;

  /** Construit l'URL de la miniature à partir d'un uid. */
  buildThumbnailUrl(providerUid: string): string;

  /** Construit l'URL du player (iframe) à partir d'un uid. */
  buildPlayerUrl(providerUid: string): string;

  /** Construit l'URL de téléchargement MP4 (nécessite enableDownload au préalable). */
  buildDownloadUrl(providerUid: string): string;

  /**
   * Active le téléchargement MP4 d'une vidéo (idempotent) et renvoie son état :
   * URL du fichier, prêt ou non, pourcentage de préparation (0 → 100).
   */
  enableDownload(
    providerUid: string,
  ): Promise<{ url: string; ready: boolean; percentComplete: number }>;
}
