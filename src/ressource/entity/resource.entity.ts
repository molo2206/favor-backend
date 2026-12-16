// Correction : importer CompanyHasResource (sans Entity)
import { CompanyHasResourceEntity } from 'src/company_has_usrResource/entities/company_has_Resource.entity';
import { CompanyHasUserResource } from 'src/company_has_usrResource/entities/company_has_userResource.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { BackofficeModuleEntity } from 'src/subscription/entities/backoffice-module.entity';

@Entity('resources')
export class Resource {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  label: string; // Correction : String → string

  @Column()
  description?: string;

  @Column({ default: true })
  status: boolean;

  @Column({ default: false })
  deleted: boolean;

  /**
   * 📦 Module back-office auquel appartient cette ressource (abonnement).
   * NULL = ressource "core"/libre, jamais soumise à l'abonnement.
   * Seules les ressources back-office reçoivent un moduleId.
   */
  @Column({ type: 'varchar', length: 36, nullable: true })
  moduleId?: string | null;

  @ManyToOne(() => BackofficeModuleEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'moduleId' })
  module?: BackofficeModuleEntity | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => CompanyHasUserResource, (chr) => chr.resource)
  companyUserResources: CompanyHasUserResource[];

  @OneToMany(() => CompanyHasResourceEntity, (chr) => chr.resource)
  companyResources: CompanyHasResourceEntity[];
}
