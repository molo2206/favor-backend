import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { LtaCityRateEntity } from './entities/lta-city-rate.entity';
import { LtaChargeTypeEntity } from './entities/lta-charge-type.entity';
import { LtaChargeEntity } from './entities/lta-charge.entity';
import { LtaChargeAllocation, LtaChargeScope, LTA_RATE_ALL_MODES } from './lta-accounting.enums';
import {
  ApplyLtaChargeDto, ApplyLtaChargesBulkDto, CreateLtaChargeTypeDto, CreateLtaRateDto, LtaAccountingSummaryDto,
  UpdateLtaChargeDto, UpdateLtaChargeTypeDto, UpdateLtaRateDto,
} from './dto/lta-accounting.dto';

/** Utilisateur connecté (champs utiles ici) */
type Actor = { id: string; role?: string | null; activeCompanyId?: string | null };

type LtaRow = {
  id: string; ltaNumber: string; sub_lta: number | boolean; Issued_byId: string; currency: string;
  type: string; destination: string; externalLtaNumber: string | null; issueDate: any;
  /** Entreprise dont les tarifs s'appliquent : l'émettrice de la LTA ; pour une sous-LTA, l'émettrice de sa LTA MÈRE */
  rateCompanyId?: string;
  masterLtaId?: string | null;
};

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Ville d'un shipment ou d'un tarif → clé de rapprochement (1re partie avant la virgule, sans accents ni majuscules) */
export function cityKey(value?: string | null): string {
  return String(value ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

const cityLabel = (value?: string | null) => String(value ?? '').split(',')[0].trim();

@Injectable()
export class LtaAccountingService {
  constructor(
    @InjectRepository(LtaCityRateEntity) private readonly rateRepo: Repository<LtaCityRateEntity>,
    @InjectRepository(LtaChargeTypeEntity) private readonly typeRepo: Repository<LtaChargeTypeEntity>,
    @InjectRepository(LtaChargeEntity) private readonly chargeRepo: Repository<LtaChargeEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // ============================================================
  // ACCÈS
  // ============================================================
  private isSuper(user?: Actor | null): boolean {
    return ['SUPER_ADMIN', 'SUPER ADMIN'].includes(String(user?.role ?? ''));
  }

  private assertSuper(user: Actor) {
    if (!this.isSuper(user)) throw new ForbiddenException('Seul un SUPER_ADMIN peut gérer le catalogue des charges.');
  }

  /** Entreprise concernée : l'entreprise active ; un SUPER_ADMIN peut en préciser une autre */
  private companyOf(user: Actor, requested?: string | null): string {
    const id = this.isSuper(user) && requested ? requested : user.activeCompanyId;
    if (!id) throw new BadRequestException('Aucune entreprise active : sélectionnez votre entreprise.');
    return id;
  }

  /**
   * Pour une sous-LTA : l'entreprise qui a émis la LTA MÈRE (ses tarifs s'appliquent).
   * La LTA mère est retrouvée par externalLtaNumber (= numéro de la LTA mère).
   */
  private async withRateOwner(lta: LtaRow): Promise<LtaRow> {
    lta.rateCompanyId = lta.Issued_byId;
    lta.masterLtaId = null;
    if (Number(lta.sub_lta) && lta.externalLtaNumber) {
      const m = (await this.dataSource.query('SELECT id, Issued_byId FROM lta WHERE ltaNumber = ? LIMIT 1', [lta.externalLtaNumber]))[0];
      if (m) { lta.rateCompanyId = m.Issued_byId; lta.masterLtaId = m.id; }
    }
    return lta;
  }

  /**
   * LTA dont la comptabilité est demandée. Accès : l'entreprise qui a émis la LTA,
   * pour une sous-LTA aussi l'entreprise qui a émis la LTA mère, et le SUPER_ADMIN.
   */
  private async loadLta(ltaId: string, user: Actor): Promise<LtaRow> {
    const rows: LtaRow[] = await this.dataSource.query(
      'SELECT id, ltaNumber, sub_lta, Issued_byId, currency, type, destination, externalLtaNumber, issueDate FROM lta WHERE id = ? LIMIT 1',
      [ltaId],
    );
    const lta = rows[0];
    if (!lta) throw new NotFoundException('LTA introuvable.');
    await this.withRateOwner(lta);
    const me = user.activeCompanyId;
    if (!this.isSuper(user) && me !== lta.Issued_byId && me !== lta.rateCompanyId) {
      throw new ForbiddenException("Seule l'entreprise qui a émis cette LTA (ou sa LTA mère) peut voir et gérer sa comptabilité.");
    }
    return lta;
  }

  // ============================================================
  // 💰 TARIFS : gain par kg et par ville (propres à chaque entreprise)
  // ============================================================
  async listRates(user: Actor, companyId?: string) {
    const cid = this.companyOf(user, companyId);
    const data = await this.rateRepo.find({ where: { companyId: cid }, order: { cityName: 'ASC', transportMode: 'ASC' } });
    return { message: 'Tarifs par ville.', data };
  }

  async createRate(dto: CreateLtaRateDto, user: Actor) {
    const cid = this.companyOf(user, dto.companyId);
    const city = (await this.dataSource.query('SELECT id, name FROM cities WHERE id = ? LIMIT 1', [dto.cityId]))[0];
    if (!city) throw new NotFoundException('Ville introuvable.');
    const mode = dto.transportMode || LTA_RATE_ALL_MODES;
    const exists = await this.rateRepo.findOne({ where: { companyId: cid, cityId: dto.cityId, transportMode: mode } });
    if (exists) throw new ConflictException(`Un tarif existe déjà pour ${city.name} (${mode}) : modifiez-le.`);
    const saved = await this.rateRepo.save(
      this.rateRepo.create({
        companyId: cid,
        cityId: city.id,
        cityName: city.name,
        transportMode: mode,
        ratePerKg: dto.ratePerKg,
        isActive: dto.isActive ?? true,
        createdById: user.id,
      }),
    );
    return { message: 'Tarif enregistré.', data: saved };
  }

  private async loadRate(id: string, user: Actor) {
    const rate = await this.rateRepo.findOne({ where: { id } });
    if (!rate) throw new NotFoundException('Tarif introuvable.');
    if (!this.isSuper(user) && rate.companyId !== user.activeCompanyId) throw new ForbiddenException("Ce tarif appartient à une autre entreprise.");
    return rate;
  }

  async updateRate(id: string, dto: UpdateLtaRateDto, user: Actor) {
    const rate = await this.loadRate(id, user);
    if (dto.transportMode && dto.transportMode !== rate.transportMode) {
      const dup = await this.rateRepo.findOne({ where: { companyId: rate.companyId, cityId: rate.cityId, transportMode: dto.transportMode } });
      if (dup) throw new ConflictException(`Un tarif existe déjà pour ${rate.cityName} (${dto.transportMode}).`);
      rate.transportMode = dto.transportMode;
    }
    if (dto.ratePerKg !== undefined) rate.ratePerKg = dto.ratePerKg;
    if (dto.isActive !== undefined) rate.isActive = dto.isActive;
    return { message: 'Tarif modifié.', data: await this.rateRepo.save(rate) };
  }

  async deleteRate(id: string, user: Actor) {
    const rate = await this.loadRate(id, user);
    await this.rateRepo.delete({ id: rate.id });
    return { message: 'Tarif supprimé.', data: { id } };
  }

  // ============================================================
  // 📋 CATALOGUE DES CHARGES (SUPER_ADMIN)
  // ============================================================
  async listChargeTypes(opts: { onlyActive?: boolean; scope?: string } = {}) {
    const qb = this.typeRepo.createQueryBuilder('t');
    if (opts.onlyActive) qb.andWhere('t.isActive = 1');
    if (opts.scope === 'LTA') qb.andWhere('t.appliesTo IN (:...s)', { s: [LtaChargeScope.LTA, LtaChargeScope.BOTH] });
    if (opts.scope === 'SUB_LTA') qb.andWhere('t.appliesTo IN (:...s)', { s: [LtaChargeScope.SUB_LTA, LtaChargeScope.BOTH] });
    qb.orderBy('t.position', 'ASC').addOrderBy('t.name', 'ASC');
    return { message: 'Catalogue des charges.', data: await qb.getMany() };
  }

  async createChargeType(dto: CreateLtaChargeTypeDto, user: Actor) {
    this.assertSuper(user);
    const saved = await this.typeRepo.save(
      this.typeRepo.create({
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        appliesTo: dto.appliesTo ?? LtaChargeScope.BOTH,
        isActive: dto.isActive ?? true,
        position: dto.position ?? 0,
        createdById: user.id,
      }),
    );
    return { message: 'Charge ajoutée au catalogue.', data: saved };
  }

  async updateChargeType(id: string, dto: UpdateLtaChargeTypeDto, user: Actor) {
    this.assertSuper(user);
    const t = await this.typeRepo.findOne({ where: { id } });
    if (!t) throw new NotFoundException('Charge introuvable dans le catalogue.');
    if (dto.name !== undefined) t.name = dto.name.trim();
    if (dto.description !== undefined) t.description = dto.description?.trim() || null;
    if (dto.appliesTo !== undefined) t.appliesTo = dto.appliesTo;
    if (dto.isActive !== undefined) t.isActive = dto.isActive;
    if (dto.position !== undefined) t.position = dto.position;
    return { message: 'Charge du catalogue modifiée.', data: await this.typeRepo.save(t) };
  }

  /** Supprimer une charge du catalogue : les charges déjà appliquées aux LTA sont conservées (nom copié) */
  async deleteChargeType(id: string, user: Actor) {
    this.assertSuper(user);
    const used = await this.chargeRepo.count({ where: { chargeTypeId: id } });
    if (used > 0) {
      await this.typeRepo.update({ id }, { isActive: false });
      return { message: `Charge utilisée sur ${used} LTA : elle est désactivée (les LTA déjà traitées la gardent).`, data: { id, deactivated: true } };
    }
    await this.typeRepo.delete({ id });
    return { message: 'Charge supprimée du catalogue.', data: { id, deleted: true } };
  }

  // ============================================================
  // 🧾 CHARGES APPLIQUÉES À UNE LTA / SOUS-LTA
  // ============================================================
  async listCharges(ltaId: string, user: Actor) {
    await this.loadLta(ltaId, user);
    const data = await this.chargeRepo.find({ where: { ltaId }, order: { createdAt: 'ASC' } });
    return { message: 'Charges de la LTA.', data };
  }

  async applyCharge(ltaId: string, dto: ApplyLtaChargeDto, user: Actor) {
    const out = await this.applyCharges(ltaId, { charges: [dto] }, user);
    return { message: 'Charge appliquée.', data: out.data[0] };
  }

  /** Applique une ou plusieurs charges à une LTA / sous-LTA : tout est vérifié d'abord, puis tout est enregistré ensemble */
  async applyCharges(ltaId: string, dto: ApplyLtaChargesBulkDto, user: Actor) {
    const lta = await this.loadLta(ltaId, user);
    const isSub = !!Number(lta.sub_lta);
    const ids = [...new Set(dto.charges.map((c) => c.chargeTypeId))];
    const types = await this.typeRepo.find({ where: { id: In(ids) } });
    const byId = new Map(types.map((t) => [t.id, t]));
    const rows = dto.charges.map((c, i) => {
      const t = byId.get(c.chargeTypeId);
      const n = dto.charges.length > 1 ? ` (ligne ${i + 1})` : '';
      if (!t || !t.isActive) throw new NotFoundException(`Charge introuvable ou désactivée dans le catalogue${n}.`);
      if (isSub && t.appliesTo === LtaChargeScope.LTA) throw new BadRequestException(`« ${t.name} » ne s'applique qu'aux LTA, pas aux sous-LTA${n}.`);
      if (!isSub && t.appliesTo === LtaChargeScope.SUB_LTA) throw new BadRequestException(`« ${t.name} » ne s'applique qu'aux sous-LTA${n}.`);
      const allocation = c.allocation ?? LtaChargeAllocation.BY_WEIGHT;
      if (allocation === LtaChargeAllocation.CITY && !c.cityName?.trim()) {
        throw new BadRequestException(`Précisez la ville (cityName) pour « ${t.name} », appliquée à une seule ville${n}.`);
      }
      return this.chargeRepo.create({
        ltaId: lta.id,
        companyId: lta.Issued_byId,
        chargeTypeId: t.id,
        label: t.name,
        amount: c.amount,
        allocation,
        cityName: allocation === LtaChargeAllocation.CITY ? cityLabel(c.cityName) : null,
        note: c.note?.trim() || null,
        createdById: user.id,
      });
    });
    const saved = await this.chargeRepo.manager.transaction((m) => m.save(rows));
    return { message: `${saved.length} charge(s) appliquée(s).`, data: saved };
  }

  private async loadCharge(ltaId: string, chargeId: string, user: Actor) {
    await this.loadLta(ltaId, user);
    const c = await this.chargeRepo.findOne({ where: { id: chargeId, ltaId } });
    if (!c) throw new NotFoundException('Charge introuvable sur cette LTA.');
    return c;
  }

  async updateCharge(ltaId: string, chargeId: string, dto: UpdateLtaChargeDto, user: Actor) {
    const c = await this.loadCharge(ltaId, chargeId, user);
    if (dto.amount !== undefined) c.amount = dto.amount;
    if (dto.allocation !== undefined) c.allocation = dto.allocation;
    if (dto.cityName !== undefined) c.cityName = dto.cityName ? cityLabel(dto.cityName) : null;
    if (dto.note !== undefined) c.note = dto.note?.trim() || null;
    if (c.allocation === LtaChargeAllocation.CITY && !c.cityName) throw new BadRequestException('Précisez la ville (cityName).');
    if (c.allocation !== LtaChargeAllocation.CITY) c.cityName = null;
    return { message: 'Charge modifiée.', data: await this.chargeRepo.save(c) };
  }

  async deleteCharge(ltaId: string, chargeId: string, user: Actor) {
    const c = await this.loadCharge(ltaId, chargeId, user);
    await this.chargeRepo.delete({ id: c.id });
    return { message: 'Charge retirée de la LTA.', data: { id: chargeId } };
  }

  // ============================================================
  // 📊 RÉSULTAT PAR VILLE
  // ============================================================
  async result(ltaId: string, user: Actor) {
    const lta = await this.loadLta(ltaId, user);
    // Tarifs : ceux de l'émettrice de la LTA ; pour une sous-LTA, ceux de l'émettrice de la LTA mère
    const rates = await this.rateRepo.find({ where: { companyId: lta.rateCompanyId || lta.Issued_byId, isActive: true } });
    return { message: 'Résultat de la LTA par ville.', data: await this.compute(lta, rates) };
  }

  /** Calcule le résultat d'une LTA — tous les montants sont en dollars (USD), sans conversion */
  private async compute(lta: LtaRow, rates: LtaCityRateEntity[]) {
    const cur = 'USD';
    const alerts: string[] = [];

    // Tarif applicable par ville : mode de transport exact d'abord, sinon « ALL »
    const rateByCity = new Map<string, LtaCityRateEntity>();
    for (const r of rates) {
      const k = cityKey(r.cityName);
      const current = rateByCity.get(k);
      const exact = r.transportMode === lta.type;
      if (!current || (exact && current.transportMode !== lta.type)) {
        if (exact || r.transportMode === LTA_RATE_ALL_MODES) rateByCity.set(k, r);
      }
    }

    // Shipments de la LTA, regroupés par ville d'arrivée
    const shipments: any[] = await this.dataSource.query(
      `SELECT s.id, s.trackingNumber, s.shippingTo, s.verifiedWeight, s.declaredWeight, pd.weight AS packageWeight
         FROM lta_shipments ls
         JOIN shipments s ON s.id = ls.shipmentId
         LEFT JOIN package_details pd ON pd.id = s.packageId
        WHERE ls.ltaId = ?`,
      [lta.id],
    );
    type City = { key: string; city: string; shipments: number; kg: number; missingWeight: number; rate: any; gain: number; charges: number; chargeLines: any[] };
    const cities = new Map<string, City>();
    const noWeight: string[] = [];
    for (const s of shipments) {
      const label = cityLabel(s.shippingTo) || cityLabel(lta.destination) || 'Ville non renseignée';
      const key = cityKey(label);
      let c = cities.get(key);
      if (!c) {
        c = { key, city: label, shipments: 0, kg: 0, missingWeight: 0, rate: null, gain: 0, charges: 0, chargeLines: [] };
        cities.set(key, c);
      }
      const w = [s.verifiedWeight, s.declaredWeight, s.packageWeight].map(Number).find((x) => x > 0) || 0;
      c.shipments += 1;
      c.kg += w;
      if (!w) { c.missingWeight += 1; noWeight.push(s.trackingNumber || s.id); }
    }
    if (noWeight.length) alerts.push(`${noWeight.length} shipment(s) sans poids (comptés 0 kg) : ${noWeight.slice(0, 10).join(', ')}${noWeight.length > 10 ? '…' : ''}`);

    // Gain par ville
    for (const c of cities.values()) {
      const r = rateByCity.get(c.key);
      if (!r) {
        alerts.push(Number(lta.sub_lta)
          ? `Aucun tarif pour ${c.city} chez l'entreprise de la LTA mère : gain compté à 0.`
          : `Aucun tarif pour ${c.city} : gain compté à 0. Ajoutez-le dans votre configuration.`);
        continue;
      }
      c.rate = { id: r.id, ratePerKg: Number(r.ratePerKg), transportMode: r.transportMode };
      c.gain = c.kg * Number(r.ratePerKg);
    }

    const totalKg = [...cities.values()].reduce((s, c) => s + c.kg, 0);
    const totalGain = [...cities.values()].reduce((s, c) => s + c.gain, 0);

    // Charges réparties par ville
    const charges: any[] = await this.chargeRepo.find({ where: { ltaId: lta.id }, order: { createdAt: 'ASC' } });
    let unallocated = 0;
    const chargeOut: any[] = [];
    for (const ch of charges) {
      // Montant fixe en dollars, réparti au prorata des kg (ou sur une seule ville)
      const amount = Number(ch.amount) || 0;
      const byCity: { city: string; amount: number }[] = [];
      let total = 0;
      const add = (c: City | null, value: number) => {
        total += value;
        if (c) {
          c.charges += value;
          c.chargeLines.push({ chargeId: ch.id, label: ch.label, amount: r2(value) });
          byCity.push({ city: c.city, amount: r2(value) });
        } else {
          unallocated += value;
        }
      };
      if (ch.allocation === LtaChargeAllocation.CITY) {
        const target = cities.get(cityKey(ch.cityName));
        if (!target) {
          alerts.push(`La charge « ${ch.label} » vise ${ch.cityName}, ville absente de cette LTA : comptée dans le total, sans ville.`);
          add(null, amount);
        } else {
          add(target, amount);
        }
      } else {
        const list = [...cities.values()];
        if (!list.length) add(null, amount);
        else if (totalKg <= 0) for (const c of list) add(c, amount / list.length); // aucun poids : parts égales
        else for (const c of list) add(c, amount * (c.kg / totalKg));
      }
      chargeOut.push({ ...ch, computedTotal: r2(total), byCity });
    }
    if (unallocated) alerts.push(`Charges sans ville : ${r2(unallocated)} ${cur}.`);

    const cityRows = [...cities.values()]
      .sort((a, b) => b.kg - a.kg)
      .map((c) => {
        const result = c.gain - c.charges;
        return {
          city: c.city,
          shipments: c.shipments,
          kg: r2(c.kg),
          missingWeight: c.missingWeight,
          rate: c.rate,
          gain: r2(c.gain),
          charges: r2(c.charges),
          chargeLines: c.chargeLines,
          result: r2(result),
          marginPercent: c.gain > 0 ? Math.round((result / c.gain) * 1000) / 10 : null,
        };
      });
    const totalCharges = cityRows.reduce((s, c) => s + c.charges, 0) + unallocated;
    const totalResult = totalGain - totalCharges;
    return {
      lta: {
        id: lta.id,
        ltaNumber: lta.ltaNumber,
        subLta: !!Number(lta.sub_lta),
        masterLtaNumber: Number(lta.sub_lta) ? lta.externalLtaNumber : null,
        issuedById: lta.Issued_byId,
        ratesCompanyId: lta.rateCompanyId || lta.Issued_byId,
        masterLtaId: lta.masterLtaId ?? null,
        transportMode: lta.type,
        destination: lta.destination,
        issueDate: lta.issueDate,
      },
      currency: cur,
      cities: cityRows,
      charges: chargeOut,
      totals: {
        shipments: shipments.length,
        kg: r2(totalKg),
        gain: r2(totalGain),
        charges: r2(totalCharges),
        unallocatedCharges: r2(unallocated),
        result: r2(totalResult),
        marginPercent: totalGain > 0 ? Math.round((totalResult / totalGain) * 1000) / 10 : null,
      },
      alerts,
    };
  }

  /** 📊 Résultat de toutes mes LTA sur une période, par ville (dans une seule devise) */
  async summary(dto: LtaAccountingSummaryDto, user: Actor) {
    const cid = this.companyOf(user, dto.companyId);
    const currency = 'USD';
    const limit = Math.min(1000, Math.max(1, Number(dto.limit) || 300));
    // Mes LTA + les sous-LTA de mes LTA mères (elles suivent mes tarifs)
    const where: string[] = ['(Issued_byId = ? OR (sub_lta = 1 AND externalLtaNumber IN (SELECT m.ltaNumber FROM lta m WHERE m.Issued_byId = ? AND m.sub_lta = 0)))'];
    const params: any[] = [cid, cid];
    if (dto.from) { where.push('issueDate >= ?'); params.push(dto.from.slice(0, 10)); }
    if (dto.to) { where.push('issueDate <= ?'); params.push(dto.to.slice(0, 10)); }
    if (dto.subLta === 'true') where.push('sub_lta = 1');
    if (dto.subLta === 'false') where.push('sub_lta = 0');
    const ltas: LtaRow[] = await this.dataSource.query(
      `SELECT id, ltaNumber, sub_lta, Issued_byId, currency, type, destination, externalLtaNumber, issueDate
         FROM lta WHERE ${where.join(' AND ')} ORDER BY issueDate DESC LIMIT ${limit}`,
      params,
    );
    const ratesCache = new Map<string, LtaCityRateEntity[]>();
    const ratesOf = async (companyId: string) => {
      if (!ratesCache.has(companyId)) ratesCache.set(companyId, await this.rateRepo.find({ where: { companyId, isActive: true } }));
      return ratesCache.get(companyId)!;
    };
    const byCity = new Map<string, { city: string; ltas: number; shipments: number; kg: number; gain: number; charges: number; result: number }>();
    const ltaRows: any[] = [];
    const alerts = new Set<string>();
    const totals = { ltas: ltas.length, shipments: 0, kg: 0, gain: 0, charges: 0, result: 0 };
    for (const l of ltas) {
      await this.withRateOwner(l);
      const r = await this.compute(l, await ratesOf(l.rateCompanyId || l.Issued_byId));
      r.alerts.forEach((a) => alerts.add(`${l.ltaNumber} : ${a}`));
      ltaRows.push({ ...r.lta, totals: r.totals, alerts: r.alerts.length });
      totals.shipments += r.totals.shipments;
      totals.kg += r.totals.kg;
      totals.gain += r.totals.gain;
      totals.charges += r.totals.charges;
      totals.result += r.totals.result;
      for (const c of r.cities) {
        const k = cityKey(c.city);
        const a = byCity.get(k) || { city: c.city, ltas: 0, shipments: 0, kg: 0, gain: 0, charges: 0, result: 0 };
        a.ltas += 1; a.shipments += c.shipments; a.kg += c.kg; a.gain += c.gain; a.charges += c.charges; a.result += c.result;
        byCity.set(k, a);
      }
    }
    const cities = [...byCity.values()]
      .map((c) => ({ ...c, kg: r2(c.kg), gain: r2(c.gain), charges: r2(c.charges), result: r2(c.result), marginPercent: c.gain > 0 ? Math.round((c.result / c.gain) * 1000) / 10 : null }))
      .sort((a, b) => b.result - a.result);
    return {
      message: 'Résultat des LTA par ville (USD).',
      data: {
        companyId: cid,
        currency,
        period: { from: dto.from ?? null, to: dto.to ?? null },
        totals: {
          ...totals,
          kg: r2(totals.kg), gain: r2(totals.gain), charges: r2(totals.charges), result: r2(totals.result),
          marginPercent: totals.gain > 0 ? Math.round((totals.result / totals.gain) * 1000) / 10 : null,
        },
        cities,
        ltas: ltaRows,
        alerts: [...alerts].slice(0, 200),
        truncated: ltas.length >= limit,
      },
    };
  }
}
