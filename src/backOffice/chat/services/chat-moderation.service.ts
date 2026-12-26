// src/backOffice/chat/services/chat-moderation.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { ChatMessageEntity } from '../entities/chat-message.entity';
import { ChatAttachmentEntity } from '../entities/chat-attachment.entity';
import { ChatReactionEntity } from '../entities/chat-reaction.entity';
import { ChatReportEntity, ChatSuspensionEntity } from '../entities/chat-report.entity';
import {
  ChatReportDecision,
  ChatReportReason,
  ChatReportStatus,
  MessageType,
} from '../enums/chat.enums';
import {
  CreateChatReportDto,
  DecideChatReportDto,
  ListChatReportsQueryDto,
  ListChatSuspensionsQueryDto,
  LiftChatSuspensionDto,
} from '../dto/chat-report.dto';
import { ChatActor, ChatService } from './chat.service';
import { ChatRealtimeService, ChatServerEvents } from './chat-realtime.service';
import { NotificationsService } from 'src/notification/notifications.service';
import { NotificationType } from 'src/notification/type/notification.type';

export const CHAT_REPORTS_RESOURCE = 'CHAT_REPORTS';

export const CHAT_REPORT_REASON_LABELS: Record<ChatReportReason, string> = {
  [ChatReportReason.HARASSMENT]: 'Harcèlement',
  [ChatReportReason.HATE]: 'Propos haineux ou discriminatoires',
  [ChatReportReason.SEXUAL]: 'Contenu sexuel',
  [ChatReportReason.THREAT]: 'Menace',
  [ChatReportReason.SPAM]: 'Spam',
  [ChatReportReason.CONFIDENTIAL]: "Fuite d'informations confidentielles",
  [ChatReportReason.OTHER]: 'Autre',
};

const DECISION_STATUS: Record<ChatReportDecision, ChatReportStatus> = {
  [ChatReportDecision.DISMISS]: ChatReportStatus.DISMISSED,
  [ChatReportDecision.REVIEWED]: ChatReportStatus.REVIEWED,
  [ChatReportDecision.HIDE]: ChatReportStatus.ACTION_TAKEN,
  [ChatReportDecision.WARN]: ChatReportStatus.ACTION_TAKEN,
  [ChatReportDecision.SUSPEND]: ChatReportStatus.ACTION_TAKEN,
};

const SUPER_ROLES = ['SUPER_ADMIN'];
const CONTEXT_SIZE = 5;

/** Événements temps réel de la modération */
export const ChatModerationEvents = {
  REPORT_NEW: 'chat:report:new', // vers le service de traitement
  REPORT_DECIDED: 'chat:report:decided', // vers le service de traitement
  SUSPENSION: 'chat:suspension', // vers l'employé suspendu / levée
} as const;

@Injectable()
export class ChatModerationService {
  private readonly logger = new Logger(ChatModerationService.name);
  private readonly tz: string;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    @InjectRepository(ChatReportEntity)
    private readonly reportRepo: Repository<ChatReportEntity>,
    @InjectRepository(ChatSuspensionEntity)
    private readonly suspensionRepo: Repository<ChatSuspensionEntity>,
    @InjectRepository(ChatMessageEntity)
    private readonly msgRepo: Repository<ChatMessageEntity>,
    private readonly chatService: ChatService,
    private readonly realtime: ChatRealtimeService,
    private readonly notificationsService: NotificationsService,
  ) {
    this.tz = this.configService.get<string>('APP_TIMEZONE') || 'Africa/Lubumbashi';
  }

  // ============================================================
  // 👤 EMPLOYÉ
  // ============================================================

  async report(actor: ChatActor, messageId: string, dto: CreateChatReportDto) {
    const m = await this.msgRepo.findOne({
      where: { id: messageId },
      relations: ['attachments', 'sender', 'conversation'],
    });
    if (!m) throw new NotFoundException('Message introuvable');
    // Membre (ou ancien membre) de la conversation : il a vu le message
    await this.chatService.assertParticipant(actor.id, m.conversationId, true);

    if (m.type === MessageType.SYSTEM || !m.senderId) {
      throw new BadRequestException('Un message système ne peut pas être signalé');
    }
    if (m.senderId === actor.id) throw new BadRequestException('Vous ne pouvez pas signaler votre propre message');
    if (m.isDeleted) throw new BadRequestException('Ce message a déjà été supprimé');

    const details = dto.details?.trim() || null;
    if (dto.reason === ChatReportReason.OTHER && !details) {
      throw new BadRequestException('Précisez le motif du signalement');
    }

    const already = await this.reportRepo.findOne({ where: { messageId, reporterId: actor.id } });
    if (already) throw new ConflictException('Vous avez déjà signalé ce message');

    const companyId = m.conversation?.companyId ?? actor.activeCompanyId ?? null;
    const report = this.reportRepo.create({
      messageId,
      conversationId: m.conversationId,
      companyId,
      reporterId: actor.id,
      reportedUserId: m.senderId,
      reason: dto.reason,
      details,
      messageSnapshot: this.snapshot(m),
      status: ChatReportStatus.PENDING,
    });
    try {
      await this.reportRepo.save(report);
    } catch (e: any) {
      if (e?.code === 'ER_DUP_ENTRY') throw new ConflictException('Vous avez déjà signalé ce message');
      throw e;
    }

    void this.notifyReviewers(companyId, report, actor).catch((e) =>
      this.logger.warn(`Notification signalement: ${e?.message}`),
    );

    // L'auteur du message n'est PAS prévenu
    return {
      message: 'Signalement envoyé. Merci, il sera examiné.',
      data: { id: report.id, status: report.status, reason: report.reason, createdAt: report.createdAt },
    };
  }

  /** Suspension en cours de l'employé connecté (pour afficher le bandeau « lecture seule ») */
  async mySuspension(actor: ChatActor) {
    const s = await this.chatService.getActiveSuspension(actor.id);
    return {
      suspended: !!s,
      data: s ? { id: s.id, startsAt: s.startsAt, endsAt: s.endsAt, endsAtLabel: this.fmt(s.endsAt) } : null,
    };
  }

  // ============================================================
  // 🛡️ SERVICE DE TRAITEMENT (ressource CHAT_REPORTS)
  // ============================================================

  /** Liste regroupée par message */
  async list(reviewer: ChatActor, q: ListChatReportsQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const status = q.status ?? ChatReportStatus.PENDING;

    const base = this.reportRepo.createQueryBuilder('r');
    this.scope(base, reviewer);
    if (q.reason) base.andWhere('r.reason = :reason', { reason: q.reason });
    if (q.reportedUserId) base.andWhere('r.reportedUserId = :ru', { ru: q.reportedUserId });
    if (q.reporterId) base.andWhere('r.reporterId = :rp', { rp: q.reporterId });
    if (q.conversationId) base.andWhere('r.conversationId = :cv', { cv: q.conversationId });
    if (q.from) base.andWhere('r.createdAt >= :from', { from: new Date(q.from) });
    if (q.to) base.andWhere('r.createdAt <= :to', { to: this.endOfDay(q.to) });

    const grouped = base
      .clone()
      .select('r.messageId', 'messageId')
      .addSelect('COUNT(*)', 'reportsCount')
      .addSelect("SUM(CASE WHEN r.status = 'PENDING' THEN 1 ELSE 0 END)", 'pendingCount')
      .addSelect('MIN(r.createdAt)', 'firstReportedAt')
      .addSelect('MAX(r.createdAt)', 'lastReportedAt')
      .groupBy('r.messageId');
    if (status === ChatReportStatus.PENDING) grouped.having("SUM(CASE WHEN r.status = 'PENDING' THEN 1 ELSE 0 END) > 0");
    else if (status !== 'ALL') grouped.having('SUM(CASE WHEN r.status = :st THEN 1 ELSE 0 END) > 0', { st: status });

    const countRow = await this.dataSource
      .createQueryBuilder()
      .select('COUNT(*)', 'total')
      .from(`(${grouped.getQuery()})`, 'g')
      .setParameters(grouped.getParameters())
      .getRawOne();
    const total = Number(countRow?.total ?? 0);

    const rows: any[] = await grouped
      .orderBy('lastReportedAt', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawMany();

    const messageIds = rows.map((r) => r.messageId);
    const reports = messageIds.length
      ? await this.reportRepo.find({
          where: { messageId: In(messageIds) },
          relations: ['reportedUser', 'reporter', 'reviewedBy'],
          order: { createdAt: 'ASC' },
        })
      : [];
    const byMsg = new Map<string, ChatReportEntity[]>();
    for (const r of reports) byMsg.set(r.messageId, [...(byMsg.get(r.messageId) ?? []), r]);

    const data = rows.map((row) => {
      const list = byMsg.get(row.messageId) ?? [];
      const first = list[0];
      const last = list[list.length - 1];
      const reasons = [...new Set(list.map((r) => r.reason))];
      return {
        messageId: row.messageId,
        conversationId: first?.conversationId ?? null,
        reportsCount: Number(row.reportsCount),
        pendingCount: Number(row.pendingCount),
        status: Number(row.pendingCount) > 0 ? ChatReportStatus.PENDING : last?.status ?? null,
        decision: Number(row.pendingCount) > 0 ? null : last?.decision ?? null,
        reasons: reasons.map((r) => ({ code: r, label: CHAT_REPORT_REASON_LABELS[r] ?? r })),
        reportedUser: this.lite(first?.reportedUser),
        preview: this.previewOf(first?.messageSnapshot),
        firstReportedAt: row.firstReportedAt,
        lastReportedAt: row.lastReportedAt,
      };
    });

    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  /** Détail d'un message signalé : copie, signalements, contexte, suspensions */
  async detail(reviewer: ChatActor, messageId: string) {
    const reports = await this.loadReports(reviewer, messageId);
    const first = reports[0];
    const current = await this.msgRepo.findOne({ where: { id: messageId } });

    const context = await this.context(first.conversationId, messageId, first.messageSnapshot?.createdAt);
    const suspensions = await this.suspensionRepo.find({
      where: { userId: first.reportedUserId },
      order: { createdAt: 'DESC' },
      take: 10,
    });
    const previous = await this.reportRepo
      .createQueryBuilder('r')
      .select('COUNT(DISTINCT r.messageId)', 'n')
      .where('r.reportedUserId = :u', { u: first.reportedUserId })
      .andWhere('r.status = :s', { s: ChatReportStatus.ACTION_TAKEN })
      .andWhere('r.messageId <> :m', { m: messageId })
      .getRawOne();

    const pending = reports.some((r) => r.status === ChatReportStatus.PENDING);
    const decided = reports.filter((r) => r.decision).pop();
    return {
      data: {
        messageId,
        conversationId: first.conversationId,
        status: pending ? ChatReportStatus.PENDING : decided?.status ?? first.status,
        decision: pending ? null : decided?.decision ?? null,
        decisionNote: pending ? null : decided?.decisionNote ?? null,
        reviewedBy: pending ? null : this.lite(decided?.reviewedBy),
        reviewedAt: pending ? null : decided?.reviewedAt ?? null,
        reportedUser: this.lite(first.reportedUser),
        snapshot: first.messageSnapshot,
        currentState: current
          ? {
              isDeleted: current.isDeleted,
              isModerated: current.isDeleted && !!(current.metadata as any)?.moderated,
              isEdited: current.isEdited,
              content: current.isDeleted ? null : current.content ?? null,
            }
          : { isDeleted: true, isModerated: false, isEdited: false, content: null },
        reports: reports.map((r) => ({
          id: r.id,
          reporter: this.lite(r.reporter),
          reason: { code: r.reason, label: CHAT_REPORT_REASON_LABELS[r.reason] ?? r.reason },
          details: r.details ?? null,
          status: r.status,
          createdAt: r.createdAt,
        })),
        context,
        reportedUserHistory: {
          previousActionsCount: Number(previous?.n ?? 0),
          suspensions: suspensions.map((s) => this.suspensionView(s)),
        },
      },
    };
  }

  async decide(reviewer: ChatActor, messageId: string, dto: DecideChatReportDto) {
    const reports = await this.loadReports(reviewer, messageId);
    const pending = reports.filter((r) => r.status === ChatReportStatus.PENDING);
    if (!pending.length) throw new BadRequestException('Ce signalement a déjà été traité');

    const note = dto.note.trim();
    if (!note) throw new BadRequestException('La note de décision est obligatoire');
    if (dto.decision === ChatReportDecision.SUSPEND && !dto.suspensionDays) {
      throw new BadRequestException('Indiquez la durée de la suspension en jours');
    }

    const first = reports[0];
    const reportedUserId = first.reportedUserId;
    if (reportedUserId === reviewer.id) {
      throw new ForbiddenException('Vous ne pouvez pas traiter un signalement qui vous concerne');
    }

    const hide =
      dto.decision === ChatReportDecision.HIDE ||
      ((dto.decision === ChatReportDecision.WARN || dto.decision === ChatReportDecision.SUSPEND) && !!dto.hideMessage);
    const now = new Date();
    let suspension: ChatSuspensionEntity | null = null;
    let hidden = false;

    await this.dataSource.transaction(async (em) => {
      if (hide) {
        const m = await em.getRepository(ChatMessageEntity).findOne({ where: { id: messageId } });
        if (m && !m.isDeleted) {
          // Les fichiers restent sur le serveur : la copie du signalement y renvoie
          await em.getRepository(ChatAttachmentEntity).delete({ messageId });
          await em.getRepository(ChatReactionEntity).delete({ messageId });
          m.isDeleted = true;
          m.deletedAt = now;
          m.content = null;
          m.mentions = null;
          m.isPinned = false;
          m.metadata = { ...(m.metadata ?? {}), moderated: { at: now.toISOString(), byId: reviewer.id } };
          await em.getRepository(ChatMessageEntity).save(m);
          hidden = true;
        }
      }

      if (dto.decision === ChatReportDecision.SUSPEND) {
        const days = Number(dto.suspensionDays);
        const current = await em
          .getRepository(ChatSuspensionEntity)
          .createQueryBuilder('s')
          .where('s.userId = :u AND s.liftedAt IS NULL AND s.endsAt > :now', { u: reportedUserId, now })
          .orderBy('s.endsAt', 'DESC')
          .getOne();
        // Une suspension en cours est prolongée à partir de sa fin
        const start = current ? current.endsAt : now;
        suspension = em.getRepository(ChatSuspensionEntity).create({
          userId: reportedUserId,
          companyId: first.companyId ?? null,
          messageId,
          reason: pending[0].reason,
          note,
          startsAt: now,
          endsAt: new Date(start.getTime() + days * 86400000),
          createdById: reviewer.id,
        });
        await em.getRepository(ChatSuspensionEntity).save(suspension);
      }

      await em.getRepository(ChatReportEntity).update(
        { id: In(pending.map((r) => r.id)) },
        {
          status: DECISION_STATUS[dto.decision],
          decision: dto.decision,
          decisionNote: note,
          reviewedById: reviewer.id,
          reviewedAt: now,
          suspensionId: (suspension as ChatSuspensionEntity | null)?.id ?? null,
        },
      );
    });

    // ---- Effets après validation ----
    if (hidden) {
      this.realtime.emitToConversation(first.conversationId, ChatServerEvents.MESSAGE_DELETED, {
        conversationId: first.conversationId,
        messageId,
        forEveryone: true,
        moderated: true,
      });
    }

    const reasonLabel = CHAT_REPORT_REASON_LABELS[pending[0].reason] ?? pending[0].reason;
    if (dto.decision === ChatReportDecision.WARN) {
      void this.notify(
        [reportedUserId],
        'Avertissement',
        `Un de vos messages du chat ne respecte pas les règles (${reasonLabel}). Merci d'y faire attention.`,
        NotificationType.CHAT_MODERATION,
        { action: 'WARN', messageId, conversationId: first.conversationId },
      );
    }
    const s = suspension as ChatSuspensionEntity | null;
    if (s) {
      const until = this.fmt(s.endsAt);
      void this.notify(
        [reportedUserId],
        'Suspension du chat',
        `Suite à un de vos messages (${reasonLabel}), vous ne pouvez plus écrire dans le chat jusqu'au ${until}. Vous pouvez toujours lire.`,
        NotificationType.CHAT_MODERATION,
        { action: 'SUSPEND', messageId, conversationId: first.conversationId, endsAt: s.endsAt.toISOString() },
      );
      this.realtime.emitToUser(reportedUserId, ChatModerationEvents.SUSPENSION, {
        suspended: true,
        endsAt: s.endsAt,
        endsAtLabel: until,
      });
    }
    if (hidden && dto.decision === ChatReportDecision.HIDE) {
      void this.notify(
        [reportedUserId],
        'Message retiré',
        `Un de vos messages du chat a été retiré par la modération (${reasonLabel}).`,
        NotificationType.CHAT_MODERATION,
        { action: 'HIDE', messageId, conversationId: first.conversationId },
      );
    }

    // Les signaleurs sont prévenus, sans le détail de la sanction
    void this.notify(
      pending.map((r) => r.reporterId),
      'Signalement traité',
      'Le message que vous avez signalé a été examiné. Merci pour votre vigilance.',
      NotificationType.CHAT_REPORT_UPDATE,
      { messageId, conversationId: first.conversationId },
    );

    const reviewers = await this.reviewerIds(first.companyId ?? null);
    this.realtime.emitToUsers(reviewers, ChatModerationEvents.REPORT_DECIDED, {
      messageId,
      decision: dto.decision,
      status: DECISION_STATUS[dto.decision],
    });

    return {
      message: 'Décision enregistrée',
      data: {
        messageId,
        decision: dto.decision,
        status: DECISION_STATUS[dto.decision],
        reportsUpdated: pending.length,
        messageHidden: hidden,
        suspension: s ? this.suspensionView(s) : null,
      },
    };
  }

  async listSuspensions(reviewer: ChatActor, q: ListChatSuspensionsQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const qb = this.suspensionRepo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.user', 'u')
      .leftJoinAndSelect('s.createdBy', 'cb');
    if (!this.isSuper(reviewer)) qb.andWhere('s.companyId = :c', { c: reviewer.activeCompanyId ?? '__none__' });
    if (q.activeOnly !== false) {
      qb.andWhere('s.liftedAt IS NULL').andWhere('s.endsAt > :now', { now: new Date() });
    }
    if (q.userId) qb.andWhere('s.userId = :uid', { uid: q.userId });
    const [rows, total] = await qb
      .orderBy('s.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return {
      data: rows.map((s) => ({ ...this.suspensionView(s), user: this.lite(s.user), createdBy: this.lite(s.createdBy) })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async liftSuspension(reviewer: ChatActor, id: string, dto: LiftChatSuspensionDto) {
    const s = await this.suspensionRepo.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Suspension introuvable');
    if (!this.isSuper(reviewer) && s.companyId !== reviewer.activeCompanyId) {
      throw new NotFoundException('Suspension introuvable');
    }
    if (s.liftedAt) throw new BadRequestException('Cette suspension est déjà levée');
    if (s.endsAt <= new Date()) throw new BadRequestException('Cette suspension est déjà terminée');

    s.liftedAt = new Date();
    s.liftedById = reviewer.id;
    s.liftNote = dto.note?.trim() || null;
    await this.suspensionRepo.save(s);

    const still = await this.chatService.getActiveSuspension(s.userId);
    if (!still) {
      this.realtime.emitToUser(s.userId, ChatModerationEvents.SUSPENSION, { suspended: false });
      void this.notify(
        [s.userId],
        'Suspension levée',
        'Vous pouvez de nouveau écrire dans le chat.',
        NotificationType.CHAT_MODERATION,
        { action: 'LIFT' },
      );
    }
    return { message: 'Suspension levée', data: this.suspensionView(s) };
  }

  // ============================================================
  // 🔧 OUTILS
  // ============================================================

  private isSuper(u: ChatActor) {
    return !!u.role && SUPER_ROLES.includes(String(u.role));
  }

  private scope(qb: any, reviewer: ChatActor) {
    if (!this.isSuper(reviewer)) qb.andWhere('r.companyId = :scopeCompany', { scopeCompany: reviewer.activeCompanyId ?? '__none__' });
  }

  private async loadReports(reviewer: ChatActor, messageId: string) {
    const where: any = { messageId };
    if (!this.isSuper(reviewer)) where.companyId = reviewer.activeCompanyId ?? '__none__';
    const reports = await this.reportRepo.find({
      where,
      relations: ['reporter', 'reportedUser', 'reviewedBy'],
      order: { createdAt: 'ASC' },
    });
    if (!reports.length) throw new NotFoundException('Signalement introuvable');
    return reports;
  }

  /** Quelques messages avant et après, pour le contexte */
  private async context(conversationId: string, messageId: string, at?: string) {
    const target = await this.msgRepo.findOne({ where: { id: messageId } });
    const pivot = target?.createdAt ?? (at ? new Date(at) : null);
    if (!pivot) return [];
    const qb = () =>
      this.msgRepo
        .createQueryBuilder('m')
        .leftJoinAndSelect('m.sender', 'u')
        .leftJoinAndSelect('m.attachments', 'a')
        .where('m.conversationId = :c', { c: conversationId })
        .andWhere('m.id <> :id', { id: messageId });
    const before = await qb().andWhere('m.createdAt < :p', { p: pivot }).orderBy('m.createdAt', 'DESC').take(CONTEXT_SIZE).getMany();
    const after = await qb().andWhere('m.createdAt > :p', { p: pivot }).orderBy('m.createdAt', 'ASC').take(CONTEXT_SIZE).getMany();
    const row = (m: ChatMessageEntity, isTarget = false) => ({
      id: m.id,
      isTarget,
      type: m.type,
      sender: this.lite(m.sender),
      content: m.isDeleted ? null : m.content ?? null,
      preview: this.chatService.previewText(m as any),
      isDeleted: m.isDeleted,
      createdAt: m.createdAt,
    });
    const middle = target
      ? [{ ...row(target, true), content: target.isDeleted ? null : target.content ?? null }]
      : [];
    return [...before.reverse().map((m) => row(m)), ...middle, ...after.map((m) => row(m))];
  }

  private snapshot(m: ChatMessageEntity) {
    return {
      id: m.id,
      type: m.type,
      content: m.content ?? null,
      senderId: m.senderId ?? null,
      senderName: m.sender?.fullName ?? null,
      conversationId: m.conversationId,
      conversationType: m.conversation?.type ?? null,
      conversationName: m.conversation?.name ?? null,
      isEdited: m.isEdited,
      forwarded: !!m.forwardedFromId,
      attachments: (m.attachments ?? []).map((a) => ({
        type: a.type,
        url: a.url,
        thumbnailUrl: a.thumbnailUrl ?? null,
        originalName: a.originalName,
        mimeType: a.mimeType,
        size: Number(a.size),
      })),
      createdAt: m.createdAt,
      capturedAt: new Date().toISOString(),
    };
  }

  private previewOf(snap?: Record<string, any> | null) {
    if (!snap) return '';
    if (snap.content) return String(snap.content).slice(0, 160);
    const n = snap.attachments?.length ?? 0;
    return n ? `${n} pièce(s) jointe(s)` : '';
  }

  private lite(u?: any) {
    return u ? { id: u.id, fullName: u.fullName ?? '', image: u.image ?? null } : null;
  }

  private suspensionView(s: ChatSuspensionEntity) {
    const now = new Date();
    return {
      id: s.id,
      userId: s.userId,
      messageId: s.messageId ?? null,
      reason: s.reason ?? null,
      note: s.note ?? null,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      endsAtLabel: this.fmt(s.endsAt),
      liftedAt: s.liftedAt ?? null,
      liftNote: s.liftNote ?? null,
      active: !s.liftedAt && s.startsAt <= now && s.endsAt > now,
      createdAt: s.createdAt,
    };
  }

  private fmt(d: Date) {
    return new Intl.DateTimeFormat('fr-FR', { timeZone: this.tz, dateStyle: 'short', timeStyle: 'short' }).format(d);
  }

  private endOfDay(v: string) {
    const d = new Date(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) d.setUTCHours(23, 59, 59, 999);
    return d;
  }

  /** Utilisateurs qui ont CHAT_REPORTS (lecture) dans l'entreprise, toutes branches confondues */
  private async reviewerIds(companyId: string | null): Promise<string[]> {
    try {
      const params: any[] = [CHAT_REPORTS_RESOURCE];
      let sql = `
        SELECT DISTINCT uhc.userId AS userId
        FROM company_has_user_resource chr
        JOIN resources r ON r.id = chr.resourceId
        JOIN user_has_company uhc ON uhc.id = chr.userCompanyId
        WHERE r.name = ? AND (chr.can_read = 1 OR chr.can_manage = 1)`;
      if (companyId) {
        sql += ' AND uhc.companyId = ?';
        params.push(companyId);
      }
      const rows: any[] = await this.dataSource.query(sql, params);
      return rows.map((r) => r.userId).filter(Boolean);
    } catch (e: any) {
      this.logger.warn(`Recherche des modérateurs impossible: ${e?.message}`);
      return [];
    }
  }

  private async notifyReviewers(companyId: string | null, report: ChatReportEntity, actor: ChatActor) {
    const ids = (await this.reviewerIds(companyId)).filter((id) => id !== report.reportedUserId);
    if (!ids.length) return;
    const label = CHAT_REPORT_REASON_LABELS[report.reason] ?? report.reason;
    const body = `${actor.fullName ?? 'Un employé'} a signalé un message (${label}).`;
    await this.notify(ids, 'Nouveau signalement dans le chat', body, NotificationType.CHAT_REPORT_NEW, {
      reportId: report.id,
      messageId: report.messageId,
      conversationId: report.conversationId,
    });
    this.realtime.emitToUsers(ids, ChatModerationEvents.REPORT_NEW, {
      reportId: report.id,
      messageId: report.messageId,
      reason: report.reason,
      createdAt: report.createdAt,
    });
  }

  private async notify(userIds: string[], title: string, body: string, type: NotificationType, data: Record<string, any>) {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!ids.length) return;
    try {
      await this.notificationsService.sendAndSaveNotificationToUsers(ids, title, body, type, {
        category: 'chat-moderation',
        ...data,
      });
    } catch (e: any) {
      this.logger.warn(`Notification modération: ${e?.message}`);
    }
  }
}
