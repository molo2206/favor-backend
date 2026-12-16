import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 📲 Configuration ADMIN des templates WhatsApp.
 * Chaque ligne associe une CLÉ D'ÉVÉNEMENT métier (ex: ORDER_CREATED) à un template Meta.
 * L'admin peut : changer le nom du template, la langue, activer/désactiver, gérer le bouton —
 * sans toucher au code. Les VALEURS des variables sont fournies par le backend à l'envoi.
 */
@Entity('whatsapp_templates')
export class WhatsAppTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Clé d'événement métier (unique). Ex: OTP, WELCOME, ORDER_CREATED, SHIPMENT_CREATED… */
  @Index('uq_wa_event_key', { unique: true })
  @Column({ type: 'varchar', length: 100 })
  eventKey: string;

  /** Libellé lisible pour l'admin. */
  @Column({ type: 'varchar', length: 150, nullable: true })
  label?: string | null;

  /** Nom EXACT du template approuvé dans Meta. */
  @Column({ type: 'varchar', length: 150 })
  templateName: string;

  /** Code langue du template Meta (ex: fr, en_US). */
  @Column({ type: 'varchar', length: 10, default: 'fr' })
  languageCode: string;

  /** Nombre de variables attendues dans le corps (doc/validation). */
  @Column({ type: 'int', default: 0 })
  paramsCount: number;

  /** Le template a-t-il un bouton URL (ex: « copier le code ») ? */
  @Column({ type: 'tinyint', width: 1, default: 0 })
  hasButton: boolean;

  /** Index (0-based) du paramètre de corps réutilisé pour le bouton (défaut 0 = 1er param). */
  @Column({ type: 'int', default: 0 })
  buttonParamIndex: number;

  /** Template actif ? (désactivé → aucun envoi WhatsApp pour cet événement) */
  @Column({ type: 'tinyint', width: 1, default: 1 })
  enabled: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
