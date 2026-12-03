import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditLog, currencies, projectBillingItems, projects } from '@/db/schema';
import { canManageSection, type Actor } from '@/domain/access/permissions';
import { ForbiddenError } from '@/domain/access/guard';
import { canSeeProjectPrice } from '@/domain/access/project-money';
import {
  BILLING_ERRORS, BILLING_INTERVALS, billPeriods, isIsoDate, itemAmount, itemDateError, nextHistory,
  type AmountFrom, type BillingConfig, type BillingInterval,
} from '@/domain/projects/billing';
import { localParts } from '@/domain/scheduler/tick';
import { getSystemConfig } from '@/server/settings/system-service';
import { assertNotFrozen, canViewProject, isProjectFrozen, moneyAudience } from './authority';

/**
 * پرداختِ دوره‌ای (۳.۲۱.۰) — تنظیمِ قرارداد، کارکردهای قابلِ صورت‌حساب و
 * هم‌گام‌کردنِ قیمتِ پروژه با جمعِ دوره‌ها.
 *
 * اختیار همان مرزِ قیمتِ پروژه است (`domain/access/project-money`):
 *  · دیدن: هر کس قیمت را می‌بیند — مالک، مدیرِ سراسریِ پروژه‌ها/مالی، کارفرما.
 *  · تغییر: فقط مدیرِ سراسریِ پروژه‌ها یا مالی؛ همان کسانی که قیمت را عوض می‌کنند.
 *    مدیرِ پروژه/دفتر کار را می‌گرداند، نه قرارداد را.
 */

export class BillingError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'BillingError';
  }
}

function canEditBilling(actor: Actor): boolean {
  return canManageSection(actor, 'projects') || canManageSection(actor, 'finance');
}

async function audit(actor: Actor, action: string, objectId: number, before?: unknown, after?: unknown) {
  await db.insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action,
    objectType: 'project',
    objectId,
    before: before ?? null,
    after: after ?? null,
  });
}

/**
 * «امروز» به منطقهٔ زمانیِ سامانه.
 * ⚠️ نه UTC: در تهران از ۰۰:۰۰ تا ۰۳:۳۰ ِ روزِ اولِ ماه، دورهٔ تازه هنوز شروع‌نشده حساب می‌شد.
 */
async function todayIso(): Promise<string> {
  return localParts(new Date(), (await getSystemConfig()).timezone || 'UTC').date;
}

async function projectRow(projectId: number) {
  const [row] = await db.select({
    id: projects.id,
    price: projects.price,
    currencyId: projects.currencyId,
    billingMode: projects.billingMode,
    billingAmount: projects.billingAmount,
    billingInterval: projects.billingInterval,
    billingStart: projects.billingStart,
    billingEnd: projects.billingEnd,
    billingUnit: projects.billingUnit,
    billingUnitRate: projects.billingUnitRate,
    billingHistory: projects.billingHistory,
  }).from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
  return row ?? null;
}

type ProjectRow = NonNullable<Awaited<ReturnType<typeof projectRow>>>;

function configOf(row: ProjectRow): BillingConfig | null {
  if (row.billingMode !== 'recurring' || !row.billingStart) return null;
  return {
    amount: row.billingAmount,
    interval: row.billingInterval,
    start: row.billingStart,
    end: row.billingEnd,
    unitName: row.billingUnit,
    unitRate: row.billingUnitRate,
    history: row.billingHistory ?? [],
  };
}

async function itemsOf(projectId: number) {
  return db.select({
    id: projectBillingItems.id,
    date: projectBillingItems.itemDate,
    quantity: projectBillingItems.quantity,
    amount: projectBillingItems.amount,
    description: projectBillingItems.description,
  }).from(projectBillingItems)
    .where(eq(projectBillingItems.projectId, projectId))
    .orderBy(asc(projectBillingItems.itemDate), asc(projectBillingItems.id));
}

/**
 * قیمتِ پروژهٔ دوره‌ای = جمعِ دوره‌هایی که تا امروز شروع شده‌اند.
 *
 * ⚠️ idempotent و بی‌گارد: پس از هر تغییرِ قرارداد/کارکرد، با بازشدنِ صفحهٔ
 * پروژه، و در تیکِ روزانهٔ زمان‌بند صدا زده می‌شود — تا وقتی ماهِ تازه شروع
 * شد، داشبورد و گزارش‌ها بی‌آنکه کسی صفحه را باز کند بدهیِ تازه را ببینند.
 */
export async function syncRecurringPrice(projectId: number, opts: { force?: boolean } = {}): Promise<boolean> {
  const row = await projectRow(projectId);
  if (!row) return false;
  const cfg = configOf(row);
  if (!cfg) return false;
  /**
   * ⚠️ پروژهٔ بایگانی/بسته‌شده با گذرِ زمان بدهیِ تازه نمی‌گیرد — قراردادِ بی‌پایانِ
   * پروژه‌ای که تمام شده ماه‌به‌ماه قیمت و ماندهٔ کارفرما را بالا می‌برد. تغییرِ
   * صریحِ قرارداد/کارکرد (`force`) هنوز حساب می‌شود.
   */
  if (!opts.force && (await isProjectFrozen(projectId))) return false;
  const { total } = billPeriods(cfg, await itemsOf(projectId), await todayIso());
  const next = total.toFixed(4);
  if (Number(next) === Number(row.price)) return false;
  await db.update(projects).set({ price: next, updatedAt: new Date() }).where(eq(projects.id, projectId));
  // true = قیمت عوض شد؛ صفحهٔ پروژه با آن می‌فهمد دادهٔ خوانده‌شده کهنه است.
  return true;
}

/** همهٔ پروژه‌های دوره‌ای — برای تیکِ زمان‌بند. */
export async function syncAllRecurringPrices(): Promise<number> {
  const rows = await db.select({ id: projects.id }).from(projects)
    .where(and(eq(projects.billingMode, 'recurring'), isNull(projects.deletedAt)));
  for (const r of rows) {
    // خطای یک پروژه بقیه را از همگام‌سازیِ امروز محروم نکند.
    try { await syncRecurringPrice(r.id); } catch (error) { console.error('[billing] sync failed', r.id, error); }
  }
  return rows.length;
}

/**
 * دادهٔ تبِ «دوره‌ها».
 *
 * `paidIncoming` جمعِ دریافتی‌های کارفرما به ارزِ پروژه است — همان عددی که
 * تبِ مالی دارد؛ دوباره حساب نمی‌شود تا دو جمعِ متفاوت نداشته باشیم.
 * `null` یعنی پروژه دوره‌ای نیست یا بیننده قیمت را نمی‌بیند.
 */
export async function getBilling(actor: Actor, projectId: number, paidIncoming: string | null) {
  if (!(await canViewProject(actor, projectId))) return null;
  if (!canSeeProjectPrice(await moneyAudience(actor, projectId))) return null;
  const row = await projectRow(projectId);
  if (!row) return null;
  const cfg = configOf(row);
  const canEdit = canEditBilling(actor);
  const currencyCode = row.currencyId
    ? (await db.select({ code: currencies.code }).from(currencies).where(eq(currencies.id, row.currencyId)))[0]?.code ?? null
    : null;
  const today = await todayIso();
  if (!cfg) {
    /**
     * ⚠️ قراردادِ خاموش‌شده پیش‌پر می‌شود: بی این، دیالوگ با «شروع = امروز» باز
     * می‌شد و روشن‌کردنِ دوباره بدهیِ ماه‌های گذشته را پاک می‌کرد.
     */
    // فقط برای کسی که می‌تواند روشنش کند — بقیه این را لازم ندارند.
    const previous: BillingConfig | null = canEdit && row.billingStart
      ? configOf({ ...row, billingMode: 'recurring' })
      : null;
    return { enabled: false as const, canEdit, currencyCode, today, previous };
  }

  const items = await itemsOf(projectId);
  const { periods, total, credit } = billPeriods(cfg, items, today, Number(paidIncoming ?? 0));
  return {
    enabled: true as const,
    canEdit,
    currencyCode,
    config: cfg,
    today,
    // تازه‌ترین دوره اول — دورهٔ جاری همان چیزی است که کاربر دنبالش است.
    periods: [...periods].reverse(),
    items: [...items].reverse(),
    total,
    credit,
  };
}

export interface BillingConfigInput {
  enabled: boolean;
  amount: string;
  interval: string;
  start: string;
  end: string;
  unitName: string;
  unitRate: string;
  /** تغییرِ مبلغ از کی اثر کند — پیش‌فرض «از دورهٔ بعد». */
  amountFrom?: string;
}

const MONEY = /^\d{1,14}(\.\d{1,4})?$/;

async function assertCanEdit(actor: Actor, projectId: number): Promise<ProjectRow> {
  if (!canEditBilling(actor)) throw new ForbiddenError('project.billing');
  const row = await projectRow(projectId);
  if (!row || !(await canViewProject(actor, projectId))) throw new ForbiddenError('project.billing');
  return row;
}

/** روشن/خاموش‌کردن و تنظیمِ قرارداد. */
export async function saveBillingConfig(actor: Actor, projectId: number, input: BillingConfigInput): Promise<void> {
  const row = await assertCanEdit(actor, projectId);
  await assertNotFrozen(projectId, actor);

  if (!input.enabled) {
    /**
     * ⚠️ خاموش‌کردن قیمت را **نگه می‌دارد** (همان جمعِ دوره‌ها تا امروز) و
     * کارکردها را پاک نمی‌کند: پروژه به قیمتِ ثابت برمی‌گردد و بدهیِ ثبت‌شده
     * گم نمی‌شود. روشن‌کردنِ دوباره همه را برمی‌گرداند.
     */
    if (row.billingMode === 'fixed') return;
    await db.update(projects).set({ billingMode: 'fixed', updatedAt: new Date() }).where(eq(projects.id, projectId));
    await audit(actor, 'project.billing_off', projectId, { mode: 'recurring' }, { mode: 'fixed' });
    return;
  }

  const today = await todayIso();
  const from: AmountFrom = input.amountFrom === 'all' ? 'all' : 'next';
  /**
   * ⚠️ قراردادی که دوره‌اش شروع شده: «هر چند وقت» و «تاریخِ شروع» فقط با «اصلاحِ
   * اشتباه» عوض می‌شوند. این دو کلِ دوره‌های گذشته را از نو می‌چینند (ماهانه→سه‌ماهه
   * پنج ماهِ گذشته را دو دوره می‌کرد) و تاریخچهٔ مبلغ را بی‌معنا می‌کنند.
   */
  const started = !!row.billingStart && row.billingStart <= today;
  const locked = started && from === 'next';
  const interval = locked ? row.billingInterval : input.interval;
  const start = locked ? row.billingStart! : input.start;
  const amount = input.amount.trim() || '0';
  const unitRate = input.unitRate.trim() || '0';
  const unitName = input.unitName.trim();
  if (!MONEY.test(amount)) throw new BillingError(BILLING_ERRORS.amount);
  if (!MONEY.test(unitRate)) throw new BillingError(BILLING_ERRORS.rate);
  if (!(BILLING_INTERVALS as readonly string[]).includes(interval)) throw new BillingError(BILLING_ERRORS.interval);
  if (!isIsoDate(start)) throw new BillingError(BILLING_ERRORS.start);
  const end = input.end.trim();
  if (end && !isIsoDate(end)) throw new BillingError(BILLING_ERRORS.end);
  if (end && end < start) throw new BillingError(BILLING_ERRORS.endBeforeStart);
  if (unitName.length > 60) throw new BillingError(BILLING_ERRORS.unitName);
  if (Number(amount) <= 0 && Number(unitRate) <= 0) {
    throw new BillingError(BILLING_ERRORS.empty);
  }

  // کارکردی که بیرون از بازهٔ تازه بیفتد بی‌صدا از همهٔ دوره‌ها بیرون می‌رفت.
  const outside = (await itemsOf(projectId)).some((it) => it.date < start || (end && it.date > end));
  if (outside) throw new BillingError(BILLING_ERRORS.itemsOutside);

  /**
   * ⚠️ مبلغِ تازه دوره‌های گذشته را عوض نمی‌کند (مگر «اصلاحِ اشتباه»):
   * مبلغِ قبلی برای دوره‌های شروع‌شده در تاریخچه می‌ماند. قراردادی که اولین بار
   * روشن می‌شود گذشته‌ای ندارد. خاموش/روشنِ دوباره تاریخچه را نگه می‌دارد.
   */
  const history = row.billingStart
    ? nextHistory({
      amount: row.billingAmount,
      interval: row.billingInterval,
      start: row.billingStart,
      end: row.billingEnd,
      history: row.billingHistory ?? [],
    }, amount, today, from)
    : [];

  const next = {
    billingMode: 'recurring' as const,
    billingHistory: history,
    billingAmount: amount,
    billingInterval: interval as BillingInterval,
    billingStart: start,
    billingEnd: end || null,
    billingUnit: unitName,
    billingUnitRate: unitRate,
  };
  await db.update(projects).set({ ...next, updatedAt: new Date() }).where(eq(projects.id, projectId));
  await audit(actor, 'project.billing_saved', projectId, {
    mode: row.billingMode, amount: row.billingAmount, interval: row.billingInterval,
    start: row.billingStart, end: row.billingEnd, unit: row.billingUnit, rate: row.billingUnitRate,
    history: row.billingHistory,
  }, {
    mode: next.billingMode, amount, interval: next.billingInterval,
    start: next.billingStart, end: next.billingEnd, unit: unitName, rate: unitRate,
    history, amountFrom: from,
  });
  await syncRecurringPrice(projectId, { force: true });
}

export interface BillingItemInput {
  date: string;
  quantity: string;
  /** خالی = تعداد × نرخ. */
  amount: string;
  description: string;
}

async function validItem(row: ProjectRow, input: BillingItemInput) {
  const cfg = configOf(row);
  if (!cfg) throw new BillingError(BILLING_ERRORS.off);
  const dateError = itemDateError(cfg, input.date);
  if (dateError) throw new BillingError(dateError);
  const quantity = input.quantity.trim() || '1';
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(quantity) || Number(quantity) <= 0) throw new BillingError(BILLING_ERRORS.quantity);
  const manual = input.amount.trim();
  if (manual && !MONEY.test(manual)) throw new BillingError(BILLING_ERRORS.itemAmount);
  if (!manual && Number(cfg.unitRate) <= 0) throw new BillingError(BILLING_ERRORS.noRate);
  const description = input.description.trim();
  if (description.length > 500) throw new BillingError(BILLING_ERRORS.description);
  return { itemDate: input.date, quantity, amount: itemAmount(quantity, cfg.unitRate, manual || null), description };
}

export async function addBillingItem(actor: Actor, projectId: number, input: BillingItemInput): Promise<void> {
  const row = await assertCanEdit(actor, projectId);
  await assertNotFrozen(projectId, actor);
  const values = await validItem(row, input);
  const [created] = await db.insert(projectBillingItems)
    .values({ projectId, ...values, createdBy: actor.id })
    .returning({ id: projectBillingItems.id });
  await audit(actor, 'project.billing_item_added', projectId, null, { id: created?.id, ...values });
  await syncRecurringPrice(projectId, { force: true });
}

async function itemProject(itemId: number): Promise<number> {
  const [item] = await db.select({ projectId: projectBillingItems.projectId })
    .from(projectBillingItems).where(eq(projectBillingItems.id, itemId));
  if (!item) throw new BillingError(BILLING_ERRORS.itemMissing);
  return item.projectId;
}

export async function updateBillingItem(actor: Actor, itemId: number, input: BillingItemInput): Promise<number> {
  const projectId = await itemProject(itemId);
  const row = await assertCanEdit(actor, projectId);
  await assertNotFrozen(projectId, actor);
  const values = await validItem(row, input);
  const [before] = await db.select().from(projectBillingItems).where(eq(projectBillingItems.id, itemId));
  await db.update(projectBillingItems).set({ ...values, updatedAt: new Date() }).where(eq(projectBillingItems.id, itemId));
  await audit(actor, 'project.billing_item_updated', projectId, before ?? null, { id: itemId, ...values });
  await syncRecurringPrice(projectId, { force: true });
  return projectId;
}

export async function deleteBillingItem(actor: Actor, itemId: number): Promise<number> {
  const projectId = await itemProject(itemId);
  await assertCanEdit(actor, projectId);
  await assertNotFrozen(projectId, actor);
  const [before] = await db.delete(projectBillingItems).where(eq(projectBillingItems.id, itemId)).returning();
  await audit(actor, 'project.billing_item_deleted', projectId, before ?? null, null);
  await syncRecurringPrice(projectId, { force: true });
  return projectId;
}
