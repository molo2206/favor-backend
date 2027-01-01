import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, LessThanOrEqual, MoreThan } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { MealPlanEntity, MealPlanStatus } from './entities/meal-plan.entity';
import { MealPlanDayEntity, MealPlanDayStatus, MealPlanItem } from './entities/meal-plan-day.entity';
import {
  ConfirmMealPlanDayDto,
  CreateMealPlanDto,
  MealPlanDayDto,
  MealPlanItemDto,
  UpdateMealPlanDayDto,
  UpdateMealPlanDto,
} from './dto/meal-plan.dto';
import { Product } from 'src/products/entities/product.entity';
import { ProductStatus } from 'src/products/enum/product.status.enum';
import { ListingType } from 'src/products/enum/listing-type.enum';
import { CompanyEntity } from 'src/company/entities/company.entity';
import { CompanyType } from 'src/company/enum/type.company.enum';
import { UserEntity } from 'src/users/entities/user.entity';
import { UserRole } from 'src/users/enum/user-role-enum';
import { ProductAttributeService } from 'src/AttributGlobal/product-attribute.service';
import { PushNotificationHelper } from 'src/users/utility/helpers/push-notification.helper';
import { OrderService } from 'src/order/order.service';
import { CreateOrderDto } from 'src/order/dto/create-order.dto';
import { cleanCustomerNote } from 'src/order/utils/customer-note.util';
import { I18nService } from 'src/libs/common/src';

/**
 * 🍽️ PROGRAMME DE REPAS DE LA SEMAINE (commandes Restaurant) — 31/12/2026
 *
 *  • Le client programme ses repas : un jour, une heure, un restaurant, des plats, une note.
 *  • La veille au soir (19 h, heure de Goma) : notification « Confirmer, modifier ou refuser ? ».
 *  • Heure limite : le jour même à 9 h (ou 1 h avant le repas si c'est plus tôt).
 *  • Confirmer = la vraie commande Restaurant est créée par le circuit normal, et payée ce jour-là.
 *  • Pas de réponse avant l'heure limite → ce repas est annulé (rien n'est commandé ni payé).
 *  • Jusqu'à l'heure limite, le client peut toujours modifier, refuser ou revenir sur un refus.
 *  • Programme répété : chaque repas se reconduit la semaine suivante (modèle de départ).
 *
 *  .env (facultatif) :
 *    MEAL_PLAN_ENABLED=true            MEAL_PLAN_UTC_OFFSET=+02:00
 *    MEAL_PLAN_NOTIFY_HOUR=19          MEAL_PLAN_DEADLINE_HOUR=9
 *    MEAL_PLAN_MIN_LEAD_MINUTES=60     MEAL_PLAN_REMINDER_MINUTES=60 (0 = pas de rappel)
 *    MEAL_PLAN_MAX_DAYS_AHEAD=30
 */
const OFFSET = process.env.MEAL_PLAN_UTC_OFFSET || '+02:00';
const NOTIFY_HOUR = Math.min(23, Math.max(0, Number(process.env.MEAL_PLAN_NOTIFY_HOUR ?? 19)));
const DEADLINE_HOUR = Math.min(23, Math.max(0, Number(process.env.MEAL_PLAN_DEADLINE_HOUR ?? 9)));
const MIN_LEAD_MIN = Math.max(0, Number(process.env.MEAL_PLAN_MIN_LEAD_MINUTES ?? 60));
const REMINDER_MIN = Math.max(0, Number(process.env.MEAL_PLAN_REMINDER_MINUTES ?? 60));
const MAX_DAYS_AHEAD = Math.max(1, Number(process.env.MEAL_PLAN_MAX_DAYS_AHEAD ?? 30));
const OPEN_STATUSES = [MealPlanDayStatus.SCHEDULED, MealPlanDayStatus.NOTIFIED, MealPlanDayStatus.SKIPPED];
const CLIENT_CHANNELS = ['mobile', 'web'];

// ---------- Heures locales (Goma / Kinshasa) ----------
function localDateTime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00${OFFSET}`);
}
function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function offsetMinutes(): number {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(OFFSET);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 120;
}
function todayLocal(now = new Date()): string {
  return new Date(now.getTime() + offsetMinutes() * 60000).toISOString().slice(0, 10);
}
function weekdayIndex(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}
function hh(h: number) {
  return `${String(h).padStart(2, '0')}:00`;
}
/** Notification la veille au soir ; heure limite le jour même (ou 1 h avant le repas) */
function scheduleTimes(date: string, mealTime: string) {
  const notifyAt = localDateTime(addDays(date, -1), hh(NOTIFY_HOUR));
  const byHour = localDateTime(date, hh(DEADLINE_HOUR));
  const byMeal = new Date(localDateTime(date, mealTime).getTime() - MIN_LEAD_MIN * 60000);
  const deadlineAt = byHour < byMeal ? byHour : byMeal;
  return { notifyAt: notifyAt < deadlineAt ? notifyAt : deadlineAt, deadlineAt };
}
/** Heure lisible : 09h00 en français, 09:00 dans les autres langues */
function fmtTime(d: Date, lang = 'fr'): string {
  const l = new Date(d.getTime() + offsetMinutes() * 60000);
  const sep = String(lang).startsWith('fr') ? 'h' : ':';
  return `${String(l.getUTCHours()).padStart(2, '0')}${sep}${String(l.getUTCMinutes()).padStart(2, '0')}`;
}
function fmtMeal(time: string, lang = 'fr'): string {
  return String(lang).startsWith('fr') ? time.replace(':', 'h') : time;
}

@Injectable()
export class MealPlanService {
  private readonly logger = new Logger(MealPlanService.name);
  private running = false;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly productAttributeService: ProductAttributeService,
    private readonly push: PushNotificationHelper,
    @Inject(forwardRef(() => OrderService))
    private readonly orderService: OrderService,
    private readonly i18n: I18nService,
  ) { }

  /** Traduction (fichiers locales/<langue>/meal_plan.json) */
  private t(key: string, lang: string, params?: Record<string, any>) {
    return this.i18n.translate(`meal_plan.${key}`, lang, params);
  }
  private lang(user: UserEntity | null | undefined): string {
    return this.i18n.normalizeLang((user as any)?.preferredLanguage || 'fr');
  }
  private weekday(date: string, lang: string) {
    return this.t(`weekday_${weekdayIndex(date)}`, lang);
  }

  private get plans() {
    return this.dataSource.getRepository(MealPlanEntity);
  }
  private get days() {
    return this.dataSource.getRepository(MealPlanDayEntity);
  }

  // ============================================================
  // CLIENT
  // ============================================================

  async create(dto: CreateMealPlanDto, user: UserEntity) {
    const lang = this.lang(user);
    await this.assertAddress(dto.addressUserId, user.id, lang);
    const keys = new Set<string>();
    for (const d of dto.days) {
      const k = `${d.date} ${d.mealTime}`;
      if (keys.has(k)) throw new BadRequestException(this.t('duplicate_slot', lang, { date: d.date, time: d.mealTime }));
      keys.add(k);
    }
    const prepared: Awaited<ReturnType<MealPlanService['prepareDay']>>[] = [];
    for (const d of dto.days) prepared.push(await this.prepareDay(d, user, dto.addressUserId));

    const plan = await this.dataSource.transaction(async (m) => {
      const p = await m.save(
        MealPlanEntity,
        m.create(MealPlanEntity, {
          userId: user.id,
          title: dto.title?.trim() || this.t('default_title', lang),
          status: MealPlanStatus.ACTIVE,
          repeatWeekly: !!dto.repeatWeekly,
          addressUserId: dto.addressUserId,
          lang,
        }),
      );
      for (const d of prepared) {
        await m.save(MealPlanDayEntity, m.create(MealPlanDayEntity, { ...d, mealPlanId: p.id, userId: user.id, seriesId: uuidv4() }));
      }
      return p;
    });
    return { message: this.t('created', lang), data: await this.view(plan.id, user) };
  }

  async listMine(user: UserEntity) {
    const lang = this.lang(user);
    const plans = await this.plans.find({ where: { userId: user.id }, order: { createdAt: 'DESC' }, take: 50 });
    const today = todayLocal();
    const out: any[] = [];
    for (const p of plans) {
      const upcoming = await this.days.find({
        where: { mealPlanId: p.id, date: MoreThan(addDays(today, -1)) },
        order: { date: 'ASC', mealTime: 'ASC' },
        take: 21,
      });
      out.push({ ...p, upcomingDays: await this.decorate(upcoming, lang) });
    }
    return { message: this.t('list_title', lang), data: out };
  }

  async getOne(id: string, user: UserEntity) {
    return { message: this.t('plan_title', this.lang(user)), data: await this.view(id, user) };
  }

  async update(id: string, dto: UpdateMealPlanDto, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.ownPlan(id, user);
    if (plan.status === MealPlanStatus.ENDED) throw new BadRequestException(this.t('plan_ended', lang));
    const patch: Partial<MealPlanEntity> = {};
    if (dto.title !== undefined) patch.title = dto.title.trim() || plan.title;
    if (dto.repeatWeekly !== undefined) patch.repeatWeekly = dto.repeatWeekly;
    if (dto.addressUserId) {
      await this.assertAddress(dto.addressUserId, user.id, lang);
      patch.addressUserId = dto.addressUserId;
    }
    await this.plans.update({ id }, patch);
    return { message: this.t('plan_updated', lang), data: await this.view(id, user) };
  }

  async addDay(id: string, dto: MealPlanDayDto, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.ownPlan(id, user);
    if (plan.status === MealPlanStatus.ENDED) throw new BadRequestException(this.t('plan_ended', lang));
    await this.assertFreeSlot(plan.id, dto.date, dto.mealTime, lang);
    const d = await this.prepareDay(dto, user, plan.addressUserId);
    await this.days.save(this.days.create({ ...d, mealPlanId: plan.id, userId: user.id, seriesId: uuidv4() }));
    return { message: this.t('day_added', lang), data: await this.view(id, user) };
  }

  async updateDay(id: string, dayId: string, dto: UpdateMealPlanDayDto, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.ownPlan(id, user);
    const day = await this.openDay(plan, dayId, lang);
    const mealTime = dto.mealTime ?? day.mealTime;
    if (mealTime !== day.mealTime) await this.assertFreeSlot(plan.id, day.date, mealTime, lang, day.id);

    const companyId = dto.companyId ?? day.companyId;
    const items = dto.items ?? (companyId !== day.companyId ? null : day.items);
    if (!items) throw new BadRequestException(this.t('change_restaurant_needs_items', lang));
    if (dto.addressUserId) await this.assertAddress(dto.addressUserId, user.id, lang);

    const prepared = await this.prepareDay(
      {
        date: day.date,
        mealTime,
        companyId,
        items: items as MealPlanItemDto[],
        customerNote: dto.customerNote !== undefined ? dto.customerNote : day.customerNote ?? undefined,
        addressUserId: dto.addressUserId ?? day.addressUserId ?? undefined,
      },
      user,
      plan.addressUserId,
    );
    const patch: any = {
      mealTime: prepared.mealTime,
      companyId: prepared.companyId,
      items: prepared.items,
      customerNote: prepared.customerNote,
      addressUserId: prepared.addressUserId,
      estimatedTotal: prepared.estimatedTotal,
      currency: prepared.currency,
      notifyAt: prepared.notifyAt,
      deadlineAt: prepared.deadlineAt,
      respondedAt: new Date(),
    };
    // Un repas refusé puis modifié redevient « à confirmer »
    if (day.status === MealPlanDayStatus.SKIPPED) patch.status = day.notifiedAt ? MealPlanDayStatus.NOTIFIED : MealPlanDayStatus.SCHEDULED;
    await this.days.update({ id: day.id }, patch);

    if (dto.applyToFollowingWeeks) {
      const base = { baseItems: prepared.items, baseNote: prepared.customerNote, baseMealTime: prepared.mealTime, baseCompanyId: prepared.companyId };
      await this.days.update({ seriesId: day.seriesId }, base);
      // Les semaines suivantes déjà créées et encore modifiables reprennent le nouveau choix
      const later = await this.days.find({ where: { seriesId: day.seriesId, date: MoreThan(day.date), status: In(OPEN_STATUSES) } });
      for (const l of later) {
        const t = scheduleTimes(l.date, prepared.mealTime);
        await this.days.update({ id: l.id }, { ...base, items: prepared.items, customerNote: prepared.customerNote, mealTime: prepared.mealTime, companyId: prepared.companyId, estimatedTotal: prepared.estimatedTotal, currency: prepared.currency, ...t } as any).catch(() => undefined);
      }
    }
    return { message: this.t('day_updated', lang), data: await this.dayView(day.id, lang) };
  }

  async removeDay(id: string, dayId: string, allWeeks: boolean, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.ownPlan(id, user);
    const day = await this.openDay(plan, dayId, lang);
    await this.days.update({ id: day.id }, { status: MealPlanDayStatus.CANCELLED, respondedAt: new Date() });
    if (allWeeks) {
      await this.days.update({ seriesId: day.seriesId }, { repeatEnabled: false });
      await this.days.update({ seriesId: day.seriesId, date: MoreThan(day.date), status: In(OPEN_STATUSES) }, { status: MealPlanDayStatus.CANCELLED });
    }
    return { message: this.t(allWeeks ? 'day_removed_all_weeks' : 'day_removed', lang), data: await this.view(id, user) };
  }

  async skipDay(id: string, dayId: string, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.ownPlan(id, user);
    const day = await this.openDay(plan, dayId, lang);
    await this.days.update({ id: day.id }, { status: MealPlanDayStatus.SKIPPED, respondedAt: new Date() });
    return {
      message: this.t('day_skipped', lang, { weekday: this.weekday(day.date, lang), deadline: fmtTime(day.deadlineAt, lang) }),
      data: await this.dayView(day.id, lang),
    };
  }

  async confirmDay(id: string, dayId: string, dto: ConfirmMealPlanDayDto, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.ownPlan(id, user);
    if (plan.status !== MealPlanStatus.ACTIVE) throw new BadRequestException(this.t('plan_not_active', lang));
    const day = await this.openDay(plan, dayId, lang);

    // Réservé : un seul passage (deux appuis rapides ne créent pas deux commandes)
    const lock = await this.dataSource.query(
      'UPDATE meal_plan_days SET status = ?, respondedAt = NOW(6), updatedAt = NOW(6) WHERE id = ? AND status IN (?, ?, ?)',
      [MealPlanDayStatus.CONFIRMING, day.id, ...OPEN_STATUSES],
    );
    if (!Number(lock?.affectedRows ?? 0)) throw new BadRequestException(this.t('already_confirming', lang));

    try {
      // Prix et disponibilité revérifiés au moment de confirmer
      const fresh = await this.prepareDay(
        { date: day.date, mealTime: day.mealTime, companyId: day.companyId, items: day.items as any, customerNote: day.customerNote ?? undefined, addressUserId: day.addressUserId ?? undefined },
        user,
        plan.addressUserId,
        { skipDeadline: true },
      );
      const fullUser = await this.dataSource.getRepository(UserEntity).findOne({ where: { id: user.id } });
      if (!fullUser) throw new NotFoundException(this.t('user_not_found', lang));

      const orderDto = {
        ...this.paymentFields(dto),
        type: CompanyType.RESTAURANT,
        currency: fresh.currency,
        totalAmount: fresh.estimatedTotal,
        addressUserId: fresh.addressUserId || plan.addressUserId,
        customerNote: fresh.customerNote ?? undefined,
        mealPlanDayId: day.id,
        orderItems: fresh.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          price: Number(i.unitPrice),
          variationId: i.variationId ?? undefined,
          attributes: (i.attributes as any) ?? undefined,
          customerNote: i.customerNote ?? undefined,
        })),
      } as CreateOrderDto;

      const order: any = await this.orderService.createOrder(orderDto, fullUser, undefined, lang);
      await this.days.update(
        { id: day.id },
        { status: MealPlanDayStatus.CONFIRMED, orderId: order?.id ?? null, estimatedTotal: fresh.estimatedTotal, failureReason: null },
      );
      return { message: this.t('day_confirmed', lang), data: { day: await this.dayView(day.id, lang), order } };
    } catch (e: any) {
      // La commande n'est pas passée : le repas redevient « à confirmer » (sauf si le paiement l'a déjà relié)
      await this.dataSource.query(
        'UPDATE meal_plan_days SET status = ?, failureReason = ? WHERE id = ? AND status = ? AND orderId IS NULL',
        [day.notifiedAt ? MealPlanDayStatus.NOTIFIED : MealPlanDayStatus.SCHEDULED, String(e?.message || e).slice(0, 500), day.id, MealPlanDayStatus.CONFIRMING],
      ).catch(() => undefined);
      throw e;
    }
  }

  async setPaused(id: string, paused: boolean, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.ownPlan(id, user);
    if (plan.status === MealPlanStatus.ENDED) throw new BadRequestException(this.t('plan_ended', lang));
    await this.plans.update({ id }, { status: paused ? MealPlanStatus.PAUSED : MealPlanStatus.ACTIVE });
    return { message: this.t(paused ? 'paused' : 'resumed', lang), data: await this.view(id, user) };
  }

  async end(id: string, user: UserEntity) {
    const plan = await this.ownPlan(id, user);
    await this.plans.update({ id: plan.id }, { status: MealPlanStatus.ENDED });
    await this.days.update({ mealPlanId: plan.id, status: In(OPEN_STATUSES) }, { status: MealPlanDayStatus.CANCELLED });
    return { message: this.t('ended', this.lang(user)) };
  }

  // ============================================================
  // RESTAURANT : prévisions des repas programmés
  // ============================================================

  async restaurantForecast(companyId: string, user: UserEntity, from?: string, to?: string) {
    const lang = this.lang(user);
    if (user.role !== UserRole.SUPER_ADMIN) {
      const link = await this.dataSource.query('SELECT 1 FROM user_has_company WHERE userId = ? AND companyId = ? LIMIT 1', [user.id, companyId]);
      if (!link?.length) throw new ForbiddenException(this.t('not_restaurant_member', lang));
    }
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : todayLocal();
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : addDays(start, 6);
    const rows = await this.days
      .createQueryBuilder('d')
      .innerJoin(MealPlanEntity, 'p', 'p.id = d.mealPlanId AND p.status = :act', { act: MealPlanStatus.ACTIVE })
      .where('d.companyId = :companyId', { companyId })
      .andWhere('d.date BETWEEN :start AND :end', { start, end })
      .andWhere('d.status IN (:...st)', { st: [MealPlanDayStatus.SCHEDULED, MealPlanDayStatus.NOTIFIED, MealPlanDayStatus.CONFIRMED] })
      .orderBy('d.date', 'ASC')
      .addOrderBy('d.mealTime', 'ASC')
      .getMany();
    const byDate = new Map<string, { date: string; weekday: string; meals: number; confirmed: number; dishes: Record<string, number> }>();
    for (const r of rows) {
      const e = byDate.get(r.date) ?? { date: r.date, weekday: this.weekday(r.date, lang), meals: 0, confirmed: 0, dishes: {} };
      e.meals += 1;
      if (r.status === MealPlanDayStatus.CONFIRMED) e.confirmed += 1;
      for (const i of r.items ?? []) e.dishes[i.name || i.productId] = (e.dishes[i.name || i.productId] ?? 0) + Number(i.quantity);
      byDate.set(r.date, e);
    }
    return {
      message: this.t('forecast_title', lang),
      data: [...byDate.values()],
    };
  }

  // ============================================================
  // TÂCHE AUTOMATIQUE (toutes les 15 minutes)
  // ============================================================

  @Cron('*/15 * * * *', { name: 'meal-plan-daily-confirmation' })
  async tick() {
    if (String(process.env.MEAL_PLAN_ENABLED ?? 'true').toLowerCase() === 'false') return;
    if (this.running) return;
    this.running = true;
    try {
      await this.repeatWeekly();
      await this.sendDueNotifications();
      await this.sendReminders();
      await this.expireUnanswered();
    } catch (e: any) {
      this.logger.error(`Programme de repas : ${e?.message ?? e}`);
    } finally {
      this.running = false;
    }
  }

  /** La veille au soir : « Votre repas de demain : … Confirmer, modifier ou refuser ? » */
  private async sendDueNotifications() {
    const now = new Date();
    const due = await this.days
      .createQueryBuilder('d')
      .innerJoin(MealPlanEntity, 'p', 'p.id = d.mealPlanId AND p.status = :act', { act: MealPlanStatus.ACTIVE })
      .where('d.status = :s', { s: MealPlanDayStatus.SCHEDULED })
      .andWhere('d.notifyAt <= :now AND d.deadlineAt > :now', { now })
      .take(200)
      .getMany();
    for (const d of due) {
      const r = await this.dataSource.query('UPDATE meal_plan_days SET status = ?, notifiedAt = NOW(6) WHERE id = ? AND status = ?', [MealPlanDayStatus.NOTIFIED, d.id, MealPlanDayStatus.SCHEDULED]);
      if (!Number(r?.affectedRows ?? 0)) continue;
      const lang = await this.planLang(d.mealPlanId);
      const when = d.date === todayLocal() ? this.t('when_today', lang) : this.t('when_tomorrow', lang, { weekday: this.weekday(d.date, lang) });
      await this.notifyClient(
        d,
        this.t('push_due_title', lang, { when, time: fmtMeal(d.mealTime, lang) }),
        this.t('push_due_body', lang, { dishes: await this.dishesText(d, lang), deadline: fmtTime(d.deadlineAt, lang) }),
        'MEAL_PLAN_CONFIRM',
      );
    }
  }

  /** Rappel avant l'heure limite si le client n'a pas encore répondu */
  private async sendReminders() {
    if (!REMINDER_MIN) return;
    const now = new Date();
    const soon = new Date(now.getTime() + REMINDER_MIN * 60000);
    const rows = await this.days
      .createQueryBuilder('d')
      .innerJoin(MealPlanEntity, 'p', 'p.id = d.mealPlanId AND p.status = :act', { act: MealPlanStatus.ACTIVE })
      .where('d.status = :s', { s: MealPlanDayStatus.NOTIFIED })
      .andWhere('d.remindedAt IS NULL AND d.respondedAt IS NULL')
      .andWhere('d.deadlineAt > :now AND d.deadlineAt <= :soon', { now, soon })
      .take(200)
      .getMany();
    for (const d of rows) {
      const r = await this.dataSource.query('UPDATE meal_plan_days SET remindedAt = NOW(6) WHERE id = ? AND remindedAt IS NULL', [d.id]);
      if (!Number(r?.affectedRows ?? 0)) continue;
      const lang = await this.planLang(d.mealPlanId);
      await this.notifyClient(
        d,
        this.t('push_reminder_title', lang),
        this.t('push_reminder_body', lang, { dishes: await this.dishesText(d, lang), deadline: fmtTime(d.deadlineAt, lang) }),
        'MEAL_PLAN_CONFIRM',
      );
    }
  }

  /** Pas de réponse à l'heure limite : le repas est annulé */
  private async expireUnanswered() {
    const now = new Date();
    // Confirmation interrompue (ex. redémarrage) depuis plus de 30 min sans commande : le repas redevient « à confirmer »
    await this.dataSource.query(
      'UPDATE meal_plan_days SET status = IF(notifiedAt IS NULL, ?, ?) WHERE status = ? AND orderId IS NULL AND updatedAt < ?',
      [MealPlanDayStatus.SCHEDULED, MealPlanDayStatus.NOTIFIED, MealPlanDayStatus.CONFIRMING, new Date(now.getTime() - 30 * 60000)],
    ).catch(() => undefined);
    const rows = await this.days.find({
      where: { status: In([MealPlanDayStatus.SCHEDULED, MealPlanDayStatus.NOTIFIED]), deadlineAt: LessThanOrEqual(now) },
      take: 500,
    });
    for (const d of rows) {
      const r = await this.dataSource.query('UPDATE meal_plan_days SET status = ? WHERE id = ? AND status = ?', [MealPlanDayStatus.EXPIRED, d.id, d.status]);
      if (!Number(r?.affectedRows ?? 0) || d.status !== MealPlanDayStatus.NOTIFIED) continue;
      const lang = await this.planLang(d.mealPlanId);
      await this.notifyClient(d, this.t('push_expired_title', lang), this.t('push_expired_body', lang, { weekday: this.weekday(d.date, lang) }), 'MEAL_PLAN_EXPIRED');
    }
  }

  /** Programme répété : chaque repas a toujours sa prochaine semaine prévue */
  private async repeatWeekly() {
    const today = todayLocal();
    const latest: MealPlanDayEntity[] = await this.days
      .createQueryBuilder('d')
      .innerJoin(MealPlanEntity, 'p', 'p.id = d.mealPlanId AND p.status = :act AND p.repeatWeekly = 1', { act: MealPlanStatus.ACTIVE })
      .where('d.repeatEnabled = 1')
      .andWhere('d.date = (SELECT MAX(d2.date) FROM meal_plan_days d2 WHERE d2.seriesId = d.seriesId)')
      .andWhere('d.date <= :today', { today })
      .take(500)
      .getMany();
    for (const d of latest) {
      let next = addDays(d.date, 7);
      while (next <= today) next = addDays(next, 7);
      const t = scheduleTimes(next, d.baseMealTime);
      if (t.deadlineAt <= new Date()) next = addDays(next, 7);
      const times = scheduleTimes(next, d.baseMealTime);
      const exists = await this.days.count({ where: { mealPlanId: d.mealPlanId, date: next, mealTime: d.baseMealTime } });
      if (exists) continue;
      await this.days
        .insert({
          mealPlanId: d.mealPlanId,
          userId: d.userId,
          seriesId: d.seriesId,
          date: next,
          mealTime: d.baseMealTime,
          companyId: d.baseCompanyId,
          items: d.baseItems,
          customerNote: d.baseNote ?? null,
          addressUserId: d.addressUserId ?? null,
          baseItems: d.baseItems,
          baseNote: d.baseNote ?? null,
          baseMealTime: d.baseMealTime,
          baseCompanyId: d.baseCompanyId,
          repeatEnabled: true,
          status: MealPlanDayStatus.SCHEDULED,
          estimatedTotal: (d.baseItems ?? []).reduce((s, i) => s + Number(i.unitPrice || 0) * Number(i.quantity || 0), 0),
          currency: d.currency,
          ...times,
        } as any)
        .catch((e) => this.logger.warn(`Répétition ${d.seriesId} non créée : ${e?.message}`));
    }
  }

  // ============================================================
  // OUTILS
  // ============================================================

  /** Vérifie le restaurant, les plats, les prix ; calcule les heures de notification */
  private async prepareDay(d: MealPlanDayDto, user: UserEntity, planAddressId: string, opts?: { skipDeadline?: boolean }) {
    const lang = this.lang(user);
    const today = todayLocal();
    if (d.date < today) throw new BadRequestException(this.t('date_past', lang, { date: d.date }));
    if (d.date > addDays(today, MAX_DAYS_AHEAD)) throw new BadRequestException(this.t('too_far_ahead', lang, { days: MAX_DAYS_AHEAD }));
    const times = scheduleTimes(d.date, d.mealTime);
    if (!opts?.skipDeadline && times.deadlineAt <= new Date()) {
      throw new BadRequestException(this.t('too_late', lang, { date: d.date, time: d.mealTime }));
    }

    const company = await this.dataSource.getRepository(CompanyEntity).findOne({ where: { id: d.companyId } });
    if (!company) throw new NotFoundException(this.t('restaurant_not_found', lang));
    if ((company as any).typeCompany !== CompanyType.RESTAURANT) {
      throw new BadRequestException(this.t('not_a_restaurant', lang, { name: (company as any).companyName ?? this.t('this_company', lang) }));
    }

    if (d.addressUserId && d.addressUserId !== planAddressId) await this.assertAddress(d.addressUserId, user.id, lang);

    const products = await this.dataSource.getRepository(Product).find({ where: { id: In(d.items.map((i) => i.productId)) }, relations: ['company'] });
    const byId = new Map(products.map((p) => [p.id, p]));
    const items: MealPlanItem[] = [];
    let currency: string | null = null;
    let total = 0;

    for (const it of d.items) {
      const p = byId.get(it.productId);
      if (!p) throw new NotFoundException(this.t('dish_not_found', lang, { id: it.productId }));
      if (p.company?.id !== d.companyId) throw new BadRequestException(this.t('dish_not_from_restaurant', lang, { name: p.name }));
      if (p.listingType === ListingType.CLASSIFIED || p.status === ProductStatus.REJECTED) {
        throw new BadRequestException(this.t('dish_unavailable', lang, { name: p.name }));
      }
      const cur = String(p.currency || 'USD').toUpperCase();
      if (currency && cur !== currency) throw new BadRequestException(this.t('same_currency', lang));
      currency = cur;

      const sel: any = await this.productAttributeService.resolveOrderItemSelection(
        this.dataSource.manager,
        p,
        { productId: p.id, quantity: it.quantity, variationId: it.variationId ?? null, attributes: (it.attributes as any) ?? null },
        lang,
      );
      const v = sel?.variation;
      const unit = Math.round(((v ? Number(v.retailPrice) || 0 : 0) || Number((p as any).salePrice) || Number(p.price) || 0) * 100 + Number(sel?.priceAdjustment || 0) * 100) / 100;
      if (!(unit > 0)) throw new BadRequestException(this.t('no_price', lang, { name: p.name }));
      total += unit * it.quantity;
      items.push({
        productId: p.id,
        quantity: it.quantity,
        variationId: sel?.variationId ?? it.variationId ?? null,
        attributes: (it.attributes as any) ?? null,
        customerNote: cleanCustomerNote(it.customerNote),
        name: `${p.name}${sel?.variationLabel ? ` (${sel.variationLabel})` : ''}`,
        unitPrice: unit,
      });
    }

    const note = cleanCustomerNote(d.customerNote);
    return {
      date: d.date,
      mealTime: d.mealTime,
      companyId: d.companyId,
      items,
      customerNote: note,
      addressUserId: d.addressUserId && d.addressUserId !== planAddressId ? d.addressUserId : null,
      baseItems: items,
      baseNote: note,
      baseMealTime: d.mealTime,
      baseCompanyId: d.companyId,
      repeatEnabled: true,
      status: MealPlanDayStatus.SCHEDULED,
      estimatedTotal: Math.round(total * 100) / 100,
      currency: currency || 'USD',
      ...times,
    };
  }

  private paymentFields(dto: ConfirmMealPlanDayDto) {
    const keys: (keyof ConfirmMealPlanDayDto)[] = ['paymentMethod', 'paymentMethodId', 'provider', 'phone', 'whatsapp_number', 'pin', 'access_token', 'shippingCost', 'transactionFee', 'appliedFeeRate', 'grandTotal'];
    const out: any = {};
    for (const k of keys) if (dto?.[k] !== undefined && dto?.[k] !== null) out[k] = dto[k];
    return out;
  }

  private async assertAddress(addressId: string, userId: string, lang: string) {
    const rows = await this.dataSource.query('SELECT id FROM address_user WHERE id = ? AND userId = ? LIMIT 1', [addressId, userId]);
    if (!rows?.length) throw new BadRequestException(this.t('address_not_found', lang));
  }

  private async assertFreeSlot(planId: string, date: string, mealTime: string, lang: string, exceptId?: string) {
    const other = await this.days.findOne({ where: { mealPlanId: planId, date, mealTime } });
    if (other && other.id !== exceptId) throw new BadRequestException(this.t('slot_taken', lang, { date, time: mealTime }));
  }

  private async ownPlan(id: string, user: UserEntity) {
    const lang = this.lang(user);
    const plan = await this.plans.findOne({ where: { id } });
    if (!plan) throw new NotFoundException(this.t('plan_not_found', lang));
    if (plan.userId !== user.id) throw new ForbiddenException(this.t('plan_not_yours', lang));
    return plan;
  }

  /** Langue du client pour les notifications automatiques (celle de son profil, sinon celle du programme) */
  private async planLang(planId: string): Promise<string> {
    const rows = await this.dataSource
      .query('SELECT u.preferredLanguage AS l, p.lang AS pl FROM meal_plans p LEFT JOIN users u ON u.id = p.userId WHERE p.id = ? LIMIT 1', [planId])
      .catch(() => []);
    return this.i18n.normalizeLang(rows?.[0]?.l || rows?.[0]?.pl || 'fr');
  }

  /** Un repas encore modifiable : pas confirmé, pas annulé, avant l'heure limite */
  private async openDay(plan: MealPlanEntity, dayId: string, lang: string) {
    const day = await this.days.findOne({ where: { id: dayId, mealPlanId: plan.id } });
    if (!day) throw new NotFoundException(this.t('day_not_found', lang));
    if (day.status === MealPlanDayStatus.CONFIRMED) throw new BadRequestException(this.t('day_already_ordered', lang));
    if (!OPEN_STATUSES.includes(day.status)) throw new BadRequestException(this.t('day_not_editable', lang));
    if (day.deadlineAt <= new Date()) throw new BadRequestException(this.t('deadline_passed', lang, { deadline: fmtTime(day.deadlineAt, lang) }));
    return day;
  }

  private async view(id: string, user: UserEntity) {
    const plan = await this.ownPlan(id, user);
    const days = await this.days.find({ where: { mealPlanId: plan.id, date: MoreThan(addDays(todayLocal(), -8)) }, order: { date: 'ASC', mealTime: 'ASC' } });
    return { ...plan, days: await this.decorate(days, this.lang(user)) };
  }

  private async dayView(dayId: string, lang: string) {
    const d = await this.days.findOne({ where: { id: dayId } });
    return d ? (await this.decorate([d], lang))[0] : null;
  }

  /** Ajoute le nom du restaurant, le jour de la semaine, l'heure limite lisible et ce que le client peut faire */
  private async decorate(days: MealPlanDayEntity[], lang: string) {
    const ids = [...new Set(days.map((d) => d.companyId))];
    const companies = ids.length ? await this.dataSource.getRepository(CompanyEntity).find({ where: { id: In(ids) } }) : [];
    const names = new Map(companies.map((c: any) => [c.id, c.companyName ?? null]));
    const now = new Date();
    return days.map((d) => {
      const editable = OPEN_STATUSES.includes(d.status) && d.deadlineAt > now;
      return {
        ...d,
        weekday: this.weekday(d.date, lang),
        restaurantName: names.get(d.companyId) ?? null,
        deadlineLabel: fmtTime(d.deadlineAt, lang),
        canEdit: editable,
        canConfirm: editable,
        canSkip: editable && d.status !== MealPlanDayStatus.SKIPPED,
      };
    });
  }

  private async dishesText(d: MealPlanDayEntity, lang: string) {
    const c: any = await this.dataSource.getRepository(CompanyEntity).findOne({ where: { id: d.companyId } });
    const dishes = (d.items ?? []).slice(0, 3).map((i) => `${i.name ?? this.t('dish', lang)} x${i.quantity}`).join(', ') + ((d.items?.length ?? 0) > 3 ? '…' : '');
    return `${dishes}${c?.companyName ? ` (${c.companyName})` : ''}`;
  }

  private async notifyClient(d: MealPlanDayEntity, title: string, body: string, action: string) {
    await this.push
      .sendAll({
        userId: d.userId,
        pushTitle: title,
        pushBody: body,
        pushData: { entity: 'MEAL_PLAN_DAY', entityId: d.id, mealPlanId: d.mealPlanId, action, date: d.date },
        pushChannels: CLIENT_CHANNELS,
      })
      .catch((e: any) => this.logger.warn(`Notification repas ${d.id} non envoyée : ${e?.message}`));
  }
}
