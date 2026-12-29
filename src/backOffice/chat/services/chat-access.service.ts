// src/backOffice/chat/services/chat-access.service.ts
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, Repository } from 'typeorm';
import { ChatAccessRuleEntity } from '../entities/chat-access-rule.entity';
import { ChatAccessPartyType } from '../enums/chat.enums';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { UserEntity } from 'src/users/entities/user.entity';
import {
  ChatAccessOptionsQueryDto,
  CreateChatAccessRuleDto,
  ListChatAccessRulesQueryDto,
  RevokeChatAccessRuleDto,
} from '../dto/chat-access.dto';

export const CHAT_ACCESS_RESOURCE = 'CHAT_ACCESS';
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

type Actor = { id: string; role?: any; activeCompanyId?: string; fullName?: string };

/** Ce qu'un collaborateur « est » pour les règles : lui-même, ses branches, ses entreprises (table user_has_company) */
export interface ChatAccessProfile {
  userId: string;
  isAdmin: boolean;
  branchIds: string[];
  companyIds: string[];
}

/** Ce avec quoi un utilisateur peut discuter */
export interface ChatContactScope {
  all: boolean;
  userIds: string[];
  branchIds: string[];
  companyIds: string[];
}

@Injectable()
export class ChatAccessService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ChatAccessRuleEntity)
    private readonly ruleRepo: Repository<ChatAccessRuleEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  // ============================================================
  // 🔎 VÉRIFICATIONS (utilisées par le chat)
  // ============================================================

  async profile(userId: string, role?: any): Promise<ChatAccessProfile> {
    let r = role;
    if (r === undefined) {
      const u = await this.userRepo.findOne({ where: { id: userId }, select: ['id', 'role'] });
      r = u?.role;
    }
    // Collaborateur de l'entreprise (user_has_company). Transversal : il est dans toutes les branches de l'entreprise
    const links: any[] = await this.dataSource.query(
      'SELECT companyId, branchId, isCrossBranch FROM user_has_company WHERE userId = ?',
      [userId],
    );
    const companyIds = [...new Set(links.map((l) => l.companyId).filter(Boolean).map(String))];
    const branchIds = new Set(links.map((l) => l.branchId).filter(Boolean).map(String));
    const cross = [...new Set(links.filter((l) => Number(l.isCrossBranch) === 1 && l.companyId).map((l) => String(l.companyId)))];
    if (cross.length) {
      const all: any[] = await this.dataSource.query('SELECT id FROM branches WHERE company_id IN (?) AND deleted = 0', [cross]);
      all.forEach((b) => branchIds.add(String(b.id)));
    }
    return {
      userId,
      isAdmin: ADMIN_ROLES.includes(String(r ?? '')),
      branchIds: [...branchIds],
      companyIds,
    };
  }

  private matches(type: ChatAccessPartyType, id: string, p: ChatAccessProfile) {
    if (type === ChatAccessPartyType.USER) return id === p.userId;
    if (type === ChatAccessPartyType.BRANCH) return p.branchIds.includes(id);
    if (type === ChatAccessPartyType.COMPANY) return p.companyIds.includes(id);
    return false;
  }

  /** Règles valides où l'utilisateur apparaît d'un côté ou de l'autre */
  private async rulesFor(p: ChatAccessProfile): Promise<ChatAccessRuleEntity[]> {
    const now = new Date();
    const qb = this.ruleRepo
      .createQueryBuilder('r')
      .where('r.revokedAt IS NULL')
      .andWhere('(r.expiresAt IS NULL OR r.expiresAt > :now)', { now })
      .andWhere(
        new Brackets((w) => {
          for (const side of ['subject', 'target'] as const) {
            w.orWhere(`(r.${side}Type = 'USER' AND r.${side}Id = :uid)`, { uid: p.userId });
            if (p.branchIds.length) {
              w.orWhere(`(r.${side}Type = 'BRANCH' AND r.${side}Id IN (:...bids))`, { bids: p.branchIds });
            }
            if (p.companyIds.length) {
              w.orWhere(`(r.${side}Type = 'COMPANY' AND r.${side}Id IN (:...cids))`, { cids: p.companyIds });
            }
          }
        }),
      );
    return qb.getMany();
  }

  /** Les deux personnes peuvent-elles discuter ? (règle valide, dans un sens ou dans l'autre) */
  async canChat(aId: string, bId: string, aRole?: any): Promise<boolean> {
    if (aId === bId) return true;
    // ADMIN et SUPER_ADMIN suivent les mêmes règles que tout le monde (dans les deux sens)
    const a = await this.profile(aId, aRole);
    const b = await this.profile(bId);
    const rules = await this.rulesFor(a);
    return rules.some(
      (r) =>
        (this.matches(r.subjectType, r.subjectId, a) && this.matches(r.targetType, r.targetId, b)) ||
        (this.matches(r.subjectType, r.subjectId, b) && this.matches(r.targetType, r.targetId, a)),
    );
  }

  /** ⛔ Refuse si l'acteur n'a pas accès à l'une des personnes */
  async assertCanChatWith(actor: Actor, userIds: string[]) {
    const me = await this.profile(actor.id, actor.role);
    const others = [...new Set(userIds.filter((id) => id && id !== actor.id))];
    if (!others.length) return;
    const rules = await this.rulesFor(me);
    const refused: string[] = [];
    for (const id of others) {
      const p = await this.profile(id);
      const ok = rules.some(
        (r) =>
          (this.matches(r.subjectType, r.subjectId, me) && this.matches(r.targetType, r.targetId, p)) ||
          (this.matches(r.subjectType, r.subjectId, p) && this.matches(r.targetType, r.targetId, me)),
      );
      if (!ok) refused.push(id);
    }
    if (refused.length) {
      const users = await this.userRepo.find({ where: { id: In(refused) }, select: ['id', 'fullName'] });
      const names = refused.map((id) => users.find((u) => u.id === id)?.fullName || id).join(', ');
      throw new ForbiddenException(
        `Vous n'avez pas accès au chat avec : ${names}. Demandez l'accès à la personne qui gère le chat.`,
      );
    }
  }

  /** Contacts visibles : ce que les règles valides autorisent */
  async contactScope(actor: Actor): Promise<ChatContactScope> {
    // Même règle pour ADMIN et SUPER_ADMIN : seulement les personnes avec qui un accès a été donné
    const me = await this.profile(actor.id, actor.role);
    const rules = await this.rulesFor(me);
    const scope: ChatContactScope = { all: false, userIds: [], branchIds: [], companyIds: [] };
    const add = (type: ChatAccessPartyType, id: string) => {
      if (type === ChatAccessPartyType.USER) scope.userIds.push(id);
      else if (type === ChatAccessPartyType.BRANCH) scope.branchIds.push(id);
      else if (type === ChatAccessPartyType.COMPANY) scope.companyIds.push(id);
    };
    for (const r of rules) {
      if (this.matches(r.subjectType, r.subjectId, me)) add(r.targetType, r.targetId);
      if (this.matches(r.targetType, r.targetId, me)) add(r.subjectType, r.subjectId);
    }
    scope.userIds = [...new Set(scope.userIds)];
    scope.branchIds = [...new Set(scope.branchIds)];
    scope.companyIds = [...new Set(scope.companyIds)];
    return scope;
  }

  // ============================================================
  // 🛠️ GESTION DES RÈGLES (ressource CHAT_ACCESS)
  // ============================================================

  /** Un collaborateur (ou une branche / entreprise) avec un ou plusieurs autres en une fois */
  async create(actor: Actor, dto: CreateChatAccessRuleDto) {
    const targets = [...new Set([...(dto.targetIds ?? []), ...(dto.targetId ? [dto.targetId] : [])])];
    if (!targets.length) throw new BadRequestException('Choisissez au moins une personne, une branche ou une entreprise');
    if (targets.length === 1) return this.createOne(actor, dto, targets[0]);

    const created: any[] = [];
    const existing: any[] = [];
    const errors: { targetId: string; error: string }[] = [];
    for (const t of targets) {
      try {
        const r = await this.createOne(actor, dto, t);
        (r.message === 'Cet accès existe déjà' ? existing : created).push(r.data);
      } catch (e: any) {
        errors.push({ targetId: t, error: e?.message ?? 'Erreur' });
      }
    }
    return {
      message: `${created.length} accès donné(s)` + (existing.length ? `, ${existing.length} déjà existant(s)` : '') + (errors.length ? `, ${errors.length} refusé(s)` : ''),
      data: { created, existing, errors },
    };
  }

  private async createOne(actor: Actor, dto: CreateChatAccessRuleDto, targetId: string) {
    const ownerCompanyId = actor.activeCompanyId;
    if (!ownerCompanyId) throw new BadRequestException('Choisissez d\'abord votre entreprise active');

    const subjectId =
      dto.subjectType === ChatAccessPartyType.COMPANY ? dto.subjectId || ownerCompanyId : dto.subjectId;
    if (!subjectId) throw new BadRequestException('Choisissez le collaborateur ou la branche de votre entreprise');

    // Le côté « subject » appartient toujours à votre entreprise
    await this.assertPartyInCompany(dto.subjectType, subjectId, ownerCompanyId);
    // L'autre côté doit exister (votre entreprise ou une autre : une seule entreprise suffit)
    await this.assertPartyExists(dto.targetType, targetId);

    if (dto.subjectType === dto.targetType && subjectId === targetId && dto.subjectType === ChatAccessPartyType.USER) {
      throw new BadRequestException('Choisissez deux personnes différentes');
    }

    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && expiresAt <= new Date()) throw new BadRequestException('La date de fin doit être dans le futur');

    // Doublon (dans un sens ou dans l'autre) encore valide
    const dup = await this.ruleRepo
      .createQueryBuilder('r')
      .where('r.revokedAt IS NULL')
      .andWhere('(r.expiresAt IS NULL OR r.expiresAt > :now)', { now: new Date() })
      .andWhere(
        new Brackets((w) => {
          w.where('(r.subjectType = :st AND r.subjectId = :si AND r.targetType = :tt AND r.targetId = :ti)')
            .orWhere('(r.subjectType = :tt AND r.subjectId = :ti AND r.targetType = :st AND r.targetId = :si)');
        }),
        { st: dto.subjectType, si: subjectId, tt: dto.targetType, ti: targetId },
      )
      .getOne();
    if (dup) {
      return { message: 'Cet accès existe déjà', data: await this.view(dup) };
    }

    const rule = await this.ruleRepo.save(
      this.ruleRepo.create({
        ownerCompanyId,
        subjectType: dto.subjectType,
        subjectId,
        targetType: dto.targetType,
        targetId: targetId,
        expiresAt,
        note: dto.note?.trim() || null,
        createdById: actor.id,
      }),
    );
    return { message: 'Accès au chat donné', data: await this.view(rule) };
  }

  /** Règles créées par votre entreprise, ou qui concernent votre entreprise */
  async list(actor: Actor, q: ListChatAccessRulesQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const cid = actor.activeCompanyId ?? '__none__';
    const isAdmin = ADMIN_ROLES.includes(String(actor.role ?? ''));

    const qb = this.ruleRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.createdBy', 'cb')
      .leftJoinAndSelect('r.revokedBy', 'rb');
    if (!isAdmin || actor.activeCompanyId) {
      const branchIds = await this.companyBranchIds(cid);
      const userIds = await this.companyUserIds(cid);
      qb.andWhere(
        new Brackets((w) => {
          w.where('r.ownerCompanyId = :cid', { cid }).orWhere("(r.targetType = 'COMPANY' AND r.targetId = :cid)", { cid });
          if (branchIds.length) w.orWhere("(r.targetType = 'BRANCH' AND r.targetId IN (:...branchIds))", { branchIds });
          if (userIds.length) w.orWhere("(r.targetType = 'USER' AND r.targetId IN (:...userIds))", { userIds });
        }),
      );
    }
    if (q.activeOnly !== false) {
      qb.andWhere('r.revokedAt IS NULL').andWhere('(r.expiresAt IS NULL OR r.expiresAt > :now)', { now: new Date() });
    }
    if (q.type) qb.andWhere('(r.subjectType = :ty OR r.targetType = :ty)', { ty: q.type });
    if (q.userId) {
      const p = await this.profile(q.userId);
      qb.andWhere(
        new Brackets((w) => {
          for (const side of ['subject', 'target'] as const) {
            w.orWhere(`(r.${side}Type = 'USER' AND r.${side}Id = :fu)`, { fu: p.userId });
            if (p.branchIds.length) w.orWhere(`(r.${side}Type = 'BRANCH' AND r.${side}Id IN (:...fb))`, { fb: p.branchIds });
            if (p.companyIds.length) w.orWhere(`(r.${side}Type = 'COMPANY' AND r.${side}Id IN (:...fc))`, { fc: p.companyIds });
          }
        }),
      );
    }
    const [rows, total] = await qb.orderBy('r.createdAt', 'DESC').skip((page - 1) * limit).take(limit).getManyAndCount();
    const data = await this.views(rows, cid);
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async revoke(actor: Actor, id: string, dto: RevokeChatAccessRuleDto) {
    const r = await this.ruleRepo.findOne({ where: { id } });
    if (!r) throw new NotFoundException('Accès introuvable');
    const isAdmin = ADMIN_ROLES.includes(String(actor.role ?? ''));
    const cid = actor.activeCompanyId;
    // L'entreprise qui a donné l'accès, ou l'entreprise visée (elle peut refuser), peut le retirer
    const concerned =
      r.ownerCompanyId === cid ||
      (cid && (await this.partyCompanyIds(r.targetType, r.targetId)).includes(cid));
    if (!isAdmin && !concerned) throw new NotFoundException('Accès introuvable');
    if (r.revokedAt) throw new BadRequestException('Cet accès est déjà retiré');
    r.revokedAt = new Date();
    r.revokedById = actor.id;
    r.revokeNote = dto.note?.trim() || null;
    await this.ruleRepo.save(r);
    return { message: 'Accès retiré. Les discussions concernées passent en lecture seule.', data: await this.view(r) };
  }

  /** Listes pour choisir un collaborateur, une branche ou une entreprise */
  async options(actor: Actor, q: ChatAccessOptionsQueryDto) {
    const s = q.search?.trim() ? `%${q.search.trim()}%` : null;
    const companyId = q.companyId || actor.activeCompanyId;
    if (q.type === ChatAccessPartyType.COMPANY) {
      const qb = this.dataSource.getRepository(CompanyEntity).createQueryBuilder('c').select(['c.id', 'c.companyName', 'c.logo']);
      if (s) qb.where('c.companyName LIKE :s', { s });
      const rows = await qb.orderBy('c.companyName', 'ASC').take(50).getMany();
      return { data: rows.map((c) => ({ id: c.id, label: c.companyName ?? '', image: c.logo ?? null })) };
    }
    if (!companyId) throw new BadRequestException('Indiquez l\'entreprise');
    if (q.type === ChatAccessPartyType.BRANCH) {
      const rows: any[] = await this.dataSource.query(
        `SELECT b.id, b.name, b.company_id AS companyId, ci.name AS cityName
           FROM branches b LEFT JOIN cities ci ON ci.id = b.cityId
          WHERE b.company_id = ? AND b.deleted = 0 ${s ? 'AND b.name LIKE ?' : ''}
          ORDER BY b.name ASC LIMIT 100`,
        s ? [companyId, s] : [companyId],
      );
      return { data: rows.map((b) => ({ id: b.id, label: b.name, city: b.cityName ?? null, companyId: b.companyId ?? null })) };
    }
    // Collaborateurs de l'entreprise (user_has_company)
    const rows: any[] = await this.dataSource.query(
      `SELECT u.id, u.fullName, u.image, MIN(ru.name) AS roleName, MIN(b.id) AS branchId, MIN(b.name) AS branchName
         FROM user_has_company uhc
         JOIN users u ON u.id = uhc.userId
         LEFT JOIN role_user ru ON ru.id = uhc.roleId
         LEFT JOIN branches b ON b.id = uhc.branchId
        WHERE uhc.companyId = ? AND u.isActive = 1 AND u.deleted = 0 ${s ? 'AND (u.fullName LIKE ? OR u.phone LIKE ? OR u.email LIKE ?)' : ''}
        GROUP BY u.id, u.fullName, u.image
        ORDER BY u.fullName ASC LIMIT 100`,
      s ? [companyId, s, s, s] : [companyId],
    );
    return {
      data: rows.map((u) => ({
        id: u.id,
        label: u.fullName,
        role: u.roleName ?? null,
        branch: u.branchId ? { id: u.branchId, name: u.branchName } : null,
        image: u.image ?? null,
      })),
    };
  }

  /** Pour le collaborateur : peut-il écrire à cette personne ? */
  async check(actor: Actor, userId: string) {
    return { canChat: await this.canChat(actor.id, userId, actor.role) };
  }

  // ============================================================
  // 🔧 OUTILS
  // ============================================================

  private notFound(type: ChatAccessPartyType) {
    return new NotFoundException(type === ChatAccessPartyType.USER ? 'Collaborateur introuvable' : 'Branche introuvable');
  }

  private async assertPartyInCompany(type: ChatAccessPartyType, id: string, companyId: string) {
    if (type === ChatAccessPartyType.COMPANY) {
      if (id !== companyId) throw new ForbiddenException('Le premier côté doit être votre entreprise');
      return;
    }
    const ids = await this.partyCompanyIds(type, id);
    if (!ids.length) throw this.notFound(type);
    if (!ids.includes(companyId)) {
      throw new ForbiddenException(
        type === ChatAccessPartyType.USER
          ? 'Cette personne n\'est pas un collaborateur de votre entreprise'
          : 'Cette branche ne fait pas partie de votre entreprise',
      );
    }
  }

  private async assertPartyExists(type: ChatAccessPartyType, id: string) {
    if (type === ChatAccessPartyType.COMPANY) {
      const n = await this.dataSource.getRepository(CompanyEntity).count({ where: { id } });
      if (!n) throw new NotFoundException('Entreprise introuvable');
      return;
    }
    const ids = await this.partyCompanyIds(type, id);
    if (!ids.length) throw this.notFound(type);
  }

  /** Entreprises auxquelles appartient un côté */
  private async partyCompanyIds(type: ChatAccessPartyType, id: string): Promise<string[]> {
    if (type === ChatAccessPartyType.COMPANY) return [id];
    if (type === ChatAccessPartyType.BRANCH) {
      const rows: any[] = await this.dataSource.query('SELECT company_id AS companyId FROM branches WHERE id = ? AND deleted = 0', [id]);
      return rows[0]?.companyId ? [String(rows[0].companyId)] : [];
    }
    const rows: any[] = await this.dataSource.query(
      `SELECT DISTINCT uhc.companyId FROM user_has_company uhc JOIN users u ON u.id = uhc.userId
        WHERE uhc.userId = ? AND u.isActive = 1 AND u.deleted = 0`,
      [id],
    );
    return rows.map((r) => String(r.companyId)).filter(Boolean);
  }

  private async companyBranchIds(companyId: string) {
    const rows: any[] = await this.dataSource.query('SELECT id FROM branches WHERE company_id = ? AND deleted = 0', [companyId]);
    return rows.map((r) => String(r.id));
  }

  private async companyUserIds(companyId: string) {
    const rows: any[] = await this.dataSource.query('SELECT DISTINCT userId FROM user_has_company WHERE companyId = ? AND userId IS NOT NULL', [companyId]);
    return rows.map((r) => String(r.userId));
  }

  private async views(rows: ChatAccessRuleEntity[], myCompanyId?: string) {
    const ids = { USER: new Set<string>(), BRANCH: new Set<string>(), COMPANY: new Set<string>() };
    for (const r of rows) {
      ids[r.subjectType]?.add(r.subjectId);
      ids[r.targetType]?.add(r.targetId);
      ids.COMPANY.add(r.ownerCompanyId);
    }
    const [users, branches, comps]: [UserEntity[], any[], CompanyEntity[]] = await Promise.all([
      ids.USER.size ? this.userRepo.find({ where: { id: In([...ids.USER]) }, select: ['id', 'fullName', 'image'] }) : [],
      ids.BRANCH.size ? this.dataSource.query('SELECT id, name FROM branches WHERE id IN (?)', [[...ids.BRANCH]]) : [],
      ids.COMPANY.size
        ? this.dataSource.getRepository(CompanyEntity).find({ where: { id: In([...ids.COMPANY]) }, select: ['id', 'companyName', 'logo'] })
        : [],
    ]);
    const label = (type: ChatAccessPartyType, id: string) => {
      if (type === ChatAccessPartyType.USER) return users.find((u) => u.id === id)?.fullName ?? null;
      if (type === ChatAccessPartyType.BRANCH) return branches.find((b) => String(b.id) === id)?.name ?? null;
      return comps.find((c) => c.id === id)?.companyName ?? null;
    };
    const now = new Date();
    return rows.map((r) => ({
      id: r.id,
      ownerCompany: { id: r.ownerCompanyId, name: label(ChatAccessPartyType.COMPANY, r.ownerCompanyId) },
      createdByMyCompany: !!myCompanyId && r.ownerCompanyId === myCompanyId,
      subject: { type: r.subjectType, id: r.subjectId, label: label(r.subjectType, r.subjectId) },
      target: { type: r.targetType, id: r.targetId, label: label(r.targetType, r.targetId) },
      expiresAt: r.expiresAt ?? null,
      note: r.note ?? null,
      active: !r.revokedAt && (!r.expiresAt || r.expiresAt > now),
      createdBy: r.createdBy ? { id: r.createdBy.id, fullName: r.createdBy.fullName } : null,
      createdAt: r.createdAt,
      revokedAt: r.revokedAt ?? null,
      revokedBy: r.revokedBy ? { id: r.revokedBy.id, fullName: r.revokedBy.fullName } : null,
      revokeNote: r.revokeNote ?? null,
    }));
  }

  private async view(r: ChatAccessRuleEntity) {
    return (await this.views([r]))[0];
  }
}
