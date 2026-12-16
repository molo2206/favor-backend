import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, IsNull, Repository } from 'typeorm';
import { ProspectEntity } from '../prospects/entities/prospect.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { OpportunityEntity } from '../opportunities/entities/opportunity.entity';
import { ContractEntity } from '../contracts/entities/contract.entity';
import { QuotationEntity } from '../quotations/entities/quotation.entity';
import { OpportunityStage } from '../common/enums/opportunity-stage.enum';
import { CustomerStatus } from '../common/enums/customer.enum';
import { QuotationStatus } from '../common/enums/quotation-status.enum';
import { I18nService } from 'src/libs/common/src';
import { BranchScopeHelper } from 'src/branch-context/branch-scope.helper';

@Injectable()
export class CommercialDashboardService {
    constructor(
        @InjectRepository(ProspectEntity)
        private readonly prospectRepo: Repository<ProspectEntity>,

        @InjectRepository(CustomerEntity)
        private readonly customerRepo: Repository<CustomerEntity>,

        @InjectRepository(OpportunityEntity)
        private readonly opportunityRepo: Repository<OpportunityEntity>,

        @InjectRepository(QuotationEntity)
        private readonly quotationRepo: Repository<QuotationEntity>,

        @InjectRepository(ContractEntity)
        private readonly contractRepo: Repository<ContractEntity>,

        private readonly i18nService: I18nService,

        private readonly branchScope: BranchScopeHelper,
    ) { }

    // ============================================================
    // 📊 GET FULL DASHBOARD (tout en 1 seul appel)
    // ============================================================
    async getDashboard(
        companyId?: string,
        assignedToId?: string,
        startDate?: string,
        endDate?: string,
        topLimit: number = 5,
        lang: string = 'fr',
        user?: any,
    ): Promise<{ message: string; data: any }> {
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        // 🏢 Branche de l'utilisateur : principale → voit tout ; sinon filtré sur sa branche.
        const scope = user
            ? await this.branchScope.resolve(user)
            : { isMain: true, branchId: null as string | null };
        const scoped = !!scope.branchId; // ⚠️ filtre même pour la branche principale
        const branchParams = scoped ? { __scopeB: scope.branchId } : {};
        /** Condition branche chaînable pour un alias/colonne (no-op « 1=1 » si voit tout). */
        const branchCond = (alias: string, col: string) =>
            scoped ? `(${alias}.${col} = :__scopeB OR ${alias}.${col} IS NULL)` : '1=1';
        /** Transforme un `where` de count en condition branche (OR sur NULL legacy). */
        const scopedWhere = (base: any, col: string) => {
            if (!scope.branchId) return base;
            return [
                { ...base, [col]: scope.branchId },
                { ...base, [col]: IsNull() },
            ];
        };

        // 🔹 Période
        const parsedStartDate = startDate ? new Date(startDate) : startOfMonth;
        const parsedEndDate = endDate ? new Date(endDate) : now;
        const adjustedEndDate = new Date(parsedEndDate);
        adjustedEndDate.setDate(adjustedEndDate.getDate() + 1);

        // 🔹 Filtres
        const prospectWhere: any = {};
        const customerWhere: any = {};
        if (companyId) {
            prospectWhere.companyId = companyId;
            customerWhere.companyId = companyId;
        }

        // ============================================================
        // 1️⃣ KPIs GLOBAUX
        // ============================================================
        const [
            totalProspects,
            newProspectsThisMonth,
            totalCustomers,
            activeCustomers,
            newCustomersThisMonth,
            openOpportunities,
            wonOpportunities,
            lostOpportunities,
            sentQuotations,
            acceptedQuotations,
            contractValueRaw,
        ] = await Promise.all([
            this.prospectRepo.count({ where: scopedWhere(prospectWhere, 'branchId') }),
            this.prospectRepo.count({
                where: scopedWhere({ ...prospectWhere, createdAt: Between(startOfMonth, now) }, 'branchId'),
            }),
            this.customerRepo.count({ where: scopedWhere(customerWhere, 'branchId') }),
            this.customerRepo.count({
                where: scopedWhere({ ...customerWhere, status: CustomerStatus.ACTIVE }, 'branchId'),
            }),
            this.customerRepo.count({
                where: scopedWhere({ ...customerWhere, createdAt: Between(startOfMonth, now) }, 'branchId'),
            }),
            this.opportunityRepo
                .createQueryBuilder('o')
                .where('o.stage NOT IN (:...closed)', {
                    closed: [OpportunityStage.WON, OpportunityStage.LOST],
                })
                .andWhere(
                    companyId
                        ? 'o.customerId IN (SELECT id FROM commercial_customers WHERE companyId = :companyId)'
                        : '1=1',
                    companyId ? { companyId } : {},
                )
                .andWhere(branchCond('o', 'processingBranchId'), branchParams)
                .getCount(),
            this.opportunityRepo
                .createQueryBuilder('o')
                .where('o.stage = :stage', { stage: OpportunityStage.WON })
                .andWhere(
                    companyId
                        ? 'o.customerId IN (SELECT id FROM commercial_customers WHERE companyId = :companyId)'
                        : '1=1',
                    companyId ? { companyId } : {},
                )
                .andWhere(branchCond('o', 'processingBranchId'), branchParams)
                .getCount(),
            this.opportunityRepo
                .createQueryBuilder('o')
                .where('o.stage = :stage', { stage: OpportunityStage.LOST })
                .andWhere(
                    companyId
                        ? 'o.customerId IN (SELECT id FROM commercial_customers WHERE companyId = :companyId)'
                        : '1=1',
                    companyId ? { companyId } : {},
                )
                .andWhere(branchCond('o', 'processingBranchId'), branchParams)
                .getCount(),
            this.quotationRepo.count({ where: scopedWhere({ status: QuotationStatus.SENT }, 'processingBranchId') }),
            this.quotationRepo.count({ where: scopedWhere({ status: QuotationStatus.ACCEPTED }, 'processingBranchId') }),
            this.contractRepo
                .createQueryBuilder('c')
                .select('SUM(c.amount)', 'total')
                .where('c.status = :s', { s: 'ACTIVE' })
                .andWhere(branchCond('c', 'processingBranchId'), branchParams)
                .getRawOne(),
        ]);

        // ============================================================
        // 2️⃣ PIPELINE PAR STAGE
        // ============================================================
        const pipelineRaw = await this.opportunityRepo
            .createQueryBuilder('o')
            .select('o.stage', 'stage')
            .addSelect('COUNT(o.id)', 'count')
            .addSelect('SUM(o.amount)', 'amount')
            .addSelect('AVG(o.probability)', 'avgProbability')
            .addSelect('o.currency', 'currency')
            .where('o.stage NOT IN (:...closed)', {
                closed: [OpportunityStage.WON, OpportunityStage.LOST],
            })
            .andWhere(branchCond('o', 'processingBranchId'), branchParams)
            .groupBy('o.stage')
            .addGroupBy('o.currency')
            .orderBy('o.stage', 'ASC')
            .getRawMany();

        const pipeline = pipelineRaw.map((p) => ({
            stage: p.stage,
            count: Number(p.count),
            amount: Number(p.amount || 0),
            avgProbability: Number(Number(p.avgProbability || 0).toFixed(2)),
            currency: p.currency || 'USD',
        }));

        const pipelineValue = pipeline.reduce((sum, p) => sum + p.amount, 0);

        // ============================================================
        // 3️⃣ VENTES PAR COMMERCIAL
        // ============================================================
        const salesByRepRaw = await this.opportunityRepo
            .createQueryBuilder('o')
            .leftJoin('o.assignedTo', 'salesRep')
            .select('o.assignedToId', 'salesRepId')
            .addSelect('salesRep.fullName', 'salesRepName')
            .addSelect('salesRep.email', 'salesRepEmail')
            .addSelect('COUNT(o.id)', 'wonCount')
            .addSelect('SUM(o.amount)', 'totalAmount')
            .addSelect('o.currency', 'currency')
            .where('o.stage = :stage', { stage: OpportunityStage.WON })
            .andWhere(branchCond('o', 'processingBranchId'), branchParams)
            .groupBy('o.assignedToId')
            .addGroupBy('salesRep.fullName')
            .addGroupBy('salesRep.email')
            .addGroupBy('o.currency')
            .orderBy('SUM(o.amount)', 'DESC')
            .getRawMany();

        const salesByRep = salesByRepRaw.map((s) => ({
            salesRepId: s.salesRepId,
            salesRepName: s.salesRepName || 'Non assigné',
            salesRepEmail: s.salesRepEmail || null,
            wonCount: Number(s.wonCount),
            totalAmount: Number(s.totalAmount || 0),
            currency: s.currency || 'USD',
        }));

        // ============================================================
        // 4️⃣ TOP COMMERCIAUX
        // ============================================================
        const topSalesRepsRaw = await this.opportunityRepo
            .createQueryBuilder('o')
            .leftJoin('o.assignedTo', 'salesRep')
            .select('o.assignedToId', 'salesRepId')
            .addSelect('salesRep.fullName', 'salesRepName')
            .addSelect('COUNT(o.id)', 'wonCount')
            .addSelect('SUM(o.amount)', 'totalAmount')
            .where('o.stage = :stage', { stage: OpportunityStage.WON })
            .andWhere(branchCond('o', 'processingBranchId'), branchParams)
            .groupBy('o.assignedToId')
            .addGroupBy('salesRep.fullName')
            .orderBy('SUM(o.amount)', 'DESC')
            .limit(topLimit)
            .getRawMany();

        const topSalesReps = topSalesRepsRaw.map((t, index) => ({
            rank: index + 1,
            salesRepId: t.salesRepId,
            salesRepName: t.salesRepName || 'Non assigné',
            wonCount: Number(t.wonCount),
            totalAmount: Number(t.totalAmount || 0),
        }));

        // ============================================================
        // 5️⃣ PERFORMANCE PAR PÉRIODE
        // ============================================================
        const wonOpportunitiesInPeriod = await this.opportunityRepo
            .createQueryBuilder('o')
            .select('COUNT(o.id)', 'count')
            .addSelect('SUM(o.amount)', 'totalAmount')
            .addSelect('o.currency', 'currency')
            .where('o.stage = :stage', { stage: OpportunityStage.WON })
            .andWhere('o.createdAt BETWEEN :start AND :end', {
                start: parsedStartDate,
                end: adjustedEndDate,
            })
            .andWhere(branchCond('o', 'processingBranchId'), branchParams)
            .groupBy('o.currency')
            .getRawMany();

        const newProspectsInPeriod = await this.prospectRepo.count({
            where: scopedWhere({ createdAt: Between(parsedStartDate, adjustedEndDate) }, 'branchId'),
        });

        const newCustomersInPeriod = await this.customerRepo.count({
            where: scopedWhere({ createdAt: Between(parsedStartDate, adjustedEndDate) }, 'branchId'),
        });

        const newContractsInPeriod = await this.contractRepo
            .createQueryBuilder('c')
            .select('COUNT(c.id)', 'count')
            .addSelect('SUM(c.amount)', 'totalAmount')
            .where('c.createdAt BETWEEN :start AND :end', {
                start: parsedStartDate,
                end: adjustedEndDate,
            })
            .andWhere(branchCond('c', 'processingBranchId'), branchParams)
            .getRawOne();

        // ============================================================
        // 6️⃣ CALCUL DES KPIs
        // ============================================================
        const totalOpportunities =
            openOpportunities + wonOpportunities + lostOpportunities;

        const conversionRate =
            totalOpportunities > 0
                ? Number(((wonOpportunities / totalOpportunities) * 100).toFixed(2))
                : 0;

        const totalQuotations = sentQuotations + acceptedQuotations;

        const quotationAcceptanceRate =
            totalQuotations > 0
                ? Number(((acceptedQuotations / totalQuotations) * 100).toFixed(2))
                : 0;

        // ============================================================
        // ✅ RÉPONSE CONSOLIDÉE
        // ============================================================
        return {
            message: await this.i18nService.translate('dashboard.retrieved', lang),
            data: {
                // 🔹 KPIs globaux
                stats: {
                    totalProspects,
                    newProspectsThisMonth,
                    totalCustomers,
                    activeCustomers,
                    newCustomersThisMonth,
                    openOpportunities,
                    wonOpportunities,
                    lostOpportunities,
                    totalOpportunities,
                    sentQuotations,
                    acceptedQuotations,
                    totalQuotations,
                    quotationAcceptanceRate,
                    totalContractValue: Number(contractValueRaw?.total || 0),
                    pipelineValue: Number(pipelineValue.toFixed(2)),
                    conversionRate,
                },

                // 🔹 Pipeline
                pipeline,

                // 🔹 Ventes par commercial
                salesByRep,

                // 🔹 Top commerciaux
                topSalesReps,

                // 🔹 Performance sur période
                performance: {
                    period: {
                        start: parsedStartDate,
                        end: parsedEndDate,
                    },
                    wonOpportunities: wonOpportunitiesInPeriod.map((w) => ({
                        count: Number(w.count),
                        totalAmount: Number(w.totalAmount || 0),
                        currency: w.currency || 'USD',
                    })),
                    newProspects: newProspectsInPeriod,
                    newCustomers: newCustomersInPeriod,
                    newContracts: {
                        count: Number(newContractsInPeriod?.count || 0),
                        totalAmount: Number(newContractsInPeriod?.totalAmount || 0),
                    },
                },
            },
        };
    }
}