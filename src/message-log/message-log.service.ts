import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemMessageLog } from './entities/system-message-log.entity';

export interface MessageLogEntry {
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP';
  recipient?: string | null;
  subject?: string | null;
  content?: string | null;
  status?: 'SENT' | 'FAILED';
  error?: string | null;
  provider?: string | null;
  providerMessageId?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
  companyId?: string | null;
  branchId?: string | null;
  createdById?: string | null;
}

const MAX_CONTENT = 5000; // on ne stocke pas des Mo de HTML dans le registre

@Injectable()
export class MessageLogService {
  private readonly logger = new Logger(MessageLogService.name);

  constructor(
    @InjectRepository(SystemMessageLog)
    private readonly repo: Repository<SystemMessageLog>,
  ) {}

  /** Enregistre un message sortant. BEST-EFFORT : n'interrompt jamais l'envoi. */
  async record(entry: MessageLogEntry): Promise<void> {
    try {
      const content = entry.content != null ? String(entry.content).slice(0, MAX_CONTENT) : null;
      const error = entry.error != null ? String(entry.error).slice(0, MAX_CONTENT) : null;
      await this.repo.save(
        this.repo.create({
          channel: entry.channel,
          recipient: entry.recipient ?? undefined,
          subject: entry.subject ?? undefined,
          content: content ?? undefined,
          status: entry.status ?? 'SENT',
          error: error ?? undefined,
          provider: entry.provider ?? undefined,
          providerMessageId: entry.providerMessageId ?? undefined,
          relatedType: entry.relatedType ?? undefined,
          relatedId: entry.relatedId ?? undefined,
          companyId: entry.companyId ?? undefined,
          branchId: entry.branchId ?? undefined,
          createdById: entry.createdById ?? undefined,
        }),
      );
    } catch (e: any) {
      // On ne bloque jamais l'envoi d'un message à cause du registre
      this.logger.warn(`Registre message non enregistré : ${e?.message ?? e}`);
    }
  }

  /**
   * 📋 Liste du registre, filtrée par l'entreprise + la branche actives de l'utilisateur.
   *    Inclut les messages système (sans entreprise/branche) pour ne rien perdre.
   */
  async list(query: any, user: any) {
    const qb = this.repo.createQueryBuilder('m');

    if (query?.channel) qb.andWhere('m.channel = :ch', { ch: String(query.channel).toUpperCase() });
    if (query?.status) qb.andWhere('m.status = :st', { st: String(query.status).toUpperCase() });
    if (query?.relatedType) qb.andWhere('m.relatedType = :rt', { rt: query.relatedType });
    if (query?.relatedId) qb.andWhere('m.relatedId = :ri', { ri: query.relatedId });
    if (query?.search?.trim()) {
      qb.andWhere('(m.recipient LIKE :q OR m.subject LIKE :q OR m.content LIKE :q)', { q: `%${query.search.trim()}%` });
    }

    // 🏢 Périmètre entreprise active (+ messages système sans entreprise)
    const companyId = user?.activeCompanyId ?? null;
    if (companyId) {
      qb.andWhere('(m.companyId = :__cid OR m.companyId IS NULL)', { __cid: companyId });
    }
    // 🔒 Périmètre branche active (+ messages sans branche)
    const branchId = user?.activeBranchId ?? null;
    if (branchId) {
      qb.andWhere('(m.branchId = :__bid OR m.branchId IS NULL)', { __bid: branchId });
    }

    qb.orderBy('m.createdAt', 'DESC');
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query?.limit) || 30));
    const [data, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }
}
