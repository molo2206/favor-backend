// src/backOffice/chat/services/chat-access.service.ts
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, Repository } from 'typeorm';
import { ChatAccessRuleEntity } from '../entities/chat-access-rule.entity';
import { ChatAccessPartyType } from '../enums/chat.enums';
import { EmployeeEntity } from 'src/backOffice/hr/employees/entities/employee.entity';
import { DepartmentEntity } from 'src/backOffice/hr/departments/entities/department.entity';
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
const INACTIVE_EMPLOYEE = ['TERMINATED', 'RETIRED'];

type Actor = { id: string; role?: any; activeCompanyId?: string; fullName?: string };

/** Ce qu'un utilisateur « est » pour les règles : lui-même, ses services, ses entreprises */
export interface ChatAccessProfile {
  userId: string;
  isAdmin: boolean;
  departmentIds: string[];
  companyIds: string[];
}

/** Ce avec quoi un utilisateur peut discuter */
export interface ChatContactScope {
  all: boolean;
  userIds: string[];
  departmentIds: string[];
  companyIds: string[];
}

@Injectable()
export class ChatAccessService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ChatAccessRuleEntity)
    private readonly ruleRepo: Repository<ChatAccessRuleEntity>,
    @InjectRepository(EmployeeEntity)
    private readonly employeeRepo: Repository<EmployeeEntity>,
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
    const emps = await this.employeeRepo
      .createQueryBuilder('e')
      .select(['e.id', 'e.companyId', 'e.departmentId', 'e.status'])
      .where('e.userId = :u', { u: userId })
      .andWhere('e.status NOT IN (:...x)', { x: INACTIVE_EMPLOYEE })
      .getMany();
    return {
      userId,
      isAdmin: ADMIN_ROLES.includes(String(r ?? '')),
      departmentIds: [...new Set(emps.map((e) => e.departmentId).filter(Boolean) as string[])],
      companyIds: [...new Set(emps.map((e) => e.companyId).filter(Boolean) as string[])],
    };
  }

  private matches(type: ChatAccessPartyType, id: string, p: ChatAccessProfile) {
    if (type === ChatAccessPartyType.USER) return id === p.userId;
    if (type === ChatAccessPartyType.DEPARTMENT) return p.departmentIds.includes(id);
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
            if (p.departmentIds.length) {
              w.orWhere(`(r.${side}Type = 'DEPARTMENT' AND r.${side}Id IN (:...dids))`, { dids: p.departmentIds });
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
    const a = await this.profile(aId, aRole);
    if (a.isAdmin) return true;
    const b = await this.profile(bId);
    if (b.isAdmin) return true;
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
    if (me.isAdmin) return;
    const others = [...new Set(userIds.filter((id) => id && id !== actor.id))];
    if (!others.length) return;
    const rules = await this.rulesFor(me);
    const refused: string[] = [];
    for (const id of others) {
      const p = await this.profile(id);
      if (p.isAdmin) continue;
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
        `Vous n'avez pas accès au chat avec : ${names}. Demandez l'accès au service qui gère le chat.`,
      );
    }
  }

  /** Contacts visibles : ce que les règles valides autorisent */
  async contactScope(actor: Actor): Promise<ChatContactScope> {
    const me = await this.profile(actor.id, actor.role);
    if (me.isAdmin) return { all: true, userIds: [], departmentIds: [], companyIds: [] };
    const rules = await this.rulesFor(me);
    const scope: ChatContactScope = { all: false, userIds: [], departmentIds: [], companyIds: [] };
    const add = (type: ChatAccessPartyType, id: string) => {
      if (type === ChatAccessPartyType.USER) scope.userIds.push(id);
      else if (type === ChatAccessPartyType.DEPARTMENT) scope.departmentIds.push(id);
      else if (type === ChatAccessPartyType.COMPANY) scope.companyIds.push(id);
    };
    for (const r of rules) {
      if (this.matches(r.subjectType, r.subjectId, me)) add(r.targetType, r.targetId);
      if (this.matches(r.targetType, r.targetId, me)) add(r.subjectType, r.subjectId);
    }
    scope.userIds = [...new Set(scope.userIds)];
    scope.departmentIds = [...new Set(scope.departmentIds)];
    scope.companyIds = [...new Set(scope.companyIds)];
    return scope;
  }

  // ============================================================
  // 🛠️ GESTION DES RÈGLES (ressource CHAT_ACCESS)
  // ============================================================

  /** Un agent (ou service / entreprise) avec un ou plusieurs autres en une fois */
  async create(actor: Actor, dto: CreateChatAccessRuleDto) {
    const targets = [...new Set([...(dto.targetIds ?? []), ...(dto.targetId ? [dto.targetId] : [])])];
    if (!targets.length) throw new BadRequestException('Choisissez au moins une personne, un service ou une entreprise');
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
    if (!subjectId) throw new BadRequestException('Choisissez l\'employé ou le service de votre entreprise');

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
      const deptIds = await this.companyDepartmentIds(cid);
      const userIds = await this.companyUserIds(cid);
      qb.andWhere(
        new Brackets((w) => {
          w.where('r.ownerCompanyId = :cid', { cid }).orWhere("(r.targetType = 'COMPANY' AND r.targetId = :cid)", { cid });
          if (deptIds.length) w.orWhere("(r.targetType = 'DEPARTMENT' AND r.targetId IN (:...deptIds))", { deptIds });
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
            if (p.departmentIds.length) w.orWhere(`(r.${side}Type = 'DEPARTMENT' AND r.${side}Id IN (:...fd))`, { fd: p.departmentIds });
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

  /** Listes pour choisir un employé, un service ou une entreprise */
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
    if (q.type === ChatAccessPartyType.DEPARTMENT) {
      const qb = this.dataSource
        .getRepository(DepartmentEntity)
        .createQueryBuilder('d')
        .select(['d.id', 'd.name', 'd.companyId'])
        .where('d.companyId = :c', { c: companyId });
      if (s) qb.andWhere('d.name LIKE :s', { s });
      const rows = await qb.orderBy('d.name', 'ASC').take(100).getMany();
      return { data: rows.map((d) => ({ id: d.id, label: d.name, companyId: d.companyId ?? null })) };
    }
    const qb = this.employeeRepo
      .createQueryBuilder('e')
      .innerJoin('e.user', 'u')
      .leftJoin('e.department', 'd')
      .select(['e.id', 'e.userId', 'e.fullName', 'e.position', 'e.image', 'u.id', 'u.fullName', 'u.image', 'd.id', 'd.name'])
      .where('e.companyId = :c', { c: companyId })
      .andWhere('e.userId IS NOT NULL')
      .andWhere('e.status NOT IN (:...x)', { x: INACTIVE_EMPLOYEE });
    if (s) qb.andWhere(new Brackets((w) => w.where('e.fullName LIKE :s', { s }).orWhere('u.fullName LIKE :s', { s }).orWhere('e.position LIKE :s', { s })));
    const rows = await qb.orderBy('e.fullName', 'ASC').take(100).getMany();
    const seen = new Set<string>();
    return {
      data: rows
        .filter((e) => e.userId && !seen.has(e.userId) && seen.add(e.userId))
        .map((e) => ({
          id: e.userId,
          label: e.user?.fullName || e.fullName,
          position: e.position ?? null,
          department: e.department ? { id: e.department.id, name: e.department.name } : null,
          image: e.user?.image || e.image || null,
        })),
    };
  }

  /** Pour l'employé : peut-il écrire à cette personne ? */
  async check(actor: Actor, userId: string) {
    return { canChat: await this.canChat(actor.id, userId, actor.role) };
  }

  // ============================================================
  // 🔧 OUTILS
  // ============================================================

  private async assertPartyInCompany(type: ChatAccessPartyType, id: string, companyId: string) {
    if (type === ChatAccessPartyType.COMPANY) {
      if (id !== companyId) throw new ForbiddenException('Le premier côté doit être votre entreprise');
      return;
    }
    const ids = await this.partyCompanyIds(type, id);
    if (!ids.length) throw new NotFoundException(type === ChatAccessPartyType.USER ? 'Employé introuvable' : 'Service introuvable');
    if (!ids.includes(companyId)) {
      throw new ForbiddenException(
        type === ChatAccessPartyType.USER
          ? 'Cet employé ne fait pas partie de votre entreprise'
          : 'Ce service ne fait pas partie de votre entreprise',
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
    if (!ids.length) throw new NotFoundException(type === ChatAccessPartyType.USER ? 'Employé introuvable' : 'Service introuvable');
  }

  /** Entreprises auxquelles appartient un côté */
  private async partyCompanyIds(type: ChatAccessPartyType, id: string): Promise<string[]> {
    if (type === ChatAccessPartyType.COMPANY) return [id];
    if (type === ChatAccessPartyType.DEPARTMENT) {
      const d = await this.dataSource.getRepository(DepartmentEntity).findOne({ where: { id }, select: ['id', 'companyId'] });
      return d?.companyId ? [d.companyId] : [];
    }
    const emps = await this.employeeRepo
      .createQueryBuilder('e')
      .select(['e.id', 'e.companyId'])
      .where('e.userId = :u', { u: id })
      .andWhere('e.status NOT IN (:...x)', { x: INACTIVE_EMPLOYEE })
      .getMany();
    return [...new Set(emps.map((e) => e.companyId).filter(Boolean) as string[])];
  }

  private async companyDepartmentIds(companyId: string) {
    const rows = await this.dataSource.getRepository(DepartmentEntity).find({ where: { companyId }, select: ['id'] });
    return rows.map((r) => r.id);
  }

  private async companyUserIds(companyId: string) {
    const rows = await this.employeeRepo
      .createQueryBuilder('e')
      .select(['e.id', 'e.userId'])
      .where('e.companyId = :c AND e.userId IS NOT NULL', { c: companyId })
      .getMany();
    return [...new Set(rows.map((r) => r.userId!))];
  }

  private async views(rows: ChatAccessRuleEntity[], myCompanyId?: string) {
    const ids = { USER: new Set<string>(), DEPARTMENT: new Set<string>(), COMPANY: new Set<string>() };
    for (const r of rows) {
      ids[r.subjectType]?.add(r.subjectId);
      ids[r.targetType]?.add(r.targetId);
      ids.COMPANY.add(r.ownerCompanyId);
    }
    const [users, depts, comps]: [UserEntity[], DepartmentEntity[], CompanyEntity[]] = await Promise.all([
      ids.USER.size ? this.userRepo.find({ where: { id: In([...ids.USER]) }, select: ['id', 'fullName', 'image'] }) : [],
      ids.DEPARTMENT.size
        ? this.dataSource.getRepository(DepartmentEntity).find({ where: { id: In([...ids.DEPARTMENT]) }, select: ['id', 'name', 'companyId'] })
        : [],
      ids.COMPANY.size
        ? this.dataSource.getRepository(CompanyEntity).find({ where: { id: In([...ids.COMPANY]) }, select: ['id', 'companyName', 'logo'] })
        : [],
    ]);
    const label = (type: ChatAccessPartyType, id: string) => {
      if (type === ChatAccessPartyType.USER) return users.find((u) => u.id === id)?.fullName ?? null;
      if (type === ChatAccessPartyType.DEPARTMENT) return depts.find((d) => d.id === id)?.name ?? null;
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
