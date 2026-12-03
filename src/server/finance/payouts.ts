import { notify } from '@/server/notifications/service';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { inTx, q } from './tx';
import {
  accounts, auditLog, currencies, ledger, paymentRequests, projects,
  recurringExpenses, unitEntries, unitPayments, userRoles, users, vendors, projectMembers, projectPayments, tags,
} from '@/db/schema';
import { canManageSection, type Actor, isOwner, canViewSection } from '@/domain/access/permissions';
import { assertCanManage, assertCanView, assertOwner } from '@/domain/access/guard';
import { contractBalance, markPaid, unpaidWorkExcludingRequested } from '@/domain/team-money/payments';
import { installmentPart, unitPayStatus, unitRemaining } from '@/domain/team-money/unit-installments';
import { assertWritable } from '@/domain/ledger/fiscal';
import {
  computeNext, normalizeUnit, planPay, RecurringPayError,
  type ExpenseKind, type IntervalUnit,
} from '@/domain/finance/recurring';
import { accountScope, createEntry, currentLockDate, findOrCreateVendor, rateSource, type EntryInput } from './service';
import { convert } from '@/domain/currency/rates';
import { parseShare } from '@/domain/team-money/member-account';
import { chargeFromRecurring } from './member-accounts';
import { fileSummaries } from '@/server/files/service';
import { EntryGuardError } from '@/domain/finance/entry-guards';

/**
 * پرداخت‌ها و هزینه‌های دوره‌ای.
 *
 * ⚠️ هر دو مسیر در نهایت یک **ردیفِ دفتر** می‌نویسند، پس هر دو از همان
 * گاردهای حسابداری رد می‌شوند — به‌ویژه قفلِ دوره (R-FISCAL-01).
 */

export class PayoutError extends Error {
  constructor(
    readonly code: 'not_found' | 'rejected' | 'already_paid' | 'no_currency' | 'not_approved' | 'has_request' | 'mismatch',
  ) {
    super(`payout refused: ${code}`);
    this.name = 'PayoutError';
  }
}

async function audit(actor: Actor, action: string, objectId: number, before?: unknown, after?: unknown) {
  await q().insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action,
    objectType: 'payout',
    objectId,
    before: before ?? null,
    after: after ?? null,
  });
}

/* ------------------------------------------------------------------ *
 * درخواست‌های پرداخت
 * ------------------------------------------------------------------ */

/**
 * سطحِ دسترسیِ صفحهٔ پرداخت‌ها — پورتِ `Payouts_Page::access_level()`:
 * مالک همه‌چیز؛ حسابدار (مدیرِ مالی یا محدود) فقط **تأییدشده/پرداخت‌شده**.
 * در انتظار و ردشده تصمیمِ مالک است و به حسابدار نشان داده نمی‌شود.
 */
export function payoutLevel(actor: Actor): 'full' | 'accounting' | 'none' {
  if (isOwner(actor)) return 'full';
  if (canViewSection(actor, 'finance')) return 'accounting';
  return 'none';
}

const ACCOUNTING_STATUSES = ['approved', 'paid'] as const;

export async function listRequests(actor: Actor, status?: string) {
  assertCanView(actor, 'finance');
  const level = payoutLevel(actor);
  const lockDate = await currentLockDate();

  const conditions = [];
  if (status === 'archived') {
    // تصمیم‌گرفته‌شده‌های پیش از قفل — بیرون از تب‌های فعال (پورتِ `is_archived`).
    if (!lockDate) return [];
    conditions.push(inArray(paymentRequests.status, ['paid', 'rejected']));
    conditions.push(sql`${paymentRequests.decidedAt} is not null and ${paymentRequests.decidedAt}::date <= ${lockDate}`);
  } else {
    if (status && status !== 'all') conditions.push(eq(paymentRequests.status, status as 'pending'));
    if (lockDate) {
      conditions.push(sql`not (${paymentRequests.status} in ('paid', 'rejected')
        and ${paymentRequests.decidedAt} is not null and ${paymentRequests.decidedAt}::date <= ${lockDate})`);
    }
  }
  // حسابدار: «همه» یعنی فقط تأییدشده + پرداخت‌شده — هرگز در انتظار/ردشده.
  if (level !== 'full') conditions.push(inArray(paymentRequests.status, [...ACCOUNTING_STATUSES]));

  const rows = await q()
    .select({
      id: paymentRequests.id,
      amount: paymentRequests.amount,
      currencyId: paymentRequests.currencyId,
      currencyCode: currencies.code,
      note: paymentRequests.note,
      status: paymentRequests.status,
      decisionNote: paymentRequests.decisionNote,
      ledgerId: paymentRequests.ledgerId,
      createdAt: paymentRequests.createdAt,
      userId: paymentRequests.userId,
      userName: users.name,
      // خانهٔ بانکی — پورتِ `bank_cell()` (کارت/شبا/حساب، بدونِ تلفن).
      bankCard: users.bankCard,
      bankIban: users.bankIban,
      bankAccount: users.bankAccount,
      projectId: paymentRequests.projectId,
      projectTitle: projects.title,
    })
    .from(paymentRequests)
    .leftJoin(users, eq(users.id, paymentRequests.userId))
    .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
    .leftJoin(currencies, eq(currencies.id, paymentRequests.currencyId))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    // در انتظارها اول (نیازمندِ اقدام)، بعد تازه‌ترین — پورتِ `all()`.
    .orderBy(sql`case when ${paymentRequests.status} = 'pending' then 0 else 1 end`, desc(paymentRequests.id));
  return withRemaining(rows);
}

/**
 * پورتِ `member_summary()` روی جدولِ درخواست‌ها: ماندهٔ قراردادِ عضو در همان
 * پروژه (توافق − پرداخت‌شده، در ارزِ قرارداد یا پروژه) — تا مدیر بداند این
 * درخواست چقدر از تعهد را می‌پوشاند.
 */
async function withRemaining<T extends { projectId: number; userId: number }>(rows: T[]) {
  type Out = T & { remaining: string | null; remainingCurrencyCode: string | null };
  if (rows.length === 0) return [] as Out[];
  const projectIds = [...new Set(rows.map((r) => r.projectId))];
  const userIds = [...new Set(rows.map((r) => r.userId))];
  const [members, payments, currencyRows, projectRows, { source }] = await Promise.all([
    q().select({
      projectId: projectMembers.projectId, userId: projectMembers.userId,
      agreed: projectMembers.agreedAmount, currencyId: projectMembers.currencyId,
    }).from(projectMembers)
      .where(and(inArray(projectMembers.projectId, projectIds), inArray(projectMembers.userId, userIds)))
      // ترتیبِ ثبت — اولین ردیفِ ارزدار ارزِ قرارداد است (R-TEAM-05).
      .orderBy(asc(projectMembers.id)),
    q().select({
      projectId: projectPayments.projectId, userId: projectPayments.userId,
      amount: projectPayments.amount, currencyId: projectPayments.currencyId,
      amountSettled: projectPayments.amountSettled, settledCurrencyId: projectPayments.settledCurrencyId,
    }).from(projectPayments)
      .where(and(
        eq(projectPayments.direction, 'member_payout'),
        inArray(projectPayments.projectId, projectIds),
        inArray(projectPayments.userId, userIds),
      )),
    q().select({ id: currencies.id, code: currencies.code }).from(currencies),
    q().select({ id: projects.id, currencyId: projects.currencyId }).from(projects).where(inArray(projects.id, projectIds)),
    rateSource(),
  ]);
  const code = new Map(currencyRows.map((c) => [c.id, c.code]));
  const projectCurrency = new Map(projectRows.map((p) => [p.id, p.currencyId]));

  return rows.map((r): Out => {
    // همان ترازِ قراردادِ صفحهٔ عضو (`contractBalance`) — دو عدد برای یک طلب نداریم.
    const balance = contractBalance({
      memberRows: members.filter((m) => m.projectId === r.projectId && m.userId === r.userId),
      payouts: payments.filter((p) => p.projectId === r.projectId && p.userId === r.userId),
      projectCurrencyId: projectCurrency.get(r.projectId) ?? null,
      source,
    });
    if (!balance.currencyId) return { ...r, remaining: null, remainingCurrencyCode: null };
    return {
      ...r,
      remaining: balance.remaining.toFixed(4),
      remainingCurrencyCode: code.get(balance.currencyId) ?? null,
    };
  });
}

/**
 * مبلغی که واقعاً از حساب می‌رود — پورتِ `record_payment_url`: مبلغِ
 * درخواست/کارکرد **معادلِ تعهد** است؛ مدیر می‌تواند مبلغِ بانکی را در ارزِ
 * حساب بنویسد. بی‌آن، خودِ مبلغِ تعهد ثبت می‌شود و اگر ارزِ حساب فرق کند از
 * نرخ (یا خطای نبودِ نرخ) می‌گذرد — نه از یک ۱:۱ ِ ساختگی.
 */
async function bankAmount(
  input: { accountId: number; amount?: string | null },
  fallbackAmount: string,
  fallbackCurrencyId: number,
): Promise<{ amount: string; currencyId: number }> {
  const typed = input.amount?.trim() ?? '';
  if (typed === '') return { amount: fallbackAmount, currencyId: fallbackCurrencyId };
  const account = (await q().select({ currencyId: accounts.currencyId }).from(accounts)
    .where(eq(accounts.id, input.accountId)))[0];
  if (!account) throw new PayoutError('not_found');
  return { amount: typed, currencyId: account.currencyId };
}

/**
 * کارکردهای تعدادیِ پرداخت‌نشده که درخواستِ بازی ندارند — Flow 1 ِ افزونه
 * (پورتِ `unpaid_units_html`): حسابدار ردیف را مستقیم می‌پردازد. آنهایی که
 * درخواستِ باز دارند از فهرستِ درخواست‌ها پرداخت می‌شوند — دو بار فهرست‌شدن
 * ریسکِ پرداختِ دوباره داشت.
 */
export async function listUnpaidUnits(actor: Actor) {
  assertCanView(actor, 'finance');
  const [rows, open] = await Promise.all([
    q().select({
      id: unitEntries.id,
      entryDate: unitEntries.entryDate,
      quantity: unitEntries.quantity,
      amount: unitEntries.amount,
      /** پرداخت‌شده تا امروز (۲.۲۵.۰) — ردیفِ «بخشی پرداخت‌شده» هم اینجاست. */
      paidAmount: unitEntries.paidAmount,
      currencyId: unitEntries.currencyId,
      currencyCode: currencies.code,
      userId: unitEntries.userId,
      userName: users.name,
      projectId: unitEntries.projectId,
      projectTitle: projects.title,
    })
      .from(unitEntries)
      .leftJoin(users, eq(users.id, unitEntries.userId))
      .leftJoin(projects, eq(projects.id, unitEntries.projectId))
      .leftJoin(currencies, eq(currencies.id, unitEntries.currencyId))
      .where(eq(unitEntries.status, 'unpaid'))
      .orderBy(unitEntries.entryDate, unitEntries.id),
    q().select({
      id: paymentRequests.id, amount: paymentRequests.amount,
      status: paymentRequests.status, unitEntryId: paymentRequests.unitEntryId,
    }).from(paymentRequests).where(inArray(paymentRequests.status, ['pending', 'approved'])),
  ]);
  return unpaidWorkExcludingRequested(rows, open)
    .map((r) => ({ ...r, remaining: unitRemaining(r.amount, r.paidAmount).toFixed(4) }));
}

/* ------------------------------------------------------------------ *
 * قسط‌های کارکرد (۲.۲۵.۰)
 * ------------------------------------------------------------------ */

/**
 * `paid_amount`، وضعیت و پیوندِ دفترِ ردیف از روی قسط‌هایش — تنها جایی که این
 * سه نوشته می‌شوند. پس از هر قسطِ تازه و پس از حذفِ ردیفِ دفتری که قسط داشت.
 */
export async function syncUnit(unitEntryId: number): Promise<void> {
  const [unit] = await q().select({ amount: unitEntries.amount }).from(unitEntries).where(eq(unitEntries.id, unitEntryId));
  if (!unit) return;
  const [sum] = await q().select({
    paid: sql<string>`coalesce(sum(${unitPayments.amount}), 0)::text`,
  }).from(unitPayments).where(eq(unitPayments.unitEntryId, unitEntryId));
  const [last] = await q().select({ ledgerId: unitPayments.ledgerId }).from(unitPayments)
    .where(eq(unitPayments.unitEntryId, unitEntryId)).orderBy(desc(unitPayments.id)).limit(1);
  const open = await q().select({ id: paymentRequests.id }).from(paymentRequests)
    .where(and(eq(paymentRequests.unitEntryId, unitEntryId), inArray(paymentRequests.status, ['pending', 'approved'])))
    .limit(1);
  const paid = sum?.paid ?? '0';
  await q().update(unitEntries).set({
    paidAmount: paid,
    status: unitPayStatus(unit.amount, paid, open.length > 0),
    ledgerId: last?.ledgerId ?? null,
    updatedAt: new Date(),
  }).where(eq(unitEntries.id, unitEntryId));
}

/** یک قسط روی ردیفِ کارکرد، وصل به ردیفِ دفترش. مبلغ پیش‌تر با `installmentPart` سنجیده شده. */
async function recordUnitPayment(
  actor: Actor,
  unitEntryId: number,
  ledgerId: number,
  part: string,
): Promise<void> {
  const [entry] = await q().select({ entryDate: ledger.entryDate }).from(ledger).where(eq(ledger.id, ledgerId));
  await q().insert(unitPayments).values({
    unitEntryId,
    ledgerId,
    amount: part,
    paidAt: entry?.entryDate ?? new Date().toISOString().slice(0, 10),
    createdBy: actor.id,
  });
  await syncUnit(unitEntryId);
}

/** کدام ردیف‌های کارکرد به این ردیف‌های دفتر قسط دارند — پیش از حذفِ دفتر خوانده می‌شود. */
export async function unitsPaidBy(ledgerIds: readonly number[]): Promise<number[]> {
  if (ledgerIds.length === 0) return [];
  const rows = await q().selectDistinct({ id: unitPayments.unitEntryId }).from(unitPayments)
    .where(inArray(unitPayments.ledgerId, [...ledgerIds]));
  return rows.map((r) => r.id);
}

/**
 * پرداختِ مستقیمِ یک ردیفِ کارِ تعدادی — پورتِ `from_unit` +
 * `Unit_Entries::mark_paid`: ردیفِ برداشت به عضو، با مبلغِ قسط به‌عنوانِ
 * معادلِ تعهد؛ سپس قسط ثبت و ردیف «پرداخت‌شده» یا «بخشی پرداخت‌شده» می‌شود.
 * `part` (به ارزِ کارکرد) خالی = کلِ مانده (۲.۲۵.۰).
 */
export async function payUnit(
  actor: Actor,
  unitEntryId: number,
  input: { accountId: number; entryDate: string; amount?: string | null; part?: string | null },
) {
  assertCanManage(actor, 'finance');
  // ⚠️ تراکنش + قفلِ ردیفِ کارکرد: دو پرداختِ هم‌زمان هر دو «مانده» را می‌دیدند و
  // دو ردیفِ دفتر می‌ساختند؛ حالا دومی پس از اولی می‌خواند و «پرداخت‌شده» می‌بیند.
  return inTx(() => payUnitTx(actor, unitEntryId, input));
}

async function payUnitTx(
  actor: Actor,
  unitEntryId: number,
  input: { accountId: number; entryDate: string; amount?: string | null; part?: string | null },
) {
  const unit = (await q().select().from(unitEntries).where(eq(unitEntries.id, unitEntryId)).for('update'))[0];
  if (!unit) throw new PayoutError('not_found');
  if (unit.status === 'paid') throw new PayoutError('already_paid');
  // ⚠️ درخواستِ باز یعنی این کار از مسیرِ درخواست پرداخت می‌شود؛ اینجا نه.
  const open = await q().select({ id: paymentRequests.id }).from(paymentRequests)
    .where(and(eq(paymentRequests.unitEntryId, unitEntryId), inArray(paymentRequests.status, ['pending', 'approved'])))
    .limit(1);
  if (open.length > 0) throw new PayoutError('has_request');
  if (unit.currencyId === null) throw new PayoutError('no_currency');
  const part = installmentPart(input.part, unit.amount, unit.paidAmount);

  const project = (await q().select({ title: projects.title }).from(projects).where(eq(projects.id, unit.projectId)))[0];
  const member = (await q().select({ name: users.name }).from(users).where(eq(users.id, unit.userId)))[0];
  const bank = await bankAmount(input, part, unit.currencyId);

  const ledgerId = await createEntry(actor, {
    accountId: input.accountId,
    entryDate: input.entryDate,
    direction: 'out',
    amount: bank.amount,
    currencyId: bank.currencyId,
    amountSettled: part,
    settledCurrencyId: unit.currencyId,
    description: `پرداختِ کارکرد به ${member?.name ?? 'عضو'} — ${project?.title ?? 'پروژه'}`,
    projectId: unit.projectId,
    tagIds: [],
    officeId: null,
    payerUserId: null,
    payerLabel: '',
    receiverUserId: unit.userId,
    receiverLabel: member?.name ?? '',
  });

  await recordUnitPayment(actor, unitEntryId, ledgerId, part);
  await audit(actor, 'unit.paid', unitEntryId, unit.status, { ledgerId, part });
  return { ledgerId };
}

/**
 * کارکردی که از داخلِ فرمِ دفتر انتخاب شده (پورتِ `from_unit`) باید پرداخت‌نشده،
 * بی‌درخواستِ باز، و متعلق به همان پروژه/گیرندهٔ ردیف باشد — **پیش از** ثبتِ
 * ردیف بررسی می‌شود تا ردیفِ مالی با کارکردِ اشتباه ساخته نشود. حقِ ثبتِ خودِ
 * ردیف را `createEntry` می‌سنجد؛ اینجا فقط خواندن و اعتبارسنجی است.
 */
export async function assertUnitPayable(
  actor: Actor,
  unitEntryId: number,
  target: { projectId: number | null; receiverUserId: number | null },
  /** مبلغِ قسط به ارزِ کارکرد (۲.۲۵.۰)؛ خالی = کلِ مانده. پیش از ساختِ ردیف سنجیده می‌شود. */
  part?: string | null,
) {
  assertCanView(actor, 'finance');
  const unit = (await q().select().from(unitEntries).where(eq(unitEntries.id, unitEntryId)))[0];
  if (!unit) throw new PayoutError('not_found');
  if (unit.status === 'paid') throw new PayoutError('already_paid');
  if (unit.status === 'requested') throw new PayoutError('has_request');
  const open = await q().select({ id: paymentRequests.id }).from(paymentRequests)
    .where(and(eq(paymentRequests.unitEntryId, unitEntryId), inArray(paymentRequests.status, ['pending', 'approved'])))
    .limit(1);
  if (open.length > 0) throw new PayoutError('has_request');
  if (unit.projectId !== target.projectId || unit.userId !== target.receiverUserId) throw new PayoutError('mismatch');
  return { ...unit, part: installmentPart(part, unit.amount, unit.paidAmount) };
}

/**
 * ردیفِ دفترِ تازه که یک کارکرد را می‌پردازد (پورتِ `from_unit` ِ فرمِ دفتر).
 * ⚠️ سنجش، ثبتِ ردیف و قسط در یک تراکنش با قفلِ ردیفِ کارکرد (ممیزیِ ۲۰۲۶-۱۲):
 * پیش از این دو فرمِ هم‌زمان هر دو کارکرد را «پرداخت‌نشده» می‌دیدند، و اگر ثبتِ
 * قسط شکست می‌خورد ردیفِ برداشت بی‌کارکرد می‌ماند.
 * قسط: «از طلب کم شود» اگر به ارزِ خودِ کارکرد است، همان مبلغِ قسط است؛ در ارزِ
 * دیگر، کلِ مانده.
 */
export async function createEntryPayingUnit(actor: Actor, input: EntryInput, unitEntryId: number): Promise<number> {
  return inTx(async () => {
    await q().select({ id: unitEntries.id }).from(unitEntries).where(eq(unitEntries.id, unitEntryId)).for('update');
    const unit = await assertUnitPayable(actor, unitEntryId, { projectId: input.projectId, receiverUserId: input.receiverUserId });
    const unitPart = input.settledCurrencyId === unit.currencyId
      ? installmentPart(input.amountSettled, unit.amount, unit.paidAmount)
      : unit.part;
    const ledgerId = await createEntry(actor, input);
    await markUnitPaid(actor, unitEntryId, ledgerId, unitPart);
    return ledgerId;
  });
}

/**
 * یک قسط روی کارکرد، وصل به ردیفِ دفتر — پورتِ `Unit_Entries::mark_paid`.
 * `part` خالی = کلِ مانده (رفتارِ قبلی: کلِ ردیف پرداخت‌شده).
 */
export async function markUnitPaid(actor: Actor, unitEntryId: number, ledgerId: number, part?: string | null): Promise<void> {
  assertCanView(actor, 'finance');
  const [before] = await q().select({ status: unitEntries.status, amount: unitEntries.amount, paid: unitEntries.paidAmount })
    .from(unitEntries).where(eq(unitEntries.id, unitEntryId));
  if (!before) throw new PayoutError('not_found');
  const amount = installmentPart(part, before.amount, before.paid);
  await recordUnitPayment(actor, unitEntryId, ledgerId, amount);
  await audit(actor, 'unit.paid', unitEntryId, before.status, { ledgerId, part: amount });
}

/**
 * پرداخت‌های بی‌پروژه — پورتِ `no_project_html`: ردیف‌هایی که با «جداسازی»
 * از پروژهٔ حذف‌شده مانده‌اند. پول در دفتر هست؛ نامِ پروژه در یادداشت.
 */
export async function listDetachedPayments(actor: Actor) {
  assertCanView(actor, 'finance');
  const rows = await q().select({
    id: projectPayments.id,
    paidAt: projectPayments.paidAt,
    direction: projectPayments.direction,
    amount: projectPayments.amount,
    currencyCode: currencies.code,
    note: projectPayments.note,
    userId: projectPayments.userId,
    userName: users.name,
    ledgerId: projectPayments.ledgerId,
    receiptIds: ledger.receiptIds,
    // برای دیالوگِ جزئیات (۳.۱۵.۰): حساب و شرحِ ردیفِ دفتر.
    accountName: accounts.name,
    ledgerDescription: ledger.description,
  })
    .from(projectPayments)
    .leftJoin(users, eq(users.id, projectPayments.userId))
    .leftJoin(currencies, eq(currencies.id, projectPayments.currencyId))
    .leftJoin(ledger, eq(ledger.id, projectPayments.ledgerId))
    .leftJoin(accounts, eq(accounts.id, ledger.accountId))
    .where(isNull(projectPayments.projectId))
    .orderBy(desc(projectPayments.id));
  // همهٔ رسیدها با یک کوئری (R-PERF-01).
  const summaries = await fileSummaries([...new Set(rows.flatMap((r) => r.receiptIds ?? []))]);
  const byId = new Map(summaries.map((f) => [f.id, f]));
  return rows.map(({ receiptIds, paidAt, ...r }) => ({
    ...r,
    paidAt: paidAt ?? null,
    receiptId: receiptIds?.[0] ?? null,
    receipts: (receiptIds ?? []).map((id) => byId.get(id)).filter((f): f is NonNullable<typeof f> => Boolean(f)),
  }));
}

/**
 * پورتِ `maybe_create_recurring`: قالبِ هزینه از همین ردیفِ برداشت — فروشنده =
 * گیرنده، دسته = اولین تگ، سررسیدِ بعدی یک دوره بعد از تاریخِ ردیف (این ردیف
 * نوبتِ فعلی را پوشانده)، «یک‌بار» همان تاریخ.
 */
export async function makeRecurringFromEntry(
  actor: Actor,
  entry: EntryInput,
  opts: { kind: ExpenseKind; unit: string; count: number },
) {
  const vendorName = entry.receiverUserId
    ? (await q().select({ name: users.name }).from(users).where(eq(users.id, entry.receiverUserId)))[0]?.name ?? ''
    : entry.receiverLabel;
  const unit = normalizeUnit(opts.unit);
  const count = Math.max(1, opts.count);
  const next = opts.kind === 'once' ? entry.entryDate : computeNext(entry.entryDate, unit, count);
  return saveRecurring(actor, {
    id: null,
    title: entry.description.trim() || vendorName || 'هزینه',
    amount: entry.amount,
    currencyId: entry.currencyId,
    kind: opts.kind,
    intervalUnit: unit,
    intervalCount: count,
    startDate: entry.entryDate,
    nextDueDate: next,
    accountId: entry.accountId,
    vendorId: null,
    vendorName,
    categoryTagId: entry.tagIds[0] ?? null,
    note: '',
    isActive: true,
  });
}

/** تأیید یا ردِ درخواست. */
export async function decideRequest(
  actor: Actor,
  requestId: number,
  decision: 'approved' | 'rejected',
  note: string,
) {
  // ⚠️ تأیید/رد تصمیمِ **مالک** است (`manage_options`)؛ حسابدار فقط پرداخت می‌کند.
  assertOwner(actor);

  const rows = await q().select().from(paymentRequests).where(eq(paymentRequests.id, requestId));
  const request = rows[0];
  if (!request) throw new PayoutError('not_found');

  /**
   * ⚠️ فقط از «در انتظار» — و اتمی: `where status = 'pending' … returning`.
   * پیش از این وضعیتِ قبلی سنجیده نمی‌شد؛ تأییدِ دوباره از تلگرام/MCP می‌توانست
   * درخواستِ **پرداخت‌شده** را به «تأییدشده» یا «ردشده» برگرداند (ممیزیِ ۲۰۲۶-۱۲).
   */
  await inTx(async () => {
    const updated = await q().update(paymentRequests).set({
      status: decision,
      decisionNote: note,
      decidedBy: actor.id,
      decidedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(eq(paymentRequests.id, requestId), eq(paymentRequests.status, 'pending')))
      .returning({ id: paymentRequests.id });
    if (updated.length === 0) throw new EntryGuardError('already_decided');

    await audit(actor, `request.${decision}`, requestId, request.status, decision);

    /**
     * ⚠️ ردِ درخواستِ کارکرد: کارکرد دیگر درخواستِ باز ندارد و باید از
     * «درخواست‌شده» بیرون بیاید — وگرنه نه قابلِ درخواستِ دوباره بود و نه در
     * فهرستِ «پرداختِ مستقیم» دیده می‌شد.
     */
    if (decision === 'rejected' && request.unitEntryId) await syncUnit(request.unitEntryId);
  });

  /**
   * پورتِ `payment_decided` — به **خودِ** درخواست‌دهنده.
   *
   * ⚠️ توضیحِ تصمیم داخلِ متن می‌آید: «رد شد» بدونِ دلیل، کاربر را به یک
   * پیامِ دیگر وامی‌دارد.
   *
   * ⚠️ نوعِ تأیید و رد جداست (پورتِ `payment_approved` / `payment_rejected`):
   * فهرستِ اعلان‌ها تأیید را سبز و رد را قرمز نشان می‌دهد؛ با یک نوعِ مشترک
   * این دو از هم قابلِ تشخیص نبودند.
   *
   * ⚠️ نشانی `/my-money` است، نه `/finance`: درخواست‌دهنده عضو است و
   * حسابداری را نمی‌بیند — کلیک روی اعلان «دسترسی ندارید» نشان می‌داد.
   */
  if (request.userId !== actor.id) {
    await notify([request.userId], {
      type: decision === 'approved' ? 'payment.approved' : 'payment.rejected',
      title: decision === 'approved' ? 'درخواست پرداخت شما تأیید شد' : 'درخواست پرداخت شما رد شد',
      body: note.trim() === '' ? '' : 'توضیح: {note}',
      params: { note: note.trim() },
      url: '/my-money',
    });
  }
}

/**
 * ثبتِ پرداختِ یک درخواست در حسابداری.
 *
 * ⚠️ R-TEAM-10 — وضعیتِ `paid` **همیشه** باید ردیفِ بانکی داشته باشد؛ در
 * دیتابیس هم check constraint دارد. پس ترتیب مهم است: اول ردیفِ دفتر نوشته
 * می‌شود، بعد وضعیت به `paid` می‌رود — نه برعکس.
 */
export async function payRequest(
  actor: Actor,
  requestId: number,
  input: { accountId: number; entryDate: string; amount?: string | null },
) {
  assertCanManage(actor, 'finance');
  /**
   * ⚠️ همه در یک تراکنش با قفلِ ردیفِ درخواست (ممیزیِ ۲۰۲۶-۱۲): دو پرداختِ
   * هم‌زمان هر دو «تأییدشده» می‌دیدند و دو ردیفِ برداشت می‌ساختند. حالا دومی
   * منتظرِ اولی می‌ماند و «پرداخت‌شده» می‌بیند؛ شکستِ هر گام ردیفِ دفتر را هم
   * برمی‌گرداند. اعلان فقط پس از ثبتِ موفق می‌رود.
   */
  const done = await inTx(() => payRequestTx(actor, requestId, input));
  // پورتِ `payment_paid` — عضو باید بداند پولش رفته. نشانی مثلِ تصمیم: `/my-money`.
  if (done.notifyUserId !== null) {
    await notify([done.notifyUserId], {
      type: 'payment.paid',
      title: 'پرداختِ شما ثبت شد',
      body: '{amount} — «{project}»',
      params: { amount: done.amount, project: done.projectTitle },
      url: '/my-money',
    });
  }
  return { ledgerId: done.ledgerId, closedUnitEntryId: done.closedUnitEntryId };
}

async function payRequestTx(
  actor: Actor,
  requestId: number,
  input: { accountId: number; entryDate: string; amount?: string | null },
) {
  const rows = await q().select().from(paymentRequests).where(eq(paymentRequests.id, requestId)).for('update');
  const request = rows[0];
  if (!request) throw new PayoutError('not_found');

  /**
   * ⚠️ ترتیب مهم است: این گاردها **پیش از** نوشتنِ ردیفِ دفتر می‌آیند.
   * اگر بعد می‌آمدند، یک درخواستِ ردشده اول یک ردیفِ خرجِ واقعی می‌ساخت و بعد
   * رد می‌شد — یعنی پول از حساب می‌رفت بی‌آنکه درخواستی پرداخت شده باشد.
   */
  if (request.status === 'rejected') throw new PayoutError('rejected');   // R-TEAM-07
  if (request.status === 'paid') throw new PayoutError('already_paid');   // ضدِ پرداختِ دوباره
  // حسابدار فقط درخواستِ **تأییدشده** را می‌پردازد؛ مالک می‌تواند در انتظار را هم یک‌جا بپردازد.
  if (request.status === 'pending' && !isOwner(actor)) throw new PayoutError('not_approved');
  if (request.currencyId === null) throw new PayoutError('no_currency');

  const project = (await q().select({ title: projects.title })
    .from(projects).where(eq(projects.id, request.projectId)))[0];
  const member = (await q().select({ name: users.name })
    .from(users).where(eq(users.id, request.userId)))[0];

  // ردیفِ دفتر — همان گاردهای حسابداری (قفلِ دوره، اعتبارسنجی) اعمال می‌شوند.
  // مبلغِ درخواست معادلِ تعهد است؛ مبلغِ بانکی (اگر نوشته شده) در ارزِ حساب.
  const bank = await bankAmount(input, request.amount, request.currencyId);
  const ledgerId = await createEntry(actor, {
    accountId: input.accountId,
    entryDate: input.entryDate,
    direction: 'out',
    amount: bank.amount,
    currencyId: bank.currencyId,
    amountSettled: request.amount,
    settledCurrencyId: request.currencyId,
    description: `پرداخت به ${member?.name ?? 'عضو'} — ${project?.title ?? 'پروژه'}`,
    projectId: request.projectId,
    tagIds: [],
    officeId: null,
    payerUserId: null,
    payerLabel: '',
    receiverUserId: request.userId,
    receiverLabel: member?.name ?? '',
  });

  // دامنه تصمیم می‌گیرد که چه چیزی بسته شود (درخواست و شاید ردیفِ کارِ تعدادی).
  const result = markPaid(
    { id: request.id, amount: request.amount, status: request.status, unitEntryId: request.unitEntryId },
    ledgerId,
  );

  await q().update(paymentRequests).set({
    status: 'paid',
    ledgerId,
    // مهرِ تصمیم — بایگانیِ پس از قفل روی همین تاریخ حساب می‌شود.
    decidedBy: request.decidedBy ?? actor.id,
    decidedAt: request.decidedAt ?? new Date(),
    updatedAt: new Date(),
  }).where(eq(paymentRequests.id, requestId));

  /**
   * ⚠️ ردیفِ کارِ تعدادی که این درخواست می‌بندد، باید **واقعاً** بسته شود —
   * پورتِ `Unit_Entries::mark_paid()`. `markPaid` شناسه‌اش را برمی‌گرداند ولی
   * تا پیش از این هیچ‌کس آن را نمی‌نوشت: ردیف تا ابد «درخواست‌شده» می‌ماند،
   * گزارش‌ها پرداخت‌نشده حسابش می‌کردند، عضو «قابلِ درخواست» می‌ماند و
   * گاردِ پرداختِ دوباره (R-TEAM-08) عملاً از کار افتاده بود.
   */
  if (result?.closesUnitEntryId) {
    // قسطی به اندازهٔ همین درخواست (= ماندهٔ لحظهٔ درخواست، ۲.۲۵.۰)؛ بیش از مانده بریده می‌شود.
    const [unit] = await q().select({ amount: unitEntries.amount, paid: unitEntries.paidAmount })
      .from(unitEntries).where(eq(unitEntries.id, result.closesUnitEntryId));
    const remaining = unit ? unitRemaining(unit.amount, unit.paid) : 0;
    const part = Math.min(Number(request.amount), remaining);
    if (part > 0) await recordUnitPayment(actor, result.closesUnitEntryId, ledgerId, part.toFixed(4));
    else await syncUnit(result.closesUnitEntryId);
  }

  await audit(actor, 'request.paid', requestId, request.status, { ledgerId, result });

  return {
    ledgerId,
    closedUnitEntryId: result?.closesUnitEntryId ?? null,
    notifyUserId: request.userId !== actor.id ? request.userId : null,
    amount: request.amount,
    projectTitle: project?.title ?? '',
  };
}

/* ------------------------------------------------------------------ *
 * هزینه‌های دوره‌ای
 * ------------------------------------------------------------------ */

export async function listRecurring(actor: Actor) {
  assertCanView(actor, 'finance');
  const { source, baseCurrencyId } = await rateSource();
  const rows = await q()
    .select({
      id: recurringExpenses.id,
      title: recurringExpenses.title,
      amount: recurringExpenses.amount,
      currencyId: recurringExpenses.currencyId,
      currencyCode: currencies.code,
      kind: recurringExpenses.kind,
      intervalUnit: recurringExpenses.intervalUnit,
      intervalCount: recurringExpenses.intervalCount,
      nextDueDate: recurringExpenses.nextDueDate,
      accountId: recurringExpenses.accountId,
      accountName: accounts.name,
      vendorId: recurringExpenses.vendorId,
      vendorName: vendors.name,
      isActive: recurringExpenses.isActive,
      categoryTagId: recurringExpenses.categoryTagId,
      categoryName: tags.name,
      note: recurringExpenses.note,
      chargeUserId: recurringExpenses.chargeUserId,
      chargePct: recurringExpenses.chargePct,
      chargeUserName: users.name,
    })
    .from(recurringExpenses)
    .leftJoin(currencies, eq(currencies.id, recurringExpenses.currencyId))
    .leftJoin(users, eq(users.id, recurringExpenses.chargeUserId))
    .leftJoin(accounts, eq(accounts.id, recurringExpenses.accountId))
    .leftJoin(vendors, eq(vendors.id, recurringExpenses.vendorId))
    .leftJoin(tags, eq(tags.id, recurringExpenses.categoryTagId))
    .orderBy(recurringExpenses.nextDueDate);
  // معادلِ یورو به نرخِ روز — برای ستون و جمعِ فهرست (پورتِ `eur` ِ صفحهٔ هزینه‌ها)؛ بی‌نرخ = null.
  return rows.map((r) => ({
    ...r,
    amountEur: r.currencyId ? convert(source, r.amount, r.currencyId, baseCurrencyId) : null,
  }));
}

export interface RecurringInput {
  id: number | null;
  title: string;
  amount: string;
  currencyId: number;
  kind: ExpenseKind;
  intervalUnit: string;
  intervalCount: number;
  startDate: string;
  nextDueDate: string;
  accountId: number | null;
  vendorId: number | null;
  /** فروشنده به **نام** — ساخته می‌شود اگر نباشد (پورتِ `find_or_create`)؛ بر `vendorId` مقدم است. */
  vendorName?: string;
  /** دستهٔ هزینه، یادداشت و فعال/غیرفعال — پیش از این ذخیره نمی‌شدند. */
  categoryTagId?: number | null;
  note?: string;
  isActive?: boolean;
  /** به حسابِ این عضو (۲.۴۹.۰) — هر نوبتِ پرداخت سهمش را بدهکار می‌کند. */
  chargeUserId?: number | null;
  /** سهمِ عضو، درصد؛ پیش‌فرض ۱۰۰. */
  chargePct?: string | null;
}

export async function saveRecurring(actor: Actor, input: RecurringInput) {
  assertCanManage(actor, 'finance');

  const values = {
    categoryTagId: input.categoryTagId ?? null,
    note: (input.note ?? '').trim(),
    isActive: input.isActive ?? true,
    title: input.title.trim(),
    amount: input.amount,
    currencyId: input.currencyId,
    kind: input.kind,
    intervalUnit: normalizeUnit(input.intervalUnit) as IntervalUnit,
    intervalCount: Math.max(1, input.intervalCount),
    startDate: input.startDate,
    nextDueDate: input.nextDueDate || input.startDate,
    accountId: input.accountId,
    vendorId: input.vendorName?.trim() ? await findOrCreateVendor(input.vendorName) : input.vendorId,
    chargeUserId: input.chargeUserId ?? null,
    chargePct: input.chargeUserId ? parseShare(input.chargePct) : '100',
  };

  if (input.id) {
    await q().update(recurringExpenses)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(recurringExpenses.id, input.id));
    await audit(actor, 'recurring.update', input.id, null, values);
    return input.id;
  }

  const rows = await q().insert(recurringExpenses).values(values)
    .returning({ id: recurringExpenses.id });
  await audit(actor, 'recurring.create', rows[0]!.id, null, values);
  return rows[0]!.id;
}

export async function deleteRecurring(actor: Actor, id: number) {
  assertCanManage(actor, 'finance');
  await q().delete(recurringExpenses).where(eq(recurringExpenses.id, id));
  await audit(actor, 'recurring.delete', id);
}

/**
 * پرداختِ یک نوبت از هزینهٔ دوره‌ای.
 *
 * ⚠️ ترتیبِ گاردها عمدی است:
 *  ۱. **قفلِ دوره** — پیش از هر چیز، و اگر بسته باشد سررسید هم **جلو نمی‌رود**
 *     تا نوبت بی‌صدا گم نشود.
 *  ۲. **بی‌اثریِ کلیکِ دوباره** — با تاریخِ سررسیدی که کاربر دیده.
 */
export async function payRecurring(actor: Actor, id: number, expectedDue: string | null) {
  assertCanManage(actor, 'finance');
  // ⚠️ یک تراکنش با قفلِ ردیفِ قالب: دو کلیکِ هم‌زمان هر دو از گاردِ «سررسیدِ
  // مورد انتظار» رد می‌شدند و یک نوبت دو بار در دفتر می‌نشست (ممیزیِ ۲۰۲۶-۱۲).
  return inTx(() => payRecurringTx(actor, id, expectedDue));
}

async function payRecurringTx(actor: Actor, id: number, expectedDue: string | null) {
  const rows = await q().select().from(recurringExpenses).where(eq(recurringExpenses.id, id)).for('update');
  const expense = rows[0];
  if (!expense) throw new RecurringPayError('not_found');

  // گاردِ ۱ — قفلِ دوره. اگر بسته باشد اینجا می‌ایستد و چیزی تغییر نمی‌کند.
  assertWritable(await currentLockDate(), expense.nextDueDate);

  // گاردِ ۲ — تکرار.
  const plan = planPay(
    {
      kind: expense.kind as ExpenseKind,
      nextDueDate: expense.nextDueDate,
      intervalUnit: normalizeUnit(expense.intervalUnit),
      intervalCount: expense.intervalCount,
      accountId: expense.accountId,
    },
    expectedDue,
  );

  let ledgerId: number | null = null;
  // بدونِ ارز نمی‌شود ردیفِ دفتر نوشت؛ سررسید هم جلو نمی‌رود تا نوبت گم نشود.
  if (plan.bookLedger && expense.currencyId === null) throw new PayoutError('no_currency');

  if (plan.bookLedger) {
    const vendorName = expense.vendorId
      ? (await q().select({ name: vendors.name }).from(vendors).where(eq(vendors.id, expense.vendorId)))[0]?.name
      : null;

    ledgerId = await createEntry(actor, {
      accountId: expense.accountId!,
      entryDate: expense.nextDueDate,
      direction: 'out',
      amount: expense.amount,
      currencyId: expense.currencyId!,
      description: expense.title,
      projectId: null,
      // پورتِ `pay()`: فروشنده و دستهٔ هزینه روی ردیفِ دفتر می‌نشینند.
      vendorId: expense.vendorId,
      tagIds: expense.categoryTagId ? [expense.categoryTagId] : [],
      officeId: null,
      payerUserId: null,
      payerLabel: '',
      receiverUserId: null,
      receiverLabel: vendorName ?? '',
    });
  }

  // اشتراکِ یک عضو: سهمش از همین نوبت به بدهی‌اش در «حسابِ اعضا» اضافه می‌شود.
  if (expense.chargeUserId) {
    await chargeFromRecurring(actor, {
      id: expense.id, title: expense.title, amount: expense.amount, currencyId: expense.currencyId,
      chargeUserId: expense.chargeUserId, chargePct: expense.chargePct, nextDueDate: expense.nextDueDate,
    }, ledgerId);
  }

  if (plan.after.type === 'deactivate') {
    await q().update(recurringExpenses)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(recurringExpenses.id, id));
  } else {
    await q().update(recurringExpenses)
      .set({ nextDueDate: plan.after.nextDueDate, updatedAt: new Date() })
      .where(eq(recurringExpenses.id, id));
  }

  await audit(actor, 'recurring.pay', id, expense.nextDueDate, { ledgerId, after: plan.after });
  return { ledgerId, after: plan.after };
}

export { computeNext, inArray, isNull, ledger, canManageSection };

/**
 * دفترچهٔ بانکیِ اعضا.
 *
 * ⚠️ عضوِ سابقی که **تسویه شده** دیده نمی‌شود. دفترچه برای **پرداختن** است؛
 * وقتی چیزی به کسی بدهکار نیستیم، شمارهٔ حسابش دلیلی ندارد جلوی چشم باشد.
 * دادهٔ خودش پاک نمی‌شود — فقط از این فهرست کنار می‌رود.
 *
 * ⚠️ شمارهٔ تماس فقط برای دسترسیِ کامل: تلفن PII است و برای پرداخت لازم
 * نیست، پس حسابدارِ دامنه‌دار آن را نمی‌بیند. نسخهٔ قبلی هم همین تفکیک را دارد.
 */
export async function bankDirectory(actor: Actor) {
  assertCanView(actor, 'finance');

  // ⚠️ تلفن PII است و برای پرداخت لازم نیست — فقط مالک (پورتِ `ACCESS_FULL`).
  await accountScope(actor);
  const showPhone = isOwner(actor);

  const [members, debtors, openRequests, unpaidUnits] = await Promise.all([
    q().selectDistinct({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      bankAccount: users.bankAccount,
      bankIban: users.bankIban,
      bankCard: users.bankCard,
      memberState: users.memberState,
      deletedAt: users.deletedAt,
    })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .where(and(eq(userRoles.role, 'member'), isNull(users.deletedAt)))
      .orderBy(users.name),

    // قراردادی که هنوز مانده دارد.
    q().execute(sql`
      select pm.user_id as id
      from project_members pm
      group by pm.user_id
      having sum(pm.agreed_amount::numeric) > 0
    `),

    q().select({ id: paymentRequests.userId })
      .from(paymentRequests)
      .where(inArray(paymentRequests.status, ['pending', 'approved'])),

    q().select({ id: unitEntries.userId })
      .from(unitEntries)
      .where(inArray(unitEntries.status, ['unpaid', 'requested'])),
  ]);

  const payable = new Set<number>([
    ...(debtors as unknown as Array<{ id: number }>).map((r) => Number(r.id)),
    ...openRequests.map((r) => r.id),
    ...unpaidUnits.map((r) => r.id),
  ]);

  return {
    showPhone,
    rows: members
      // عضوِ فعال همیشه می‌ماند؛ سابق فقط اگر هنوز طلبی هست.
      .filter((m) => m.memberState === 'active' || payable.has(m.id))
      .map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        isFormer: m.memberState !== 'active',
        phone: showPhone ? (m.phone || '') : '',
        account: m.bankAccount || '',
        iban: m.bankIban || '',
        card: m.bankCard || '',
      })),
  };
}
