import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AgencyClient, AgencyProspect } from './entities/agency-people.entity';
import { BranchScopeHelper } from 'src/branch-context/branch-scope.helper';

/**
 * Résout entreprise + branche actives.
 * Source de vérité : le contexte de la requête (middleware, en-têtes x-company-id / x-branch-id) ; table `users` en repli.
 * Repli : 1ʳᵉ entreprise de l'utilisateur, puis branche principale (isMain).
 */
async function resolveScope(ds: DataSource, _dto: any, user: any): Promise<{ companyId: string; branchId?: string }> {
  // ⚠️ Le front n'envoie PAS companyId/branchId : on les récupère sur l'utilisateur connecté.
  let companyId: string | null = null;
  let branchId: string | null = null;

  // 1) 🏢 Contexte de la REQUÊTE (middleware : en-tête x-company-id / x-branch-id du back-office, vérifiés)
  //    La table users n'est qu'un repli : sa valeur est partagée par toutes les applis (Favor Admin, mobile…)
  //    et faisait créer / refuser des éléments « d'une autre entreprise ».
  companyId = user?.activeCompanyId ?? null;
  branchId = user?.activeBranchId ?? null;

  // 2) Repli : table users (anciens clients sans contexte de requête)
  if (!companyId && user?.id) {
    try {
      const r = await ds.query('SELECT activeCompanyId, activeBranchId FROM users WHERE id = ? LIMIT 1', [user.id]);
      if (Array.isArray(r) && r[0]) {
        companyId = r[0].activeCompanyId ?? null;
        branchId = branchId ?? r[0].activeBranchId ?? null;
      }
    } catch { /* ignore */ }
  }

  // Transversal sans branche choisie : en LECTURE (_dto === null), aucune restriction de branche ;
  // à la création, repli sur la branche principale ci-dessous pour estampiller l'élément.
  const seesAllBranches = Boolean(user?.isCrossBranch) && !branchId && _dto === null;

  if (!companyId) {
    const list = Array.isArray(user?.userHasCompany) ? user.userHasCompany : [];
    companyId = list[0]?.company?.id ?? list[0]?.companyId ?? null;
  }
  if (!companyId) throw new BadRequestException("Aucune entreprise active : sélectionnez une entreprise.");

  if (!branchId && !seesAllBranches) {
    try {
      const main = await ds.query(
        'SELECT id FROM branches WHERE company_id = ? AND isMain = 1 AND (deleted = 0 OR deleted IS NULL) LIMIT 1',
        [companyId],
      );
      if (Array.isArray(main) && main[0]) branchId = main[0].id;
      if (!branchId) {
        const any = await ds.query('SELECT id FROM branches WHERE company_id = ? LIMIT 1', [companyId]);
        if (Array.isArray(any) && any[0]) branchId = any[0].id;
      }
    } catch { /* branchId null si introuvable */ }
  }
  return { companyId, branchId: branchId ?? undefined };
}

function ref(prefix: string): string {
  const y = new Date().getFullYear();
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${y}-${n}`;
}

@Injectable()
export class AgencyService {
  constructor(
    @InjectRepository(AgencyClient) private readonly clientRepo: Repository<AgencyClient>,
    @InjectRepository(AgencyProspect) private readonly prospectRepo: Repository<AgencyProspect>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly branchScope: BranchScopeHelper,
  ) {}

  // ================= CLIENTS =================
  private isSuperAdmin(user: any): boolean { return user?.role === 'SUPER_ADMIN'; }
  private applyCompany(qb: any, alias: string, user: any) {
    if (!this.isSuperAdmin(user) && user?.activeCompanyId) {
      qb.andWhere(`${alias}.companyId = :__activeCompanyId`, { __activeCompanyId: user.activeCompanyId });
    }
  }

  /**
   * 🔒 Filtre une liste par ENTREPRISE active + BRANCHE active (contexte de la requête, voir resolveScope).
   *    Entreprise/branche = celles de la requête (middleware). Même SUPER_ADMIN est filtré.
   */
  private async applyScope(qb: any, alias: string, user: any) {
    // ⚠️ SANS EXCEPTION : même SUPER_ADMIN est filtré par son entreprise + sa branche actives.
    const { companyId, branchId } = await resolveScope(this.dataSource, null, user);
    qb.andWhere(`${alias}.companyId = :__sCompanyId`, { __sCompanyId: companyId });          // 🏢 entreprise active
    if (branchId) {
      qb.andWhere(`(${alias}.branchId = :__sBranchId OR ${alias}.branchId IS NULL)`, { __sBranchId: branchId }); // 🔒 branche active
    }
  }

  /**
   * Vérifie qu'un enregistrement appartient à l'entreprise + la branche actives (sauf SUPER_ADMIN).
   * Périmètre de référence résolu par resolveScope (contexte de la requête).
   */
  private async assertScope(entity: any, user: any) {
    if (!user) return; // appels internes : pas de garde
    // ⚠️ SANS EXCEPTION : même SUPER_ADMIN ne peut ouvrir que son entreprise + sa branche actives.
    const { companyId, branchId } = await resolveScope(this.dataSource, null, user);
    if (companyId && entity?.companyId && entity.companyId !== companyId) {
      throw new ForbiddenException("Accès refusé : cet élément appartient à une autre entreprise.");
    }
    if (branchId && entity?.branchId && entity.branchId !== branchId) {
      throw new ForbiddenException("Accès refusé : cet élément appartient à une autre branche.");
    }
  }

  async createClient(dto: any, user: any) {
    const { companyId, branchId } = await resolveScope(this.dataSource, dto, user);
    const client = this.clientRepo.create({
      ...dto,
      reference: dto.reference || ref('AGC'),
      companyId,   // 🏢 entreprise (obligatoire)
      branchId,    // 🔒 branche (obligatoire)
      createdById: user?.id,
    });
    return this.clientRepo.save(client);
  }

  async listClients(query: any, user: any) {
    const qb = this.clientRepo.createQueryBuilder('c').where('c.deleted = 0');
    if (query?.interest) qb.andWhere('c.interest = :i', { i: query.interest });
    if (query?.status) qb.andWhere('c.status = :s', { s: query.status });
    if (query?.search?.trim()) {
      qb.andWhere('(c.fullName LIKE :q OR c.phone LIKE :q OR c.email LIKE :q)', { q: `%${query.search.trim()}%` });
    }
    await this.applyScope(qb, 'c', user); // 🏢 entreprise active + 🔒 branche active (table users)
    qb.orderBy('c.createdAt', 'DESC');
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const [data, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getClient(id: string, user?: any) {
    const c = await this.clientRepo.findOne({ where: { id } });
    if (!c) throw new NotFoundException('Client introuvable');
    await this.assertScope(c, user);
    return c;
  }

  async updateClient(id: string, dto: any, user?: any) {
    const c = await this.getClient(id, user);
    // on ne laisse pas changer l'entreprise/branche d'appartenance
    delete dto.companyId; delete dto.branchId;
    Object.assign(c, dto);
    return this.clientRepo.save(c);
  }

  async removeClient(id: string, user?: any) {
    const c = await this.getClient(id, user);
    c.deleted = true;
    await this.clientRepo.save(c);
    return { message: 'Client supprimé' };
  }

  // ================= PROSPECTS =================
  async createProspect(dto: any, user: any) {
    const { companyId, branchId } = await resolveScope(this.dataSource, dto, user);
    const p = this.prospectRepo.create({
      ...dto,
      reference: dto.reference || ref('AGP'),
      companyId,   // 🏢 entreprise (obligatoire)
      branchId,    // 🔒 branche (obligatoire)
      createdById: user?.id,
    });
    return this.prospectRepo.save(p);
  }

  async listProspects(query: any, user: any) {
    const qb = this.prospectRepo.createQueryBuilder('p').where('p.deleted = 0');
    if (query?.status) qb.andWhere('p.status = :s', { s: query.status });
    if (query?.interest) qb.andWhere('p.interest = :i', { i: query.interest });
    if (query?.search?.trim()) {
      qb.andWhere('(p.fullName LIKE :q OR p.phone LIKE :q)', { q: `%${query.search.trim()}%` });
    }
    await this.applyScope(qb, 'p', user); // 🏢 entreprise active + 🔒 branche active (table users)
    qb.orderBy('p.createdAt', 'DESC');
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const [data, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getProspect(id: string, user?: any) {
    const p = await this.prospectRepo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('Prospect introuvable');
    await this.assertScope(p, user);
    return p;
  }

  async updateProspect(id: string, dto: any, user?: any) {
    const p = await this.getProspect(id, user);
    delete dto.companyId; delete dto.branchId;
    Object.assign(p, dto);
    return this.prospectRepo.save(p);
  }

  async removeProspect(id: string, user?: any) {
    const p = await this.getProspect(id, user);
    p.deleted = true;
    await this.prospectRepo.save(p);
    return { message: 'Prospect supprimé' };
  }

  /** Convertit un prospect en client agence. */
  async convertProspect(id: string, user: any) {
    const p = await this.getProspect(id, user);
    const client = await this.createClient(
      {
        fullName: p.fullName,
        phone: p.phone,
        email: p.email,
        interest: p.interest,
        companyId: p.companyId,
        branchId: p.branchId,
      },
      user,
    );
    p.status = 'CONVERTI';
    p.convertedClientId = (client as any).id;
    await this.prospectRepo.save(p);
    return { message: 'Prospect converti en client', data: client };
  }
}
