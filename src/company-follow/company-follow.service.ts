import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CompanyFollowEntity } from './entities/company-follow.entity';
import { CompanyEntity } from 'src/company/entities/company.entity';

@Injectable()
export class CompanyFollowService {
  constructor(
    @InjectRepository(CompanyFollowEntity)
    private readonly followRepo: Repository<CompanyFollowEntity>,
    @InjectRepository(CompanyEntity)
    private readonly companyRepo: Repository<CompanyEntity>,
  ) {}

  private async assertCompany(companyId: string): Promise<CompanyEntity> {
    const company = await this.companyRepo.findOne({ where: { id: companyId } });
    if (!company) throw new NotFoundException('Entreprise introuvable.');
    return company;
  }

  /** S'abonner : crée la ligne (ou lève le silencieux si déjà abonné). */
  async follow(userId: string, companyId: string) {
    await this.assertCompany(companyId);
    let row = await this.followRepo.findOne({ where: { userId, companyId } });
    if (!row) {
      row = this.followRepo.create({ userId, companyId, muted: false });
    } else {
      row.muted = false; // re-suivre lève le silencieux
    }
    await this.followRepo.save(row);
    const followersCount = await this.countFollowers(companyId);
    return { following: true, muted: false, followersCount };
  }

  /** Se désabonner : supprime la ligne. */
  async unfollow(userId: string, companyId: string) {
    await this.followRepo.delete({ userId, companyId });
    const followersCount = await this.countFollowers(companyId);
    return { following: false, muted: false, followersCount };
  }

  /** Basculer / définir le silencieux (3ᵉ état : abonné mais sans notification). */
  async setMute(userId: string, companyId: string, muted?: boolean) {
    const row = await this.followRepo.findOne({ where: { userId, companyId } });
    if (!row) {
      throw new BadRequestException("Vous ne suivez pas cette entreprise.");
    }
    row.muted = typeof muted === 'boolean' ? muted : !row.muted;
    await this.followRepo.save(row);
    return { following: true, muted: row.muted };
  }

  /** Mon état vis-à-vis d'une entreprise. */
  async status(userId: string, companyId: string) {
    const row = await this.followRepo.findOne({ where: { userId, companyId } });
    return {
      following: !!row,
      muted: row?.muted ?? false,
      followersCount: await this.countFollowers(companyId),
    };
  }

  /** Nombre d'abonnés d'une entreprise. */
  async countFollowers(companyId: string): Promise<number> {
    return this.followRepo.count({ where: { companyId } });
  }

  /** Liste paginée des abonnés d'une entreprise. */
  async listFollowers(companyId: string, page = 1, limit = 20) {
    const take = Math.min(Math.max(1, limit), 100);
    const skip = (Math.max(1, page) - 1) * take;
    const [rows, total] = await this.followRepo.findAndCount({
      where: { companyId },
      relations: ['user'],
      order: { createdAt: 'DESC' },
      skip,
      take,
    });
    const data = rows.map((r) => ({
      userId: r.userId,
      fullName: r.user?.fullName ?? null,
      image: r.user?.image ?? null,
      muted: !!r.muted,
      since: r.createdAt,
    }));
    return { data, total, page: Math.max(1, page), limit: take };
  }

  /** Les entreprises que JE suis. */
  async myFollows(userId: string, page = 1, limit = 20) {
    const take = Math.min(Math.max(1, limit), 100);
    const skip = (Math.max(1, page) - 1) * take;
    const [rows, total] = await this.followRepo.findAndCount({
      where: { userId },
      relations: ['company'],
      order: { createdAt: 'DESC' },
      skip,
      take,
    });
    const data = rows.map((r) => ({
      companyId: r.companyId,
      companyName: r.company?.companyName ?? null,
      muted: !!r.muted,
      since: r.createdAt,
    }));
    return { data, total, page: Math.max(1, page), limit: take };
  }

  /** userIds des abonnés NON silencieux (cible des notifications). */
  async getActiveFollowerUserIds(companyId: string): Promise<string[]> {
    const rows = await this.followRepo.find({
      where: { companyId, muted: false },
      select: ['userId'],
    });
    return rows.map((r) => r.userId);
  }
}
