// src/backOffice/chat/enums/chat.enums.ts

export enum ConversationType {
  DIRECT = 'DIRECT',
  GROUP = 'GROUP',
}

export enum ParticipantRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MEMBER = 'MEMBER',
}

export enum MessageType {
  TEXT = 'TEXT',
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
  AUDIO = 'AUDIO',
  DOCUMENT = 'DOCUMENT', // pdf, word, excel, powerpoint, zip, txt...
  MIXED = 'MIXED', // plusieurs pièces jointes de types différents
  SYSTEM = 'SYSTEM', // "X a ajouté Y au groupe", etc.
}

/** Aligné sur UploadedFileKind de FilesService (+ OTHER) */
export enum AttachmentType {
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
  AUDIO = 'AUDIO',
  PDF = 'PDF',
  DOCUMENT = 'DOCUMENT',
  OTHER = 'OTHER',
}

// ============================================================
// 🚩 SIGNALEMENT DES MESSAGES
// ============================================================

/** Motifs de signalement d'un message du chat back-office */
export enum ChatReportReason {
  HARASSMENT = 'HARASSMENT', // harcèlement
  HATE = 'HATE', // propos haineux ou discriminatoires
  SEXUAL = 'SEXUAL', // contenu sexuel
  THREAT = 'THREAT', // menace
  SPAM = 'SPAM',
  CONFIDENTIAL = 'CONFIDENTIAL', // fuite d'informations confidentielles
  OTHER = 'OTHER', // autre (précisions obligatoires)
}

export enum ChatReportStatus {
  PENDING = 'PENDING', // à traiter
  REVIEWED = 'REVIEWED', // vu, sans action
  ACTION_TAKEN = 'ACTION_TAKEN', // message masqué, avertissement ou suspension
  DISMISSED = 'DISMISSED', // rejeté
}

/** Décision prise par le service de traitement */
export enum ChatReportDecision {
  DISMISS = 'DISMISS', // rejeté
  REVIEWED = 'REVIEWED', // vu
  HIDE = 'HIDE', // message masqué pour tous
  WARN = 'WARN', // avertissement à l'auteur
  SUSPEND = 'SUSPEND', // suspension du chat (lecture seule)
}

// ============================================================
// 🔐 ACCÈS AU CHAT (qui peut discuter avec qui)
// ============================================================

/** Côté d'une règle d'accès : un employé, un service (département RH) ou toute une entreprise */
/** Côtés d'un accès au chat : un collaborateur, une branche de l'entreprise, ou toute une entreprise */
export enum ChatAccessPartyType {
  USER = 'USER',
  BRANCH = 'BRANCH',
  COMPANY = 'COMPANY',
}
