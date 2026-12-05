import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * 📜 Registre UNIFIÉ de tous les messages sortants du système.
 *    Alimenté automatiquement par les services d'envoi : e-mail (MailService),
 *    SMS (SmsService) et WhatsApp (WhatsAppService).
 *    Estampillé (quand on le connaît) par l'entreprise + la branche actives.
 */
@Entity('system_message_log')
export class SystemMessageLog {
  @PrimaryGeneratedColumn('uuid') id: string;

  /** Canal du message. */
  @Index()
  @Column({ type: 'enum', enum: ['EMAIL', 'SMS', 'WHATSAPP'] })
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP';

  /** Destinataire : adresse e-mail ou numéro de téléphone. */
  @Index()
  @Column({ nullable: true })
  recipient?: string;

  /** Objet (e-mail). */
  @Column({ nullable: true })
  subject?: string;

  /** Contenu : texte du SMS/WhatsApp, ou aperçu/objet pour l'e-mail. */
  @Column({ type: 'text', nullable: true })
  content?: string;

  /** Résultat de l'envoi. */
  @Index()
  @Column({ type: 'enum', enum: ['SENT', 'FAILED'], default: 'SENT' })
  status: 'SENT' | 'FAILED';

  /** Message d'erreur en cas d'échec. */
  @Column({ type: 'text', nullable: true })
  error?: string;

  /** Fournisseur/transport (ex. laftica, smtp, whatsapp). */
  @Column({ nullable: true })
  provider?: string;

  /** Identifiant du message renvoyé par le fournisseur (si disponible). */
  @Column({ nullable: true })
  providerMessageId?: string;

  /** Rattachement métier : type (ex. TICKET_BOOKING) + id de l'enregistrement d'origine. */
  @Column({ nullable: true })
  relatedType?: string;

  @Index()
  @Column({ nullable: true })
  relatedId?: string;

  /** 🏢 Entreprise active (si connue au moment de l'envoi). */
  @Index()
  @Column({ nullable: true })
  companyId?: string;

  /** 🔒 Branche active (si connue au moment de l'envoi). */
  @Index()
  @Column({ nullable: true })
  branchId?: string;

  /** Utilisateur à l'origine de l'envoi (si connu). */
  @Column({ nullable: true })
  createdById?: string;

  @CreateDateColumn() createdAt: Date;
}
