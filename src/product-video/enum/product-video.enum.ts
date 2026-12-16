// Type de média stocké dans image_product_entity (images ET vidéos partagent la table).
export enum ProductMediaType {
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
}

// Statuts d'une vidéo produit (cycle de vie Cloudflare Stream)
export enum ProductVideoStatus {
  UPLOADING = 'UPLOADING', // objet créé, en attente de l'upload direct par le client
  PROCESSING = 'PROCESSING', // fichier reçu par Cloudflare, encodage en cours
  READY = 'READY', // encodage terminé, lisible (HLS prêt)
  FAILED = 'FAILED', // échec de l'upload ou de l'encodage
}

// Visibilité de la vidéo dans le feed
export enum ProductVideoVisibility {
  PUBLIC = 'PUBLIC', // visible par tout le monde (feed global type TikTok)
  FOLLOWERS = 'FOLLOWERS', // réservé aux abonnés de l'entreprise
  PRIVATE = 'PRIVATE', // masquée (brouillon / modération)
}
