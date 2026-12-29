import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { Resource } from 'src/ressource/entity/resource.entity';
import { PaymentMethod } from 'src/operation/enum/payment-method.enum';
import { BackofficeModuleEntity } from './entities/backoffice-module.entity';
import { SubscriptionPlanEntity } from './entities/subscription-plan.entity';
import { PlanModuleEntity } from './entities/plan-module.entity';
import { CompanySubscriptionEntity } from './entities/company-subscription.entity';
import { CompanySubscriptionModuleEntity } from './entities/company-subscription-module.entity';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity';
import { BillingPeriod, ModuleSource, SubscriptionPaymentStatus, SubscriptionStatus } from './enums/subscription.enums';
import {
  AttachResourcesDto,
  GrantSubscriptionDto,
  SetPlanModulesDto,
  SubscribeDto,
  UpsertModuleDto,
  UpsertPlanDto,
} from './dto/subscription.dto';

const money = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86400000);
const addMonths = (d: Date, n: number) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };
const addYears = (d: Date, n: number) => { const x = new Date(d); x.setFullYear(x.getFullYear() + n); return x; };

@Injectable()
export class SubscriptionService {
  constructor(
    @InjectRepository(BackofficeModuleEntity)
    private readonly modules: Repository<BackofficeModuleEntity>,
    @InjectRepository(SubscriptionPlanEntity)
    private readonly plans: Repository<SubscriptionPlanEntity>,
    @InjectRepository(PlanModuleEntity)
    private readonly planModules: Repository<PlanModuleEntity>,
    @InjectRepository(CompanySubscriptionEntity)
    private readonly subs: Repository<CompanySubscriptionEntity>,
    @InjectRepository(CompanySubscriptionModuleEntity)
    private readonly subModules: Repository<CompanySubscriptionModuleEntity>,
    @InjectRepository(Resource)
    private readonly resources: Repository<Resource>,
    @InjectRepository(CompanyEntity)
    private readonly companies: Repository<CompanyEntity>,
    @InjectRepository(SubscriptionPaymentEntity)
    private readonly payments: Repository<SubscriptionPaymentEntity>,
  ) {}

  /**
   * Jours d'essai gratuit à la création d'une entreprise.
   * Par défaut 0 → AUCUN abonnement/essai automatique (l'entreprise n'a accès à aucun
   * module facturable tant qu'un admin ne lui en attribue pas, ou qu'elle ne souscrit pas).
   * Mettre SUBSCRIPTION_TRIAL_DAYS=14 dans le .env pour réactiver un essai.
   */
  private get trialDays(): number {
    const raw = process.env.SUBSCRIPTION_TRIAL_DAYS;
    if (raw === undefined || raw === '') return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  /** Jours de grâce (lecture seule) après expiration */
  private get graceDays(): number {
    return Number(process.env.SUBSCRIPTION_GRACE_DAYS ?? 7) || 7;
  }

  // =====================================================================
  // MODULES (admin)
  // =====================================================================
  listModules() {
    return this.modules.find({ order: { isCore: 'DESC', code: 'ASC' } });
  }

  async getModule(idOrCode: string) {
    const m = await this.findModule(idOrCode);
    if (!m) throw new NotFoundException('Module introuvable');
    const resources = await this.resources.find({ where: { moduleId: m.id } });
    return { ...m, resources };
  }

  async createModule(dto: UpsertModuleDto) {
    const code = dto.code.trim().toUpperCase();
    const exists = await this.modules.findOne({ where: { code } });
    if (exists) throw new BadRequestException('Un module avec ce code existe déjà');
    return this.modules.save(this.modules.create({
      code,
      name: dto.name,
      description: dto.description ?? null,
      isCore: dto.isCore ?? false,
      price: dto.price ?? 0,
      currency: dto.currency || 'USD',
      isActive: dto.isActive ?? true,
    }));
  }

  async updateModule(id: string, dto: UpsertModuleDto) {
    const m = await this.modules.findOne({ where: { id } });
    if (!m) throw new NotFoundException('Module introuvable');
    Object.assign(m, {
      code: dto.code ? dto.code.trim().toUpperCase() : m.code,
      name: dto.name ?? m.name,
      description: dto.description !== undefined ? dto.description : m.description,
      isCore: dto.isCore ?? m.isCore,
      price: dto.price ?? m.price,
      currency: dto.currency ?? m.currency,
      isActive: dto.isActive ?? m.isActive,
    });
    return this.modules.save(m);
  }

  async deleteModule(id: string) {
    // on détache d'abord les ressources
    await this.resources.update({ moduleId: id }, { moduleId: null });
    await this.planModules.delete({ moduleId: id });
    const res = await this.modules.delete({ id });
    if (!res.affected) throw new NotFoundException('Module introuvable');
    return { deleted: true };
  }

  /** Rattache des ressources (par nom ou id) à un module */
  async attachResources(moduleIdOrCode: string, dto: AttachResourcesDto) {
    const m = await this.findModule(moduleIdOrCode);
    if (!m) throw new NotFoundException('Module introuvable');
    const found = await this.resources.find({
      where: [{ id: In(dto.resources) }, { name: In(dto.resources) }],
    });
    if (!found.length) throw new BadRequestException('Aucune ressource correspondante');
    await this.resources.update({ id: In(found.map((r) => r.id)) }, { moduleId: m.id });
    return { attached: found.length, moduleId: m.id };
  }

  async detachResources(dto: AttachResourcesDto) {
    const found = await this.resources.find({
      where: [{ id: In(dto.resources) }, { name: In(dto.resources) }],
    });
    if (found.length) await this.resources.update({ id: In(found.map((r) => r.id)) }, { moduleId: null });
    return { detached: found.length };
  }

  private findModule(idOrCode: string) {
    return this.modules.findOne({ where: [{ id: idOrCode }, { code: idOrCode.toUpperCase() }] });
  }

  // =====================================================================
  // PLANS (admin)
  // =====================================================================
  async listPlans(onlyActive = false) {
    const plans = await this.plans.find({
      where: onlyActive ? { isActive: true } : {},
      order: { price: 'ASC' },
    });
    // enrichir avec les modules de chaque plan
    const result: any[] = [];
    for (const p of plans) {
      result.push({ ...p, modules: await this.planModuleList(p.id) });
    }
    return result;
  }

  async createPlan(dto: UpsertPlanDto) {
    const code = dto.code.trim().toUpperCase();
    if (await this.plans.findOne({ where: { code } })) {
      throw new BadRequestException('Un plan avec ce code existe déjà');
    }
    return this.plans.save(this.plans.create({
      code,
      name: dto.name,
      description: dto.description ?? null,
      price: dto.price ?? 0,
      currency: dto.currency || 'USD',
      billingPeriod: dto.billingPeriod || BillingPeriod.MONTHLY,
      trialDays: dto.trialDays ?? 0,
      isActive: dto.isActive ?? true,
    }));
  }

  async updatePlan(id: string, dto: UpsertPlanDto) {
    const p = await this.plans.findOne({ where: { id } });
    if (!p) throw new NotFoundException('Plan introuvable');
    Object.assign(p, {
      code: dto.code ? dto.code.trim().toUpperCase() : p.code,
      name: dto.name ?? p.name,
      description: dto.description !== undefined ? dto.description : p.description,
      price: dto.price ?? p.price,
      currency: dto.currency ?? p.currency,
      billingPeriod: dto.billingPeriod ?? p.billingPeriod,
      trialDays: dto.trialDays ?? p.trialDays,
      isActive: dto.isActive ?? p.isActive,
    });
    return this.plans.save(p);
  }

  async deletePlan(id: string) {
    await this.planModules.delete({ planId: id });
    const res = await this.plans.delete({ id });
    if (!res.affected) throw new NotFoundException('Plan introuvable');
    return { deleted: true };
  }

  /** Définit la liste exacte des modules d'un plan (par code ou id) */
  async setPlanModules(planId: string, dto: SetPlanModulesDto) {
    const plan = await this.plans.findOne({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Plan introuvable');
    const mods = await this.modules.find({
      where: [{ id: In(dto.modules) }, { code: In(dto.modules.map((m) => m.toUpperCase())) }],
    });
    await this.planModules.delete({ planId });
    for (const m of mods) {
      await this.planModules.save(this.planModules.create({ planId, moduleId: m.id }));
    }
    return { planId, modules: mods.map((m) => m.code) };
  }

  private async planModuleList(planId: string) {
    const links = await this.planModules.find({ where: { planId } });
    if (!links.length) return [];
    return this.modules.find({ where: { id: In(links.map((l) => l.moduleId)) } });
  }

  // =====================================================================
  // CONTRÔLE D'ACCÈS (utilisé par le guard)
  // =====================================================================

  /** Essai gratuit déduit de la date de création de l'entreprise (désactivé si trialDays = 0) */
  private trialInfo(company: CompanyEntity | null) {
    const days = this.trialDays;
    if (days <= 0) return { inTrial: false, trialEndAt: null as Date | null };
    const created = (company as any)?.createdAt ? new Date((company as any).createdAt) : null;
    if (!created) return { inTrial: false, trialEndAt: null as Date | null };
    const trialEndAt = addDays(created, days);
    return { inTrial: new Date() < trialEndAt, trialEndAt };
  }

  /** Statut effectif de l'abonnement d'une entreprise (calcul paresseux sur les dates) */
  async computeStatus(companyId: string): Promise<{ status: SubscriptionStatus; sub: CompanySubscriptionEntity | null; trialEndAt: Date | null }> {
    const now = new Date();
    const company = await this.companies.findOne({ where: { id: companyId } });
    const sub = await this.subs.findOne({ where: { companyId }, order: { createdAt: 'DESC' } });

    if (sub && sub.status === SubscriptionStatus.ACTIVE && sub.endAt && new Date(sub.endAt) > now) {
      return { status: SubscriptionStatus.ACTIVE, sub, trialEndAt: null };
    }
    if (sub && sub.endAt && new Date(sub.endAt) <= now && sub.graceEndAt && new Date(sub.graceEndAt) > now) {
      return { status: SubscriptionStatus.PAST_DUE, sub, trialEndAt: null };
    }

    // Essai : seulement si l'entreprise n'a jamais eu d'abonnement activé
    const everActivated = !!(sub && sub.startAt);
    if (!everActivated) {
      const t = this.trialInfo(company);
      if (t.inTrial) return { status: SubscriptionStatus.TRIAL, sub, trialEndAt: t.trialEndAt };
    }

    if (sub && sub.endAt && new Date(sub.endAt) <= now) {
      return { status: SubscriptionStatus.EXPIRED, sub, trialEndAt: null };
    }
    return { status: SubscriptionStatus.EXPIRED, sub: sub ?? null, trialEndAt: null };
  }

  /** L'entreprise détient-elle le module (via plan actif OU à la carte actif) ? */
  private async companyOwnsModule(companyId: string, module: BackofficeModuleEntity, sub: CompanySubscriptionEntity | null): Promise<boolean> {
    const now = new Date();
    // à la carte
    const alacarte = await this.subModules.findOne({ where: { companyId, moduleId: module.id, isActive: true } });
    if (alacarte && (!alacarte.endAt || new Date(alacarte.endAt) > now)) return true;
    // via plan
    if (sub?.planId) {
      const link = await this.planModules.findOne({ where: { planId: sub.planId, moduleId: module.id } });
      if (link) return true;
    }
    return false;
  }

  /**
   * Décision d'accès pour le guard.
   * @param readOnly true pour une requête de lecture (GET) → tolérée en période de grâce
   */
  async hasModuleAccess(companyId: string, moduleCode: string, readOnly: boolean): Promise<boolean> {
    const module = await this.modules.findOne({ where: { code: moduleCode.toUpperCase() } });
    // module inconnu ou désactivé → on ne bloque pas (sécurité : ne jamais casser une route non gérée)
    if (!module || !module.isActive) return true;
    if (module.isCore) return true;

    const { status, sub } = await this.computeStatus(companyId);
    if (status === SubscriptionStatus.TRIAL) return true;
    if (status === SubscriptionStatus.ACTIVE) return this.companyOwnsModule(companyId, module, sub);
    if (status === SubscriptionStatus.PAST_DUE && readOnly) return this.companyOwnsModule(companyId, module, sub);
    return false;
  }

  /** Liste des codes de modules actuellement accessibles (pour l'écran "mon abonnement") */
  async activeModuleCodes(companyId: string): Promise<string[]> {
    const all = await this.modules.find({ where: { isActive: true } });
    const core = all.filter((m) => m.isCore).map((m) => m.code);
    const { status, sub } = await this.computeStatus(companyId);
    if (status === SubscriptionStatus.TRIAL) return all.map((m) => m.code);
    if (status === SubscriptionStatus.ACTIVE || status === SubscriptionStatus.PAST_DUE) {
      const owned: string[] = [];
      for (const m of all) {
        if (m.isCore) continue;
        if (await this.companyOwnsModule(companyId, m, sub)) owned.push(m.code);
      }
      return [...new Set([...core, ...owned])];
    }
    return core;
  }

  /** Résumé "mon abonnement" */
  async mySubscription(companyId: string) {
    const { status, sub, trialEndAt } = await this.computeStatus(companyId);
    const modules = await this.activeModuleCodes(companyId);
    const plan = sub?.planId ? await this.plans.findOne({ where: { id: sub.planId } }) : null;
    return {
      status,
      trialEndAt,
      plan: plan ? { code: plan.code, name: plan.name } : null,
      startAt: sub?.startAt ?? null,
      endAt: sub?.endAt ?? null,
      graceEndAt: sub?.graceEndAt ?? null,
      autoRenew: sub?.autoRenew ?? true,
      activeModules: modules,
    };
  }

  availablePlans() {
    return this.listPlans(true);
  }

  // =====================================================================
  // CYCLE D'ABONNEMENT (souscription + activation après paiement)
  // =====================================================================

  /** Prépare une souscription (statut PENDING) et calcule le montant à payer */
  async createPendingSubscription(companyId: string, dto: SubscribeDto) {
    const plan = dto.plan ? await this.findPlan(dto.plan) : null;
    if (dto.plan && !plan) throw new NotFoundException('Plan introuvable');

    let alaCarteModules: BackofficeModuleEntity[] = [];
    if (dto.modules?.length) {
      alaCarteModules = await this.modules.find({
        where: [{ id: In(dto.modules) }, { code: In(dto.modules.map((m) => m.toUpperCase())) }],
      });
      if (!alaCarteModules.length) throw new BadRequestException('Aucun module à la carte valide');
    }

    if (!plan && !alaCarteModules.length) {
      throw new BadRequestException('Indiquez un plan ou au moins un module à la carte');
    }

    const currency = plan?.currency || alaCarteModules[0]?.currency || 'USD';
    const billingPeriod = plan?.billingPeriod || BillingPeriod.MONTHLY;
    const amount = money((plan?.price || 0) + alaCarteModules.reduce((s, m) => s + Number(m.price || 0), 0));

    const sub = await this.subs.save(this.subs.create({
      companyId,
      planId: plan?.id || null,
      status: SubscriptionStatus.PENDING,
      currency,
      autoRenew: dto.autoRenew ?? true,
    }));

    return { subscription: sub, plan, alaCarteModules, amount, currency, billingPeriod };
  }

  /** Active une souscription après paiement réussi (ou attribution admin).
   *  `months` : durée personnalisée en mois (sinon 1 an si YEARLY, 1 mois sinon). */
  async activateSubscription(
    sub: CompanySubscriptionEntity,
    billingPeriod: BillingPeriod,
    alaCarteModules: BackofficeModuleEntity[] = [],
    months?: number,
  ) {
    const now = new Date();
    const endAt = months && months > 0
      ? addMonths(now, months)
      : billingPeriod === BillingPeriod.YEARLY ? addYears(now, 1) : addMonths(now, 1);
    const graceEndAt = addDays(endAt, this.graceDays);

    sub.status = SubscriptionStatus.ACTIVE;
    sub.startAt = now;
    sub.endAt = endAt;
    sub.graceEndAt = graceEndAt;
    await this.subs.save(sub);

    for (const m of alaCarteModules) {
      const existing = await this.subModules.findOne({ where: { companyId: sub.companyId, moduleId: m.id } });
      if (existing) {
        existing.isActive = true;
        existing.endAt = endAt;
        existing.source = ModuleSource.ALACARTE;
        await this.subModules.save(existing);
      } else {
        await this.subModules.save(this.subModules.create({
          companyId: sub.companyId,
          moduleId: m.id,
          source: ModuleSource.ALACARTE,
          endAt,
          isActive: true,
        }));
      }
    }
    return sub;
  }

  findPlan(idOrCode: string) {
    return this.plans.findOne({ where: [{ id: idOrCode }, { code: idOrCode.toUpperCase() }] });
  }

  getSubscriptionById(id: string) {
    return this.subs.findOne({ where: { id } });
  }

  // =====================================================================
  // ATTRIBUTION PAR L'ADMIN (sans paiement)
  // =====================================================================

  /**
   * Un admin attribue directement un abonnement ACTIF à une entreprise (plan et/ou modules),
   * sans passer par le paiement. Trace un paiement MANUAL (PAID) pour l'historique.
   */
  async grantSubscription(dto: GrantSubscriptionDto, grantedByUserId?: string) {
    const company = await this.companies.findOne({ where: { id: dto.companyId } });
    if (!company) throw new NotFoundException('Entreprise introuvable');

    const plan = dto.plan ? await this.findPlan(dto.plan) : null;
    if (dto.plan && !plan) throw new NotFoundException('Plan introuvable');

    let alaCarteModules: BackofficeModuleEntity[] = [];
    if (dto.modules?.length) {
      alaCarteModules = await this.modules.find({
        where: [{ id: In(dto.modules) }, { code: In(dto.modules.map((m) => m.toUpperCase())) }],
      });
      if (!alaCarteModules.length) throw new BadRequestException('Aucun module valide');
    }
    if (!plan && !alaCarteModules.length) {
      throw new BadRequestException('Indiquez un plan ou au moins un module');
    }

    const currency = plan?.currency || alaCarteModules[0]?.currency || 'USD';
    const billingPeriod = dto.billingPeriod || plan?.billingPeriod || BillingPeriod.MONTHLY;
    const amount = money((plan?.price || 0) + alaCarteModules.reduce((s, m) => s + Number(m.price || 0), 0));

    // Créer puis activer directement
    const sub = await this.subs.save(this.subs.create({
      companyId: dto.companyId,
      planId: plan?.id || null,
      status: SubscriptionStatus.PENDING,
      currency,
      autoRenew: dto.autoRenew ?? false,
    }));
    await this.activateSubscription(sub, billingPeriod, alaCarteModules, dto.months);

    // Trace d'un paiement MANUEL (attribution admin)
    await this.payments.save(this.payments.create({
      companyId: dto.companyId,
      subscriptionId: sub.id,
      amount,
      currency,
      method: PaymentMethod.MANUAL,
      provider: 'ADMIN_GRANT',
      status: SubscriptionPaymentStatus.PAID,
      reference: grantedByUserId ? `grant:${grantedByUserId}` : 'grant',
      periodStart: sub.startAt,
      periodEnd: sub.endAt,
    }));

    return this.mySubscription(dto.companyId);
  }
}
