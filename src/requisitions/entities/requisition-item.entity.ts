import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { RequisitionItemStatus } from '../requisitions.enums';

/** Produit demandé dans une réquisition (texte libre) + où le client veut qu'on le cherche */
@Entity('client_requisition_items')
@Index('idx_creq_items_req', ['requisitionId', 'position'])
export class ClientRequisitionItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36 })
  requisitionId: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'int', default: 1 })
  quantity: number;

  /** Où chercher ce produit (ville, pays, marché, boutique… texte libre / Google Maps) */
  @Column({ type: 'varchar', length: 200, nullable: true })
  searchLocation?: string | null;

  /** Précision : « au marché central », « boutique X », « en Chine »… */
  @Column({ type: 'varchar', length: 500, nullable: true })
  searchNote?: string | null;

  /** Lien d'un exemple (site, réseau social) */
  @Column({ type: 'varchar', length: 500, nullable: true })
  exampleUrl?: string | null;

  /** Photos (URL) */
  @Column({ type: 'json', nullable: true })
  photos?: string[] | null;

  @Column({ type: 'varchar', length: 12, default: RequisitionItemStatus.PENDING })
  status: RequisitionItemStatus;

  /** Note du back-office sur ce produit */
  @Column({ type: 'varchar', length: 500, nullable: true })
  staffNote?: string | null;

  @Column({ type: 'int', default: 0 })
  position: number;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;
}
