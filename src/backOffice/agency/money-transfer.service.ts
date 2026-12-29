import {
  BadRequestException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  Investor, InvestorTransferLine, OperationInvestor, TransferLedger, TransferOperation,
} from './entities/money-transfer.entity';
import { BranchScopeHelper } from 'src/branch-context/branch-scope.helper';

const num = (v: any) => Number(v ?? 0) || 0;
function ref(prefix: string): string {
  const y = new Date().getFullYear();
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${y}-${n}`;
}

@Injectable()
export class MoneyTransferService {
  constructor(
    @InjectRepository(Investor) private readonly investorRepo: Repository<Investor>,
    @InjectRepository(InvestorTransferLine) private readonly lineRepo: Repository<InvestorTransferLine>,
    @InjectRepository(TransferOperation) private readonly opRepo: Repository<TransferOperation>,
    @InjectRepository(OperationInvestor) private readonly opInvRepo: Repository<OperationInvestor>,
    @InjectRepository(TransferLedger) private readonly ledgerRepo: Repository<TransferLedger>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly branchScope: BranchScopeHelper,
  ) {}

  // =========================================================
  // 🔒 Garde-fous communs (branche + validation)
  // =========================================================

  /** SUPER_ADMIN : accès total, aucune restriction. */
  /**
   * Résout entreprise + branche actives. Source de vérité : contexte de la requête
   * (middleware) ; table `users` en repli. Repli : branche principale.
   */
  private async resolveScope(_dto: any, user: any): Promise<{ companyId: string; branchId?: string }> {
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
        const r = await this.dataSource.query('SELECT activeCompanyId, activeBranchId FROM users WHERE id = ? LIMIT 1', [user.id]);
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
        const main = await this.dataSource.query(
          'SELECT id FROM branches WHERE company_id = ? AND isMain = 1 AND (deleted = 0 OR deleted IS NULL) LIMIT 1',
          [companyId],
        );
        if (Array.isArray(main) && main[0]) branchId = main[0].id;
        if (!branchId) {
          const any = await this.dataSource.query('SELECT id FROM branches WHERE company_id = ? LIMIT 1', [companyId]);
          if (Array.isArray(any) && any[0]) branchId = any[0].id;
        }
      } catch { /* branchId null si introuvable */ }
    }
    return { companyId, branchId: branchId ?? undefined };
  }

  /**
   * 🔒 Filtre une liste par ENTREPRISE active + BRANCHE active (contexte de la requête, voir resolveScope).
   *    Entreprise/branche = celles de la requête (middleware). Même SUPER_ADMIN est filtré.
   */
  private async applyScope(qb: any, alias: string, user: any) {
    // ⚠️ SANS EXCEPTION : même SUPER_ADMIN est filtré par son entreprise + sa branche actives.
    const { companyId, branchId } = await this.resolveScope(null, user);
    qb.andWhere(`${alias}.companyId = :__sCompanyId`, { __sCompanyId: companyId });          // 🏢 entreprise active
    if (branchId) {
      qb.andWhere(`(${alias}.branchId = :__sBranchId OR ${alias}.branchId IS NULL)`, { __sBranchId: branchId }); // 🔒 branche active
    }
  }

  /** Filtre par ENTREPRISE active (compat). Préférer applyScope. */
  private applyCompany(qb: any, alias: string, user: any) {
    if (!this.isSuperAdmin(user) && user?.activeCompanyId) {
      qb.andWhere(`${alias}.companyId = :__activeCompanyId`, { __activeCompanyId: user.activeCompanyId });
    }
  }

  private isSuperAdmin(user: any): boolean {
    return user?.role === 'SUPER_ADMIN';
  }

  /** Infos de l'entreprise de l'investisseur. */
  private async getCompanyInfo(id?: string | null) {
    if (!id) return null;
    const rows = await this.dataSource.query(
      `SELECT id, companyName, email, phone, address, logo, typeCompany
         FROM company WHERE id = ? LIMIT 1`,
      [id],
    );
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  /**
   * Vérifie que l'élément appartient à la BRANCHE active de l'utilisateur (périmètre résolu depuis users).
   * ⚠️ SANS EXCEPTION : même SUPER_ADMIN. Utilisé pour les lignes (pas de companyId).
   */
  private async assertBranch(entityBranchId: string | null | undefined, user: any) {
    if (!user) return; // appels internes
    const { branchId } = await this.resolveScope(null, user);
    if (!branchId) return;
    if (!entityBranchId) return; // ligne non estampillée (ancienne) : tolérée
    if (entityBranchId !== branchId) {
      throw new ForbiddenException("Accès refusé : cet élément appartient à une autre branche.");
    }
  }

  /**
   * Vérifie entreprise active + branche active. Pour éléments portant companyId.
   * ⚠️ SANS EXCEPTION : même SUPER_ADMIN. Périmètre résolu par resolveScope (contexte de la requête).
   */
  private async assertScope(entity: any, user: any) {
    if (!user) return; // appels internes (création…)
    const { companyId, branchId } = await this.resolveScope(null, user);
    if (companyId && entity?.companyId && entity.companyId !== companyId) {
      throw new ForbiddenException("Accès refusé : cet élément appartient à une autre entreprise.");
    }
    if (branchId && entity?.branchId && entity.branchId !== branchId) {
      throw new ForbiddenException("Accès refusé : cet élément appartient à une autre branche.");
    }
  }

  /** Contrôle d'une ligne de transfert (Pays A → Pays B) : pays, montant, % gain, % plateforme. */
  private validateLine(l: any, requireCountries = true) {
    if (requireCountries && (!l?.countryFrom || !l?.countryTo)) {
      throw new BadRequestException("Chaque ligne doit avoir un pays de départ et un pays d'arrivée.");
    }
    if (num(l?.amount) < 0) throw new BadRequestException("Le montant d'une ligne doit être ≥ 0.");
    const g = num(l?.gainPercent);
    const p = num(l?.platformPercent);
    if (g < 0 || g > 100) throw new BadRequestException('Le % de gain (ligne) doit être entre 0 et 100.');
    if (p < 0 || p > 100) throw new BadRequestException('Le % plateforme (ligne) doit être entre 0 et 100.');
  }

  // =========================================================
  // 👤 INVESTISSEURS (entreprise + nom complet + lignes)
  // =========================================================

  async createInvestor(dto: any, user: any) {
    if (!dto?.name?.trim()) throw new BadRequestException("Le nom complet de l'investisseur est requis.");
    if (num(dto.capital) < 0) throw new BadRequestException('Le capital doit être ≥ 0.');

    const lines = Array.isArray(dto.lines) ? dto.lines : [];
    if (!lines.length) throw new BadRequestException('Au moins une ligne de transfert est requise.');
    lines.forEach((l: any) => this.validateLine(l));

    const currency = (dto.currency || 'USD').toString().toUpperCase();
    const { companyId, branchId } = await this.resolveScope(dto, user); // 🏢 entreprise + 🔒 branche (repli principale)

    const inv = this.investorRepo.create({
      name: dto.name.trim(),                 // 👤 nom complet (saisi)
      phone: dto.phone,
      email: dto.email,
      type: dto.type || 'EXTERNE',
      clientId: dto.clientId,
      currency,
      capital: num(dto.capital),
      status: dto.status || 'ACTIF',
      notes: dto.notes,
      companyId,
      branchId,
      createdById: user?.id,
    });
    const saved = await this.investorRepo.save(inv);

    for (const l of lines) {
      await this.lineRepo.save(this.lineRepo.create({
        investorId: saved.id,
        countryFrom: l.countryFrom,
        countryTo: l.countryTo,
        amount: num(l.amount),
        gainPercent: num(l.gainPercent),
        platformPercent: num(l.platformPercent),
        label: l.label,
        currency,
        branchId: saved.branchId ?? user?.activeBranchId ?? undefined,
      }));
    }
    return this.getInvestor(saved.id, user);
  }

  async updateInvestor(id: string, dto: any, user: any) {
    const inv = await this.investorRepo.findOne({ where: { id } });
    if (!inv) throw new NotFoundException('Investisseur introuvable');
    await this.assertScope(inv, user); // 🏢 entreprise + 🔒 branche active
    delete dto.companyId; delete dto.branchId; // on ne change pas l'appartenance
    if (dto.capital != null && num(dto.capital) < 0) throw new BadRequestException('Le capital doit être ≥ 0.');

    Object.assign(inv, {
      name: dto.name?.trim() || inv.name,
      phone: dto.phone ?? inv.phone,
      email: dto.email ?? inv.email,
      companyId: dto.companyId ?? inv.companyId,
      currency: dto.currency ? dto.currency.toString().toUpperCase() : inv.currency,
      capital: dto.capital != null ? num(dto.capital) : inv.capital,
      status: dto.status ?? inv.status,
      notes: dto.notes ?? inv.notes,
    });
    await this.investorRepo.save(inv);
    return this.getInvestor(id, user);
  }

  async getInvestor(id: string, user?: any) {
    const inv = await this.investorRepo.findOne({ where: { id } });
    if (!inv || inv.deleted) throw new NotFoundException('Investisseur introuvable');
    if (user) await this.assertScope(inv, user); // 🏢 entreprise + 🔒 branche active
    const lines = await this.lineRepo.find({ where: { investorId: id } });
    const company = await this.getCompanyInfo(inv.companyId); // 🏢 entreprise
    return { ...inv, company, lines };
  }

  async listInvestors(query: any, user: any) {
    const qb = this.investorRepo.createQueryBuilder('i').where('i.deleted = 0');
    if (query?.search?.trim()) qb.andWhere('(i.name LIKE :q OR i.phone LIKE :q)', { q: `%${query.search.trim()}%` });
    if (query?.status) qb.andWhere('i.status = :st', { st: query.status });
    await this.applyScope(qb, 'i', user); // 🏢 entreprise active + 🔒 branche active (table users)
    return qb.orderBy('i.name', 'ASC').getMany();
  }

  /** 📊 Tableau de bord d'UN investisseur : gains, volumes, payé/en attente, par trajet, dernières opérations. */
  async investorDashboard(id: string, user: any) {
    const inv = await this.investorRepo.findOne({ where: { id } });
    if (!inv || inv.deleted) throw new NotFoundException('Investisseur introuvable');
    if (user) await this.assertScope(inv, user); // 🏢 entreprise + 🔒 branche active
    const company = await this.getCompanyInfo(inv.companyId);
    const lines = await this.lineRepo.find({ where: { investorId: id } });

    // Agrégats globaux (sur toutes ses participations aux opérations)
    const t = await this.opInvRepo.createQueryBuilder('oi')
      .where('oi.investorId = :id', { id })
      .select('COUNT(DISTINCT oi.operationId)', 'operations')
      .addSelect('COALESCE(SUM(oi.clientPart),0)', 'clientHandled')
      .addSelect('COALESCE(SUM(oi.grossGain),0)', 'grossGain')
      .addSelect('COALESCE(SUM(oi.platformShare),0)', 'platformShare')
      .addSelect('COALESCE(SUM(oi.investorShare),0)', 'investorGain')
      .addSelect('COALESCE(SUM(CASE WHEN oi.paidOut = 1 THEN oi.payout ELSE 0 END),0)', 'paid')
      .addSelect('COALESCE(SUM(CASE WHEN oi.paidOut = 0 THEN oi.payout ELSE 0 END),0)', 'pending')
      .getRawOne();

    // Répartition par trajet (Pays A -> Pays B)
    const byRoute = await this.opInvRepo.createQueryBuilder('oi')
      .leftJoin(InvestorTransferLine, 'l', 'l.id = oi.lineId')
      .where('oi.investorId = :id', { id })
      .select("CONCAT(COALESCE(l.countryFrom,'?'),' -> ',COALESCE(l.countryTo,'?'))", 'route')
      .addSelect('COUNT(oi.id)', 'count')
      .addSelect('COALESCE(SUM(oi.clientPart),0)', 'clientHandled')
      .addSelect('COALESCE(SUM(oi.grossGain),0)', 'grossGain')
      .addSelect('COALESCE(SUM(oi.investorShare),0)', 'investorGain')
      .groupBy('route')
      .orderBy('investorGain', 'DESC')
      .getRawMany();

    // Dernières opérations de cet investisseur
    const recent = await this.opInvRepo.createQueryBuilder('oi')
      .leftJoin(TransferOperation, 'o', 'o.id = oi.operationId')
      .where('oi.investorId = :id', { id })
      .select('o.reference', 'reference')
      .addSelect('o.status', 'status')
      .addSelect('o.countryFrom', 'countryFrom')
      .addSelect('o.countryTo', 'countryTo')
      .addSelect('o.clientAmount', 'clientAmount')
      .addSelect('oi.clientPart', 'clientPart')
      .addSelect('oi.grossGain', 'grossGain')
      .addSelect('oi.investorShare', 'investorShare')
      .addSelect('oi.payout', 'payout')
      .addSelect('oi.paidOut', 'paidOut')
      .addSelect('o.createdAt', 'createdAt')
      .orderBy('o.createdAt', 'DESC')
      .limit(10)
      .getRawMany();

    return {
      investor: {
        id: inv.id, name: inv.name, companyId: inv.companyId, company,
        currency: inv.currency, capital: num(inv.capital), status: inv.status,
      },
      stats: {
        operations: num(t?.operations),
        linesCount: lines.length,
        clientHandled: +num(t?.clientHandled).toFixed(2),
        grossGain: +num(t?.grossGain).toFixed(2),
        platformShare: +num(t?.platformShare).toFixed(2),
        investorGain: +num(t?.investorGain).toFixed(2),   // ✅ ses gains nets
        paid: +num(t?.paid).toFixed(2),
        pending: +num(t?.pending).toFixed(2),
      },
      byRoute,
      lines,
      recent,
    };
  }

  async setInvestorStatus(id: string, dto: any, user: any) {
    const inv = await this.investorRepo.findOne({ where: { id } });
    if (!inv || inv.deleted) throw new NotFoundException('Investisseur introuvable');
    await this.assertScope(inv, user); // 🏢 entreprise + 🔒 branche active
    const status = (dto?.status || '').toString().toUpperCase();
    if (!['ACTIF', 'INACTIF'].includes(status)) throw new BadRequestException("Statut invalide (ACTIF ou INACTIF).");
    inv.status = status;
    await this.investorRepo.save(inv);
    return this.getInvestor(id, user);
  }

  async removeInvestor(id: string, user: any) {
    const inv = await this.investorRepo.findOne({ where: { id } });
    if (!inv || inv.deleted) throw new NotFoundException('Investisseur introuvable');
    await this.assertScope(inv, user); // 🏢 entreprise + 🔒 branche active
    inv.deleted = true;
    inv.status = 'INACTIF';
    await this.investorRepo.save(inv);
    return { message: 'Investisseur supprimé' };
  }

  // --- Lignes de transfert (Pays A → Pays B, avec % gain + % plateforme) ---
  async addLine(investorId: string, dto: any, user: any) {
    const inv = await this.investorRepo.findOne({ where: { id: investorId } });
    if (!inv || inv.deleted) throw new NotFoundException('Investisseur introuvable');
    await this.assertScope(inv, user); // 🏢 entreprise + 🔒 branche active
    this.validateLine(dto);
    return this.lineRepo.save(this.lineRepo.create({
      investorId,
      countryFrom: dto.countryFrom,
      countryTo: dto.countryTo,
      amount: num(dto.amount),
      gainPercent: num(dto.gainPercent),
      platformPercent: num(dto.platformPercent),
      label: dto.label,
      currency: (dto.currency || inv.currency || 'USD').toString().toUpperCase(),
      branchId: inv.branchId,
    }));
  }

  async updateLine(lineId: string, dto: any, user: any) {
    const l = await this.lineRepo.findOne({ where: { id: lineId } });
    if (!l) throw new NotFoundException('Ligne introuvable');
    await this.assertBranch(l.branchId, user);
    this.validateLine({
      countryFrom: dto.countryFrom ?? l.countryFrom,
      countryTo: dto.countryTo ?? l.countryTo,
      amount: dto.amount ?? l.amount,
      gainPercent: dto.gainPercent ?? l.gainPercent,
      platformPercent: dto.platformPercent ?? l.platformPercent,
    });
    Object.assign(l, {
      countryFrom: dto.countryFrom ?? l.countryFrom,
      countryTo: dto.countryTo ?? l.countryTo,
      amount: dto.amount != null ? num(dto.amount) : l.amount,
      gainPercent: dto.gainPercent != null ? num(dto.gainPercent) : l.gainPercent,
      platformPercent: dto.platformPercent != null ? num(dto.platformPercent) : l.platformPercent,
      label: dto.label ?? l.label,
      currency: dto.currency ? dto.currency.toString().toUpperCase() : l.currency,
    });
    return this.lineRepo.save(l);
  }

  async removeLine(lineId: string, user: any) {
    const l = await this.lineRepo.findOne({ where: { id: lineId } });
    if (!l) throw new NotFoundException('Ligne introuvable');
    await this.assertBranch(l.branchId, user);
    await this.lineRepo.delete({ id: lineId });
    return { message: 'Ligne supprimée' };
  }

  // =========================================================
  // 💱 OPÉRATIONS (gain calculé sur le MONTANT CLIENT)
  // =========================================================

  /** Lignes (avec % gain + % plateforme) correspondant au trajet Pays A → Pays B. */
  async findInvestorsForRoute(countryFrom: string, countryTo: string, user: any) {
    const qb = this.lineRepo.createQueryBuilder('l')
      .innerJoin(Investor, 'i', 'i.id = l.investorId')
      .where('l.countryFrom = :from AND l.countryTo = :to', { from: countryFrom, to: countryTo })
      .andWhere('i.deleted = 0')
      .andWhere("i.status = 'ACTIF'");
    await this.applyScope(qb, 'i', user); // 🏢 entreprise active + 🔒 branche active (table users)
    return qb
      .select('l.id', 'lineId')
      .addSelect('l.investorId', 'investorId')
      .addSelect('l.amount', 'amount')
      .addSelect('l.gainPercent', 'gainPercent')
      .addSelect('l.platformPercent', 'platformPercent')
      .addSelect('l.currency', 'currency')
      .addSelect('i.name', 'investorName')
      .addSelect('i.companyId', 'companyId')
      .orderBy('i.name', 'ASC')
      .getRawMany();
  }

  /**
   * Calcule la répartition d'une opération sur le MONTANT CLIENT.
   *   Le montant client est réparti au prorata de la capacité (amount) des lignes du trajet.
   *   Pour chaque ligne :
   *     clientPart     = clientAmount × (amount_ligne / Σ amount)
   *     grossGain      = clientPart × gainPercent_ligne / 100
   *   Le frais de fonctionnement de l'opération est déduit du gain total au prorata :
   *     netGain        = grossGain − operatingFee × (grossGain / Σ grossGain)
   *     platformShare  = netGain × platformPercent_ligne / 100
   *     investorShare  = netGain − platformShare
   *     payout         = investorShare
   */
  private async projectInvestors(op: TransferOperation, user: any) {
    await this.opInvRepo.delete({ operationId: op.id });
    if (!op.countryFrom || !op.countryTo) { await this.opRepo.save(op); return; }

    const lines = await this.findInvestorsForRoute(op.countryFrom, op.countryTo, user);
    const clientAmount = num(op.clientAmount);
    const totalCapacity = lines.reduce((s, l) => s + num(l.amount), 0);

    const rows = lines.map((l) => {
      const share = totalCapacity > 0 ? num(l.amount) / totalCapacity : (lines.length ? 1 / lines.length : 0);
      const clientPart = +(clientAmount * share).toFixed(2);
      const grossGain = +((clientPart * num(l.gainPercent)) / 100).toFixed(2);
      return { l, clientPart, grossGain };
    });
    const totalGross = rows.reduce((s, r) => s + r.grossGain, 0);

    const operatingFee = num(op.operatingFee);
    let totalPlatform = 0;
    let totalInvestor = 0;

    for (const r of rows) {
      const feePart = totalGross > 0 ? +(operatingFee * (r.grossGain / totalGross)).toFixed(2) : 0;
      const netGain = +(r.grossGain - feePart).toFixed(2);
      const platformShare = +((netGain * num(r.l.platformPercent)) / 100).toFixed(2);
      const investorShare = +(netGain - platformShare).toFixed(2);

      await this.opInvRepo.save(this.opInvRepo.create({
        operationId: op.id,
        investorId: r.l.investorId,
        lineId: r.l.lineId,
        clientPart: r.clientPart,
        gainPercent: num(r.l.gainPercent),
        platformPercent: num(r.l.platformPercent),
        grossGain: r.grossGain,
        platformShare,
        investorShare,
        payout: investorShare,
        branchId: op.branchId,
      }));
      totalPlatform += platformShare;
      totalInvestor += investorShare;
    }

    op.capitalTotal = +clientAmount.toFixed(2);
    op.grossGain = +totalGross.toFixed(2);
    op.platformShare = +totalPlatform.toFixed(2);
    op.distributableGain = +(totalGross - operatingFee).toFixed(2);
    await this.opRepo.save(op);
  }

  async previewInvestorsForRoute(query: any, user: any) {
    const countryFrom = (query?.countryFrom || '').trim();
    const countryTo = (query?.countryTo || '').trim();
    if (!countryFrom || !countryTo) throw new BadRequestException('countryFrom et countryTo sont requis.');
    const clientAmount = num(query?.clientAmount);
    const lines = await this.findInvestorsForRoute(countryFrom, countryTo, user);
    const totalCapacity = lines.reduce((s, l) => s + num(l.amount), 0);

    const investors = lines.map((l) => {
      const share = totalCapacity > 0 ? num(l.amount) / totalCapacity : (lines.length ? 1 / lines.length : 0);
      const clientPart = +(clientAmount * share).toFixed(2);
      const grossGain = +((clientPart * num(l.gainPercent)) / 100).toFixed(2);
      const platformShare = +((grossGain * num(l.platformPercent)) / 100).toFixed(2);
      const investorShare = +(grossGain - platformShare).toFixed(2);
      return { ...l, clientPart, grossGain, platformShare, investorShare };
    });
    return { countryFrom, countryTo, clientAmount, count: investors.length, investors };
  }

  async createOperation(dto: any, user: any) {
    const scope = await this.resolveScope(dto, user); // 🏢 entreprise + 🔒 branche (repli principale)
    const countryFrom = (dto.countryFrom || '').trim() || undefined;
    const countryTo = (dto.countryTo || '').trim() || undefined;

    const op = this.opRepo.create({
      reference: dto.reference || ref('TRF'),
      title: dto.title,
      clientId: dto.clientId,
      countryFrom,
      countryTo,
      clientAmount: num(dto.clientAmount),       // 💵 montant que le client envoie
      operatingFee: num(dto.operatingFee),       // frais de fonctionnement de l'opération
      destinationCountry: dto.destinationCountry,
      beneficiaryName: dto.beneficiaryName,
      baseCurrency: dto.baseCurrency || 'USD',
      destinationCurrency: dto.destinationCurrency,
      exchangeRate: dto.exchangeRate != null ? num(dto.exchangeRate) : undefined,
      operationDate: dto.operationDate,
      notes: dto.notes,
      status: 'BROUILLON',
      companyId: scope.companyId,   // 🏢 entreprise (obligatoire)
      branchId: scope.branchId,     // 🔒 branche (obligatoire)
      agentId: dto.agentId ?? user?.id,
      createdById: user?.id,
    });
    const saved = await this.opRepo.save(op);

    // 🤝 Répartition auto sur le montant client via les lignes du trajet
    await this.projectInvestors(saved, user);
    return this.getOperation(saved.id);
  }

  /** Clôture : recalcule la répartition (frais inclus) et écrit la trésorerie. */
  async closeOperation(operationId: string, dto: any, user?: any) {
    const op = await this.opRepo.findOne({ where: { id: operationId } });
    if (!op) throw new NotFoundException('Opération introuvable');
    if (user) await this.assertScope(op, user); // 🏢 entreprise + 🔒 branche active

    if (dto?.operatingFee != null) {
      const fee = num(dto.operatingFee);
      if (fee < 0) throw new BadRequestException('Le frais de fonctionnement doit être ≥ 0.');
      op.operatingFee = fee;
    }
    if (dto?.clientAmount != null) op.clientAmount = num(dto.clientAmount);

    // Recalcule la répartition sur le montant client
    await this.projectInvestors(op, user);

    const lines = await this.opInvRepo.find({ where: { operationId } });
    if (!lines.length) throw new BadRequestException('Aucun investisseur ne couvre le trajet de cette opération.');
    if (num(op.operatingFee) > num(op.grossGain)) {
      throw new BadRequestException(
        `Le frais de fonctionnement (${op.operatingFee}) ne peut pas dépasser le gain total (${op.grossGain}).`,
      );
    }

    // Trésorerie : gain total + frais de fonctionnement + part plateforme
    await this.ledgerRepo.save(this.ledgerRepo.create({ operationId, type: 'GAIN', amount: op.grossGain, currency: op.baseCurrency, occurredAt: new Date(), branchId: op.branchId }));
    if (num(op.operatingFee) > 0) {
      await this.ledgerRepo.save(this.ledgerRepo.create({ operationId, type: 'AUTRE', reference: 'FRAIS_FONCTIONNEMENT', amount: op.operatingFee, currency: op.baseCurrency, occurredAt: new Date(), branchId: op.branchId }));
    }
    if (num(op.platformShare) > 0) {
      await this.ledgerRepo.save(this.ledgerRepo.create({ operationId, type: 'FRAIS_PLATEFORME', amount: op.platformShare, currency: op.baseCurrency, occurredAt: new Date(), branchId: op.branchId }));
    }

    op.status = 'CLOTURE';
    op.closeDate = new Date().toISOString().slice(0, 10);
    await this.opRepo.save(op);
    return this.getOperation(operationId);
  }

  /** Marque un investisseur comme payé (payout versé). */
  async payInvestor(operationId: string, lineId: string, user: any) {
    const line = await this.opInvRepo.findOne({ where: { id: lineId, operationId } });
    if (!line) throw new NotFoundException('Ligne investisseur introuvable');
    const op = await this.opRepo.findOne({ where: { id: operationId } });
    if (user && op) await this.assertScope(op, user); // 🏢 entreprise + 🔒 branche active
    if (line.paidOut) return line;
    line.paidOut = true;
    line.paidAt = new Date();
    await this.opInvRepo.save(line);

    await this.ledgerRepo.save(this.ledgerRepo.create({
      operationId, type: 'PAYOUT_INVESTISSEUR', investorId: line.investorId, amount: line.payout,
      currency: op?.baseCurrency || 'USD', occurredAt: new Date(), branchId: op?.branchId, createdById: user?.id,
    }));
    const inv = await this.investorRepo.findOne({ where: { id: line.investorId } });
    if (inv) { inv.totalPaidOut = +(num(inv.totalPaidOut) + num(line.payout)).toFixed(2); await this.investorRepo.save(inv); }

    const lines = await this.opInvRepo.find({ where: { operationId } });
    if (op && lines.every((l) => l.paidOut)) { op.status = 'REGLE'; op.settlementDate = new Date().toISOString().slice(0, 10); await this.opRepo.save(op); }
    return line;
  }

  async listOperations(query: any, user: any) {
    const qb = this.opRepo.createQueryBuilder('o').where('o.deleted = 0');
    if (query?.status) qb.andWhere('o.status = :s', { s: query.status });
    if (query?.search?.trim()) qb.andWhere('(o.reference LIKE :q OR o.title LIKE :q OR o.beneficiaryName LIKE :q)', { q: `%${query.search.trim()}%` });
    await this.applyScope(qb, 'o', user); // 🏢 entreprise active + 🔒 branche active (table users)
    qb.orderBy('o.createdAt', 'DESC');
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const [data, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getOperation(id: string, user?: any) {
    const op = await this.opRepo.findOne({ where: { id } });
    if (!op) throw new NotFoundException('Opération introuvable');
    if (user) await this.assertScope(op, user); // 🏢 entreprise + 🔒 branche active
    const investors = await this.opInvRepo.find({ where: { operationId: id } });
    const ledger = await this.ledgerRepo.find({ where: { operationId: id } });
    return { ...op, investors, ledger };
  }

  async dashboard(user: any) {
    const qb = this.opRepo.createQueryBuilder('o').where('o.deleted = 0');
    await this.applyScope(qb, 'o', user); // 🏢 entreprise active + 🔒 branche active (table users)
    const rows = await qb.select('o.status', 'status')
      .addSelect('COUNT(o.id)', 'count')
      .addSelect('SUM(o.clientAmount)', 'clientAmount')
      .addSelect('SUM(o.grossGain)', 'gain')
      .addSelect('SUM(o.platformShare)', 'platforme')
      .groupBy('o.status').getRawMany();
    const clientAmount = rows.reduce((s, r) => s + num(r.clientAmount), 0);
    const gain = rows.reduce((s, r) => s + num(r.gain), 0);
    const platforme = rows.reduce((s, r) => s + num(r.platforme), 0);
    const count = rows.reduce((s, r) => s + num(r.count), 0);
    return { stats: { count, clientAmount: +clientAmount.toFixed(2), gain: +gain.toFixed(2), platforme: +platforme.toFixed(2) }, byStatus: rows };
  }
}
