import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { LtaEntity } from 'src/shipment/Lta/entity/lta.entity';
import { ServiceClientContact } from './entities/service-client-contact.entity';
import { ServiceClientObjective } from './entities/service-client-objective.entity';
import { ContactRefType } from './enums/contact-ref-type.enum';
import { ObjectivePeriodicity } from './enums/objective-periodicity.enum';
import { ContactStatusDto, MarkContactedDto, ObjectiveHistoryQueryDto, UpsertObjectiveDto } from './dto/contacts.dto';
import { ServiceClientContactLog } from './entities/service-client-contact-log.entity';
import { ObjectiveStatus } from './enums/objective-status.enum';
import { ContactLogAction } from './enums/contact-log-action.enum';
import { UserRole } from 'src/users/enum/user-role-enum';

/** Utilisateur connecté (id + rôle suffisent ici) */
type Actor = { id: string; role?: string | null };

@Injectable()
export class ServiceClientContactsService {
  constructor(
    @InjectRepository(ServiceClientContact)
    private readonly contactRepo: Repository<ServiceClientContact>,
    @InjectRepository(ServiceClientObjective)
    private readonly objectiveRepo: Repository<ServiceClientObjective>,
    @InjectRepository(LtaEntity)
    private readonly ltaRepo: Repository<LtaEntity>,
    @InjectRepository(ServiceClientContactLog)
    private readonly logRepo: Repository<ServiceClientContactLog>,
  ) {}

  // ============================================================
  // PÉRIODE (clé dynamique selon la périodicité de l'objectif)
  // ============================================================
  /** Date du jour (année, mois, jour) à l'heure locale du service client (.env SERVICE_CLIENT_TZ, défaut Africa/Lubumbashi) */
  private localParts(d = new Date()): { y: number; m: number; day: number } {
    const tz = process.env.SERVICE_CLIENT_TZ || 'Africa/Lubumbashi';
    try {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
      return { y: get('year'), m: get('month'), day: get('day') };
    } catch {
      return { y: d.getFullYear(), m: d.getMonth() + 1, day: d.getDate() };
    }
  }

  private periodKey(periodicity: ObjectivePeriodicity, d = new Date()): string {
    const { y, m: mo, day } = this.localParts(d);
    const m = String(mo).padStart(2, '0');
    if (periodicity === ObjectivePeriodicity.DAILY) return `${y}-${m}-${String(day).padStart(2, '0')}`;
    if (periodicity === ObjectivePeriodicity.MONTHLY) return `${y}-${m}`;
    if (periodicity === ObjectivePeriodicity.WEEKLY) {
      const date = new Date(Date.UTC(y, mo - 1, day));
      const dayNum = (date.getUTCDay() + 6) % 7; // lundi = 0
      date.setUTCDate(date.getUTCDate() - dayNum + 3); // jeudi de la semaine ISO
      const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
      const week = 1 + Math.round(((date.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
      return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
    }
    return 'ALL'; // ONCE
  }

  private today(): string {
    const { y, m, day } = this.localParts();
    return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // ============================================================
  // 👤 RESPONSABLE DE L'OBJECTIF
  // ============================================================
  private isSuper(user?: Actor | null): boolean {
    return user?.role === UserRole.SUPER_ADMIN;
  }

  /** Seuls le responsable de l'objectif et un SUPER_ADMIN y ont accès */
  private assertOwner(obj: ServiceClientObjective, user: Actor) {
    if (this.isSuper(user)) return;
    const owner = obj.ownerId || obj.createdById;
    if (!owner || owner !== user.id) {
      throw new ForbiddenException("Cet objectif appartient à un autre utilisateur : seul son responsable (ou un SUPER_ADMIN) peut y accéder.");
    }
  }

  /** Un objectif conclu ou annulé est en lecture seule */
  private assertOpen(obj: ServiceClientObjective) {
    if (obj.status && obj.status !== ObjectiveStatus.IN_PROGRESS) {
      throw new BadRequestException(
        obj.status === ObjectiveStatus.COMPLETED
          ? 'Objectif conclu : il est en lecture seule (rouvrez-le pour le modifier).'
          : 'Objectif annulé : il est en lecture seule (rouvrez-le pour le modifier).',
      );
    }
  }

  private async loadObjective(id: string): Promise<ServiceClientObjective> {
    const obj = await this.objectiveRepo.findOne({ where: { id } });
    if (!obj) throw new NotFoundException('Objectif introuvable.');
    return obj;
  }

  /** Noms des utilisateurs (responsables, agents, clients) */
  private async userNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter(Boolean) as string[])];
    if (!list.length) return new Map();
    const rows = await this.objectiveRepo.manager.query(
      `SELECT id, fullName FROM users WHERE id IN (${list.map(() => '?').join(',')})`,
      list,
    );
    return new Map(rows.map((r: any) => [String(r.id), r.fullName]));
  }

  /** Ajoute le nom du responsable et le signal « à conclure » (date de fin passée, objectif encore en cours) */
  private async decorate<T extends ServiceClientObjective>(objs: T[]) {
    const names = await this.userNames(objs.flatMap((o) => [o.ownerId || o.createdById, o.completedById]));
    const today = this.today();
    return objs.map((o) => {
      const ownerId = o.ownerId || o.createdById || null;
      const end = o.endDate ? String(o.endDate).slice(0, 10) : null;
      return {
        ...o,
        ownerId,
        ownerName: ownerId ? names.get(ownerId) ?? null : null,
        completedByName: o.completedById ? names.get(o.completedById) ?? null : null,
        toConclude: (o.status ?? ObjectiveStatus.IN_PROGRESS) === ObjectiveStatus.IN_PROGRESS && !!end && end < today,
      };
    });
  }

  // ============================================================
  // OBJECTIFS (critères + périodicité + cible)
  // ============================================================
  async createObjective(dto: UpsertObjectiveDto, user: Actor) {
    // Chacun est responsable de ses objectifs ; seul un SUPER_ADMIN peut en créer pour quelqu'un d'autre
    const ownerId = this.isSuper(user) && dto.ownerId ? dto.ownerId : user.id;
    this.checkDates(dto.startDate, dto.endDate);
    const obj = this.objectiveRepo.create({
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      filters: dto.filters ?? null,
      periodicity: dto.periodicity ?? ObjectivePeriodicity.WEEKLY,
      targetCount: dto.targetCount ?? 0,
      isActive: dto.isActive ?? true,
      startDate: dto.startDate ? dto.startDate.slice(0, 10) : null,
      endDate: dto.endDate ? dto.endDate.slice(0, 10) : null,
      status: ObjectiveStatus.IN_PROGRESS,
      createdById: user.id,
      ownerId,
    });
    const saved = await this.objectiveRepo.save(obj);
    return (await this.decorate([saved]))[0];
  }

  private checkDates(start?: string | null, end?: string | null) {
    if (start && end && end.slice(0, 10) < start.slice(0, 10)) {
      throw new BadRequestException('La date de fin doit être après la date de début.');
    }
  }

  async updateObjective(id: string, dto: UpsertObjectiveDto, user: Actor) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    this.assertOpen(obj);
    if (dto.name !== undefined) obj.name = dto.name.trim();
    if (dto.description !== undefined) obj.description = dto.description?.trim() || null;
    if (dto.filters !== undefined) obj.filters = dto.filters;
    if (dto.periodicity !== undefined) obj.periodicity = dto.periodicity;
    if (dto.targetCount !== undefined) obj.targetCount = dto.targetCount;
    if (dto.isActive !== undefined) obj.isActive = dto.isActive;
    if (dto.startDate !== undefined) obj.startDate = dto.startDate ? dto.startDate.slice(0, 10) : null;
    if (dto.endDate !== undefined) obj.endDate = dto.endDate ? dto.endDate.slice(0, 10) : null;
    this.checkDates(obj.startDate, obj.endDate);
    if (dto.ownerId !== undefined && dto.ownerId !== (obj.ownerId || obj.createdById)) {
      if (!this.isSuper(user)) throw new ForbiddenException('Seul un SUPER_ADMIN peut changer le responsable d\'un objectif.');
      obj.ownerId = dto.ownerId;
    }
    if (!obj.ownerId) obj.ownerId = obj.createdById ?? user.id;
    const saved = await this.objectiveRepo.save(obj);
    return (await this.decorate([saved]))[0];
  }

  /**
   * Liste des objectifs.
   * - utilisateur : SES objectifs uniquement ;
   * - SUPER_ADMIN : tous (filtre ownerId possible).
   */
  async listObjectives(user: Actor, opts: { onlyActive?: boolean; status?: string; ownerId?: string; mine?: boolean } = {}) {
    const qb = this.objectiveRepo.createQueryBuilder('o');
    if (!this.isSuper(user) || opts.mine) {
      qb.andWhere('(o.ownerId = :me OR (o.ownerId IS NULL AND o.createdById = :me))', { me: user.id });
    } else if (opts.ownerId) {
      qb.andWhere('(o.ownerId = :owner OR (o.ownerId IS NULL AND o.createdById = :owner))', { owner: opts.ownerId });
    }
    if (opts.onlyActive) qb.andWhere('o.isActive = 1');
    const statuses = String(opts.status || '')
      .split(',')
      .map((x) => x.trim().toUpperCase())
      .filter((x) => (Object.values(ObjectiveStatus) as string[]).includes(x));
    if (statuses.length) qb.andWhere('o.status IN (:...st)', { st: statuses });
    qb.orderBy("CASE WHEN o.status = 'IN_PROGRESS' THEN 0 ELSE 1 END", 'ASC').addOrderBy('o.createdAt', 'DESC');
    return this.decorate(await qb.getMany());
  }

  async getObjective(id: string, user: Actor) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    return (await this.decorate([obj]))[0];
  }

  async deleteObjective(id: string, user: Actor) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    await this.objectiveRepo.delete({ id });
    return { message: 'Objectif supprimé.' };
  }

  /**
   * Avancement d'un objectif pour la PÉRIODE EN COURS : nb de clients contactés vs cible.
   * La liste des clients elle-même vient de by-destination (filtres de l'objectif) côté appelant.
   */
  async objectiveProgress(id: string, user: Actor) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    const periodKey = this.periodKey(obj.periodicity);
    const contacted = await this.contactRepo
      .createQueryBuilder('c')
      .where('c.objectiveId = :id AND c.periodKey = :pk AND c.contacted = 1', { id, pk: periodKey })
      .getCount();
    return {
      objective: (await this.decorate([obj]))[0],
      periodKey,
      filters: obj.filters ?? {},
      target: obj.targetCount || 0,
      contacted,
      remaining: obj.targetCount ? Math.max(0, obj.targetCount - contacted) : null,
      progressPercent: obj.targetCount ? Math.min(100, Math.round((contacted / obj.targetCount) * 100)) : null,
    };
  }

  // ============================================================
  // ✅ CONCLURE / ANNULER / ROUVRIR (responsable ou SUPER_ADMIN)
  // ============================================================
  /** Bilan par période : clients contactés (état) + actions du journal */
  private async periodsOf(obj: ServiceClientObjective) {
    const [states, logs] = await Promise.all([
      this.contactRepo.manager.query(
        `SELECT periodKey, SUM(contacted = 1) AS contacted, COUNT(DISTINCT CASE WHEN contacted = 1 THEN clientUserId END) AS clients,
                MIN(contactedAt) AS firstAt, MAX(contactedAt) AS lastAt
           FROM service_client_contacts WHERE objectiveId = ? GROUP BY periodKey`,
        [obj.id],
      ),
      this.logRepo.manager.query(
        `SELECT periodKey, COUNT(*) AS actions, SUM(action = 'CONTACTED') AS contacts, COUNT(DISTINCT agentId) AS agents
           FROM service_client_contact_logs WHERE objectiveId = ? GROUP BY periodKey`,
        [obj.id],
      ),
    ]);
    const logMap = new Map(logs.map((l: any) => [String(l.periodKey), l]));
    const target = obj.targetCount || 0;
    const current = this.periodKey(obj.periodicity);
    const keys = [...new Set([...states.map((s: any) => String(s.periodKey)), ...logs.map((l: any) => String(l.periodKey))])].sort().reverse();
    return keys.map((k) => {
      const st: any = states.find((x: any) => String(x.periodKey) === k) || {};
      const lg: any = logMap.get(k) || {};
      const contacted = Number(st.contacted || 0);
      return {
        periodKey: k,
        current: k === current,
        contacted,
        target,
        reached: target ? contacted >= target : null,
        progressPercent: target ? Math.min(100, Math.round((contacted / target) * 100)) : null,
        contactActions: Number(lg.contacts || 0),
        actions: Number(lg.actions || 0),
        agents: Number(lg.agents || 0),
        firstAt: st.firstAt ?? null,
        lastAt: st.lastAt ?? null,
      };
    });
  }

  async objectivePeriods(id: string, user: Actor) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    return { objective: (await this.decorate([obj]))[0], periods: await this.periodsOf(obj) };
  }

  async completeObjective(id: string, user: Actor, note?: string) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    if (obj.status === ObjectiveStatus.COMPLETED) throw new BadRequestException('Cet objectif est déjà conclu.');
    const periods = await this.periodsOf(obj);
    const totals = await this.contactRepo.manager.query(
      `SELECT COUNT(DISTINCT clientUserId) AS clients FROM service_client_contacts WHERE objectiveId = ? AND contacted = 1`,
      [obj.id],
    );
    const actions = await this.logRepo.count({ where: { objectiveId: obj.id, action: ContactLogAction.CONTACTED } });
    obj.status = ObjectiveStatus.COMPLETED;
    obj.completedAt = new Date();
    obj.completedById = user.id;
    obj.completionNote = note?.trim() || null;
    obj.completionSummary = {
      periodicity: obj.periodicity,
      target: obj.targetCount || 0,
      periods: periods.length,
      periodsReached: periods.filter((p) => p.reached).length,
      clientsContacted: Number(totals[0]?.clients || 0),
      contactActions: actions,
      byPeriod: periods.map((p) => ({ periodKey: p.periodKey, contacted: p.contacted, reached: p.reached })),
      concludedBy: this.isSuper(user) && user.id !== (obj.ownerId || obj.createdById) ? 'SUPER_ADMIN' : 'OWNER',
    };
    if (!obj.ownerId) obj.ownerId = obj.createdById ?? null;
    const saved = await this.objectiveRepo.save(obj);
    return { message: 'Objectif conclu.', data: (await this.decorate([saved]))[0] };
  }

  async cancelObjective(id: string, user: Actor, note?: string) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    this.assertOpen(obj);
    obj.status = ObjectiveStatus.CANCELLED;
    obj.completedAt = new Date();
    obj.completedById = user.id;
    obj.completionNote = note?.trim() || null;
    const saved = await this.objectiveRepo.save(obj);
    return { message: 'Objectif annulé.', data: (await this.decorate([saved]))[0] };
  }

  async reopenObjective(id: string, user: Actor) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    if (obj.status === ObjectiveStatus.IN_PROGRESS) throw new BadRequestException('Cet objectif est déjà en cours.');
    obj.status = ObjectiveStatus.IN_PROGRESS;
    obj.completedAt = null;
    obj.completedById = null;
    obj.completionNote = null;
    obj.completionSummary = null;
    const saved = await this.objectiveRepo.save(obj);
    return { message: 'Objectif rouvert.', data: (await this.decorate([saved]))[0] };
  }

  /** 📜 Historique d'un objectif : toutes les actions, toutes périodes confondues */
  async objectiveHistory(id: string, user: Actor, q: ObjectiveHistoryQueryDto) {
    const obj = await this.loadObjective(id);
    this.assertOwner(obj, user);
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
    const qb = this.logRepo.createQueryBuilder('l').where('l.objectiveId = :id', { id });
    if (q.periodKey) qb.andWhere('l.periodKey = :pk', { pk: q.periodKey });
    if (q.clientUserId) qb.andWhere('l.clientUserId = :cu', { cu: q.clientUserId });
    if (q.agentId) qb.andWhere('l.agentId = :ag', { ag: q.agentId });
    if (q.from) qb.andWhere('l.createdAt >= :from', { from: new Date(q.from) });
    if (q.to) qb.andWhere('l.createdAt <= :to', { to: new Date(q.to.length <= 10 ? `${q.to}T23:59:59.999` : q.to) });
    qb.orderBy('l.createdAt', 'DESC').skip((page - 1) * limit).take(limit);
    const [rows, total] = await qb.getManyAndCount();
    const names = await this.userNames(rows.flatMap((r) => [r.agentId, r.clientUserId]));
    const data = rows.map((r) => ({ ...r, agentName: names.get(r.agentId) ?? null, clientName: names.get(r.clientUserId) ?? null }));
    return { objective: { id: obj.id, name: obj.name, status: obj.status }, data, total, page, limit };
  }

  // ============================================================
  // DISPONIBILISATION D'UNE LTA AU SERVICE CLIENT
  // ============================================================
  async releaseLta(ltaId: string, agentId: string, release = true, companyId?: string) {
    const lta = await this.ltaRepo.findOne({ where: { id: ltaId } });
    if (!lta) throw new NotFoundException('LTA introuvable.');
    // ✅ Pour disponibiliser, l'entreprise cible est obligatoire
    if (release && !companyId) {
      throw new BadRequestException("Précisez l'entreprise (companyId) à laquelle disponibiliser la LTA.");
    }
    lta.availableToServiceClient = release;
    lta.releasedToServiceClientById = release ? agentId : null;
    lta.releasedToServiceClientAt = release ? new Date() : null;
    lta.releasedToServiceClientCompanyId = release ? (companyId as string) : null;
    await this.ltaRepo.save(lta);
    return {
      message: release ? 'LTA disponibilisée au service client.' : 'LTA retirée du service client.',
      data: {
        id: lta.id,
        ltaNumber: lta.ltaNumber,
        availableToServiceClient: lta.availableToServiceClient,
        releasedToServiceClientCompanyId: lta.releasedToServiceClientCompanyId,
      },
    };
  }

  /**
   * Branche de l'utilisateur : est-elle la PRINCIPALE (voit tout) et quelle est sa VILLE ?
   * (on compare la ville de la branche à la destination des LTA/shipments)
   */
  private async resolveBranchCity(branchId?: string): Promise<{ isMain: boolean; cityName: string | null }> {
    if (!branchId) return { isMain: false, cityName: null };
    const rows = await this.ltaRepo.manager.query(
      'SELECT b.isMain AS isMain, c.name AS cityName FROM branches b LEFT JOIN cities c ON c.id = b.cityId WHERE b.id = ? LIMIT 1',
      [branchId],
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    return { isMain: !!(row && Number(row.isMain)), cityName: row?.cityName ?? null };
  }

  async availableLtas(query: { companyId?: string; branchId?: string; destination?: string; country?: string; search?: string; page?: number; limit?: number }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 20));
    const qb = this.ltaRepo.createQueryBuilder('lta').where('lta.availableToServiceClient = 1');
    // ✅ Une entreprise voit les LTA qui LUI ont été disponibilisées
    //    OU dont elle est l'ÉMETTRICE (Issued_byId) : la disponibilisation vaut aussi pour l'émetteur.
    if (query.companyId) {
      qb.andWhere(
        '(lta.releasedToServiceClientCompanyId = :cid OR lta.Issued_byId = :cid)',
        { cid: query.companyId },
      );
    }

    // ✅ Filtrage par VILLE DE LA BRANCHE : l'utilisateur d'une branche normale ne voit que les LTA
    //    dont AU MOINS UN shipment a pour DESTINATION (shippingTo) la ville de SA branche.
    //    Branche PRINCIPALE (isMain) → voit TOUT.
    if (query.branchId) {
      const { isMain, cityName } = await this.resolveBranchCity(query.branchId);
      if (!isMain && cityName) {
        qb.andWhere(
          `EXISTS (
             SELECT 1 FROM lta_shipments ls
             JOIN shipments sh ON sh.id = ls.shipmentId
             WHERE ls.ltaId = lta.id AND sh.shippingTo LIKE :bcity
           )`,
          { bcity: `%${cityName}%` },
        );
      }
    }

    if (query.destination) qb.andWhere('lta.destination LIKE :d', { d: `%${query.destination}%` });
    if (query.country) qb.andWhere('lta.destination LIKE :c', { c: `%${query.country}%` });
    if (query.search) qb.andWhere('lta.ltaNumber LIKE :s', { s: `%${query.search}%` });
    qb.orderBy('lta.releasedToServiceClientAt', 'DESC').skip((page - 1) * limit).take(limit);
    const [data, total] = await qb.getManyAndCount();
    return { data, total, page, limit };
  }

  // ============================================================
  // SUIVI DES CONTACTS
  // ============================================================
  private norm(refType?: ContactRefType, refId?: string) {
    return { refType: refType ?? ContactRefType.GENERAL, refId: (refId ?? '').trim() };
  }

  /** Clé de période courante d'un objectif (ou '' si pas d'objectif) */
  private async resolvePeriod(objectiveId?: string): Promise<{ objectiveId: string; periodKey: string }> {
    const oid = (objectiveId ?? '').trim();
    if (!oid) return { objectiveId: '', periodKey: '' };
    const obj = await this.objectiveRepo.findOne({ where: { id: oid } });
    if (!obj) return { objectiveId: oid, periodKey: '' };
    return { objectiveId: oid, periodKey: this.periodKey(obj.periodicity) };
  }

  /** Cocher / décocher un client « contacté » + note. Scope : (client, type, réf, objectif, période). */
  async markContacted(dto: MarkContactedDto, user: Actor) {
    const { refType, refId } = this.norm(dto.refType, dto.refId);
    const { objectiveId, periodKey } = await this.resolvePeriod(dto.objectiveId);
    if (objectiveId) {
      // 👤 Seul le responsable de l'objectif (ou un SUPER_ADMIN) y coche des contacts, et seulement s'il est en cours
      const obj = await this.loadObjective(objectiveId);
      this.assertOwner(obj, user);
      this.assertOpen(obj);
    }
    let row = await this.contactRepo.findOne({ where: { clientUserId: dto.clientUserId, refType, refId, objectiveId, periodKey } });
    const wasContacted = row ? !!row.contacted : false;
    if (!row) row = this.contactRepo.create({ clientUserId: dto.clientUserId, refType, refId, objectiveId, periodKey });
    row.contacted = dto.contacted ?? true;
    if (dto.note !== undefined) row.note = dto.note?.trim() || null;
    row.contactedById = user.id;
    row.contactedAt = new Date();
    const saved = await this.contactRepo.save(row);

    // 📜 Journal : chaque action est conservée (l'état ci-dessus, lui, est remplacé)
    const action = saved.contacted
      ? (wasContacted && dto.contacted === undefined && dto.note !== undefined ? ContactLogAction.NOTE : ContactLogAction.CONTACTED)
      : ContactLogAction.UNCHECKED;
    await this.logRepo.save(
      this.logRepo.create({
        clientUserId: dto.clientUserId, refType, refId, objectiveId, periodKey,
        action, note: dto.note?.trim() || null, agentId: user.id,
      }),
    );
    return { message: saved.contacted ? 'Client marqué comme contacté.' : 'Contact décoché.', data: saved };
  }

  /**
   * État « contacté » pour une liste de clients, à fusionner avec by-destination.
   * - avec objectiveId → état pour la PÉRIODE EN COURS de cet objectif (dynamique/périodique) ;
   * - sinon → dernier contact connu (éventuellement filtré par refType/refId).
   * + lastContact : dernier contact d'une période précédente (même objectif), pour savoir où on en était.
   */
  async statusForClients(dto: ContactStatusDto): Promise<Record<string, any>> {
    const ids = [...new Set(dto.clientUserIds)].filter(Boolean);
    const out: Record<string, any> = {};
    if (!ids.length) return out;

    const qb = this.contactRepo.createQueryBuilder('c').where('c.clientUserId IN (:...ids)', { ids });
    let period: { objectiveId: string; periodKey: string } | null = null;
    if (dto.objectiveId) {
      period = await this.resolvePeriod(dto.objectiveId);
      qb.andWhere('c.objectiveId = :oid AND c.periodKey = :pk', { oid: period.objectiveId, pk: period.periodKey });
    } else if (dto.refType) {
      qb.andWhere('c.refType = :rt AND c.refId = :ri', { rt: dto.refType, ri: (dto.refId ?? '').trim() });
    }
    qb.orderBy('c.contactedAt', 'DESC');
    const rows = await qb.getMany();

    for (const r of rows) {
      if (out[r.clientUserId]) continue; // garde le plus récent
      out[r.clientUserId] = {
        contacted: !!r.contacted,
        note: r.note ?? null,
        contactedAt: r.contactedAt ?? null,
        contactedById: r.contactedById ?? null,
      };
    }
    for (const id of ids) if (!out[id]) out[id] = { contacted: false, note: null, contactedAt: null, contactedById: null };

    // 🕘 Dernier contact des périodes précédentes de cet objectif
    if (period?.objectiveId) {
      const prev = await this.logRepo
        .createQueryBuilder('l')
        .where('l.clientUserId IN (:...ids)', { ids })
        .andWhere('l.objectiveId = :oid AND l.periodKey <> :pk AND l.action = :a', {
          oid: period.objectiveId, pk: period.periodKey, a: ContactLogAction.CONTACTED,
        })
        .orderBy('l.createdAt', 'DESC')
        .getMany();
      const names = await this.userNames(prev.map((p) => p.agentId));
      for (const id of ids) out[id].lastContact = null;
      for (const p of prev) {
        if (out[p.clientUserId].lastContact) continue;
        out[p.clientUserId].lastContact = {
          periodKey: p.periodKey, at: p.createdAt, note: p.note ?? null,
          agentId: p.agentId, agentName: names.get(p.agentId) ?? null,
        };
      }
    }
    return out;
  }

  /** 📜 Historique complet des contacts d'un client (journal), avec l'agent et l'objectif */
  async listForClient(clientUserId: string) {
    const rows = await this.logRepo.find({ where: { clientUserId }, order: { createdAt: 'DESC' }, take: 500 });
    const names = await this.userNames(rows.map((r) => r.agentId));
    const objIds = [...new Set(rows.map((r) => r.objectiveId).filter(Boolean))];
    const objs = objIds.length ? await this.objectiveRepo.find({ where: { id: In(objIds) } }) : [];
    const objNames = new Map(objs.map((o) => [o.id, o.name]));
    return rows.map((r) => ({
      ...r,
      agentName: names.get(r.agentId) ?? null,
      objectiveName: r.objectiveId ? objNames.get(r.objectiveId) ?? null : null,
    }));
  }
}
