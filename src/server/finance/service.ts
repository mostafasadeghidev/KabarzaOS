import { normalizeAccountNumber, normalizeCard, normalizeIban } from '@/domain/finance/bank';
import { format as formatMoney } from '@/domain/money/money';
import { buildTimelines, lastActorOf } from '@/domain/ledger/timeline';
import { tagName } from '@/db/tag-name';
import { currentLocale } from '@/i18n/server';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import { inTx, q } from './tx';
import {
  accounts, accountUsers, auditLog, currencies, exchangeRates, fiscalClosings, fiscalLocks,
  ledger, offices, projectMembers, projectPayments, projects, tagRelations, tags, users, vendors, userPermissions, userRoles, unitEntries, projectClients,
  memberAccountEntries, paymentRequests, unitPayments,
  salaryPayments,
} from '@/db/schema';
import { canManageSection, canViewSection, type Actor } from '@/domain/access/permissions';
import { assertCanManage, assertCanView, ForbiddenError, visibleScopes } from '@/domain/access/guard';
import { buildTransferLegs, computeAmounts, validateEntry, withSettledEur, type TransferInput, MissingRateError } from '@/domain/ledger/amounts';
import {
  assertDeletable, assertWritable, closingBalance, isValidCloseDate, nextLockDate, periodStart,
} from '@/domain/ledger/fiscal';
import { planReceipts } from '@/domain/files/upload';
import { learnedRate, paymentNote, planPaymentMirror } from '@/domain/ledger/mirror';
import { unitRemaining } from '@/domain/team-money/unit-installments';
import { fileSummaries, removeFiles } from '@/server/files/service';
import { convert, decimalString, type RateSource } from '@/domain/currency/rates';
import { AccountError, assertAccountDeletable, canSeeAccount, visibleAccountIds } from '@/domain/finance/accounts';
import { userIdsWithCaps } from '@/server/people/tag-caps';
import { FINANCE_SCOPED_CAP, MANAGE_FINANCE_CAP } from '@/domain/access/project-scope';
import { relocateParty } from '@/domain/ledger/form-rules';
import type { FeeBearer } from '@/domain/ledger/transfer-fee';
import { eurCell } from '@/domain/ledger/eur-cell';
import { rateSource } from './rates';
import {
  balanceOf, EntryGuardError, eurRecomputable, installmentFromEntry, optionalPositiveAmount, splitSumMatches, transferLegEditBlocked,
} from '@/domain/finance/entry-guards';
import { installmentPart } from '@/domain/team-money/unit-installments';

/**
 * سرویسِ حسابداری.
 *
 * ⚠️ سه گاردِ حیاتی، همه در همین لایه (R-ARCH-01 و درسِ R-LEDGER-11 که در
 * نسخهٔ قبلی بعضی گاردها فقط در صفحه بودند):
 * ۱. مجوزِ بخشِ مالی
 * ۲. قفلِ دورهٔ مالی — پیش از هر نوشتن و حذف
 * ۳. اعتبارسنجیِ ردیف (توضیحاتِ الزامیِ پروژه‌ای)
 */

export class LedgerNotFoundError extends Error {
  constructor() {
    super('ledger_entry_not_found');
    this.name = 'LedgerNotFoundError';
  }
}

async function audit(actor: Actor, action: string, objectId: number, before?: unknown, after?: unknown) {
  await q().insert(auditLog).values({
    actorType: 'user',
    actorId: actor.id,
    action,
    objectType: 'ledger',
    objectId,
    before: before ?? null,
    after: after ?? null,
  });
}

/** تاریخِ قفلِ دورهٔ مالی — آخرین قفلِ ثبت‌شده. */
export async function currentLockDate(): Promise<string | null> {
  const rows = await q().select({ lockDate: fiscalLocks.lockDate })
    .from(fiscalLocks).orderBy(desc(fiscalLocks.id)).limit(1);
  return rows[0]?.lockDate ?? null;
}

/**
 * نرخ‌های ارز — یک بار خوانده و به‌صورتِ `RateSource` به دامنه داده می‌شود.
 * ⚠️ جدیدترین نرخِ هر جفت برنده است؛ دامنه به دیتابیس وابسته نیست.
 * پیاده‌سازی در `./rates` است — تا مخزنِ پروژه‌ها بی‌حلقه واردش کند؛ اینجا
 * فقط دوباره صادر می‌شود و واردکننده‌های قبلی دست نمی‌خورند.
 */
export { rateSource };

/**
 * حساب‌های قابلِ دیدن.
 * ⚠️ R-ACC-02 — علاوه بر scope ِ شرکتی/شخصی، **دامنهٔ حسابدار** هم اعمال می‌شود.
 */
export async function listAccounts(actor: Actor) {
  assertCanView(actor, 'finance');
  const scope = await accountScope(actor);

  const rows = await q()
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      currencyId: accounts.currencyId,
      currencyCode: currencies.code,
      openingBalance: accounts.openingBalance,
      officeId: accounts.officeId,
      officeName: offices.name,
      isActive: accounts.isActive,
      note: accounts.note,
      sortOrder: accounts.sortOrder,
      scope: accounts.scope,
      // مشخصاتِ بانکی (۲.۱۸.۰).
      bankName: accounts.bankName,
      holderName: accounts.holderName,
      accountNumber: accounts.accountNumber,
      iban: accounts.iban,
      cardNumber: accounts.cardNumber,
      /**
       * ماندهٔ **فعلی** — پورتِ ستونِ `balance_fmt` ِ فهرستِ حساب‌ها. یک زیرپرس‌وجوی
       * گروهی به‌ازای هر حساب، نه کوئری در حلقه.
       */
      balance: sql<string>`(${accounts.openingBalance} + coalesce((
        select sum(case when l.direction = 'in' then l.amount_account else -l.amount_account end)
        from ledger l where l.account_id = ${accounts.id}), 0))::text`,
    })
    .from(accounts)
    .leftJoin(currencies, eq(currencies.id, accounts.currencyId))
    .leftJoin(offices, eq(offices.id, accounts.officeId))
    .where(inArray(accounts.scope, visibleScopes(actor)))
    .orderBy(accounts.officeId, accounts.sortOrder, accounts.name);

  const allowed = new Set(visibleAccountIds({
    seesAll: scope.seesAll,
    assignedAccountIds: scope.assignedAccountIds,
    allAccountIds: rows.map((r) => r.id),
  }));
  return rows.filter((r) => allowed.has(r.id)).map((r) => ({ ...r, scope: r.scope as 'company' | 'private' }));
}

/**
 * دفترکلِ یک حساب + کارت‌های مانده.
 *
 * ⚠️ R-LEDGER-02 — مانده از `amount_account` جمع می‌شود، نه از `amount`:
 * مبلغِ ورودی ممکن است ارزِ دیگری باشد.
 */
export interface LedgerFilter {
  accountId: number;
  from?: string | null;
  to?: string | null;
  /** دستهٔ هزینه (تگِ `ledger_category`). */
  tagId?: number | null;
  projectId?: number | null;
  /** جستجوی نامِ پرداخت‌کننده/گیرنده. */
  party?: string | null;
  page?: number;
  perPage?: number;
  /**
   * ردیف‌های دورهٔ بسته را هم نشان بده. پیش‌فرض (پورتِ `for_account($since)`):
   * دفتر از فردای قفل شروع می‌شود و ماندهٔ پیش از آن به‌صورتِ «مانده از سال
   * قبل» منتقل می‌شود؛ وگرنه سال‌های بسته تا ابد فهرستِ فعال را پر می‌کردند.
   */
  includeLocked?: boolean;
}

/** گزینه‌های تعدادِ ردیف در صفحه — همان مقادیرِ نسخهٔ قبلی. */
export const LEDGER_PER_PAGE = [25, 50, 100, 200] as const;
const DEFAULT_PER_PAGE = 50;

export async function getLedger(actor: Actor, input: LedgerFilter) {
  assertCanView(actor, 'finance');

  const accountRows = await q()
    .select({
      id: accounts.id,
      name: accounts.name,
      currencyId: accounts.currencyId,
      currencyCode: currencies.code,
      openingBalance: accounts.openingBalance,
      scope: accounts.scope,
    })
    .from(accounts)
    .leftJoin(currencies, eq(currencies.id, accounts.currencyId))
    .where(eq(accounts.id, input.accountId));

  const account = accountRows[0];
  if (!account) throw new LedgerNotFoundError();
  if (!visibleScopes(actor).includes(account.scope as 'company' | 'private')) {
    throw new LedgerNotFoundError();
  }
  // ⚠️ R-ACC-02 — حسابِ خارج از دامنهٔ حسابدار «یافت نشد» است، نه «ممنوع».
  if (!canSeeAccount(input.accountId, await accountScope(actor))) {
    throw new LedgerNotFoundError();
  }

  const payer = users;
  const receiver = alias(users, 'receiver');

  const lockDate = await currentLockDate();
  // نمای دوره: بدونِ بازهٔ صریح و بدونِ «همه»، ردیف‌های ≤ قفل پنهان‌اند.
  const periodScoped = Boolean(lockDate) && !input.includeLocked && !input.from;

  const conditions = [eq(ledger.accountId, input.accountId)];
  if (periodScoped) conditions.push(gt(ledger.entryDate, lockDate!));
  if (input.from) conditions.push(gte(ledger.entryDate, input.from));
  if (input.to) conditions.push(lte(ledger.entryDate, input.to));
  if (input.projectId) conditions.push(eq(ledger.projectId, input.projectId));
  if (input.tagId) {
    /**
     * ⚠️ زیرپرس‌وجو، نه join: تگ رابطهٔ چند‌به‌چند است و join ردیف‌ها را
     * تکرار می‌کرد — جمع‌ها دو برابر می‌شدند.
     */
    conditions.push(sql`exists (
      select 1 from tag_relations tr
      where tr.object_type = 'ledger' and tr.object_id = ${ledger.id}
        and tr.tag_id = ${input.tagId}
    )`);
  }

  /**
   * جستجوی طرف‌حساب روی **نامِ** پرداخت‌کننده/گیرنده و برچسبِ آزادشان است —
   * نه روی شرح. نسخهٔ قبلی هم دقیقاً همین چهار میدان را می‌گردد.
   */
  const party = (input.party ?? '').trim();
  if (party !== '') {
    const needle = `%${party.toLowerCase()}%`;
    conditions.push(sql`(
      lower(coalesce(${payer.name}, '')) like ${needle}
      or lower(coalesce(${receiver.name}, '')) like ${needle}
      or lower(coalesce(${ledger.payerLabel}, '')) like ${needle}
      or lower(coalesce(${ledger.receiverLabel}, '')) like ${needle}
    )`);
  }

  const perPage = LEDGER_PER_PAGE.includes(input.perPage as 25)
    ? (input.perPage as number)
    : DEFAULT_PER_PAGE;
  const page = Math.max(1, Math.trunc(input.page ?? 1) || 1);
  const rows = await q()
    .select({
      id: ledger.id,
      entryDate: ledger.entryDate,
      direction: ledger.direction,
      description: ledger.description,
      amount: ledger.amount,
      currencyId: ledger.currencyId,
      amountAccount: ledger.amountAccount,
      amountEur: ledger.amountEur,
      /** هزینهٔ انتقالِ به عهدهٔ عضو، درصد (۲.۲۵.۰). */
      transferFeePct: ledger.transferFeePct,
      transferFeeBy: ledger.transferFeeBy,
      payerLabel: ledger.payerLabel,
      payerName: payer.name,
      receiverLabel: ledger.receiverLabel,
      receiverName: receiver.name,
      projectId: ledger.projectId,
      projectTitle: projects.title,
      receiptIds: ledger.receiptIds,
      /**
       * ⚠️ فیلدهایی که فرمِ ویرایش لازم دارد و پیش از این نمی‌رسیدند — پس
       * ذخیرهٔ بدونِ تغییر، پیوندِ کاربر، تسویه و «قابلِ بازپرداخت» را می‌انداخت.
       */
      payerUserId: ledger.payerUserId,
      receiverUserId: ledger.receiverUserId,
      officeId: ledger.officeId,
      tagIds: sql<number[]>`coalesce((select array_agg(tr.tag_id order by tr.tag_id)
        from tag_relations tr where tr.object_type = 'ledger' and tr.object_id = ${ledger.id}), '{}')`,
      amountSettled: projectPayments.amountSettled,
      settledCurrencyId: projectPayments.settledCurrencyId,
      mirrorDirection: projectPayments.direction,
      transferGroup: ledger.transferGroup,
      /** «یک واریز برای چند پروژه» (۲.۲۷.۰) — جایگاه و تعداد برای نشانِ «۱ از ۳». */
      splitGroup: ledger.splitGroup,
      splitCount: sql<number | null>`case when ${ledger.splitGroup} is null then null else
        (select count(*)::int from ledger s where s.split_group = ${ledger.splitGroup}) end`,
      splitIndex: sql<number | null>`case when ${ledger.splitGroup} is null then null else
        (select count(*)::int from ledger s where s.split_group = ${ledger.splitGroup} and s.id <= ${ledger.id}) end`,
      splitTotal: sql<string | null>`case when ${ledger.splitGroup} is null then null else
        (select sum(s.amount)::text from ledger s where s.split_group = ${ledger.splitGroup}) end`,
    })
    .from(ledger)
    .leftJoin(payer, eq(payer.id, ledger.payerUserId))
    .leftJoin(receiver, eq(receiver.id, ledger.receiverUserId))
    .leftJoin(projects, eq(projects.id, ledger.projectId))
    .leftJoin(projectPayments, eq(projectPayments.ledgerId, ledger.id))
    .where(and(...conditions))
    .orderBy(desc(ledger.entryDate), desc(ledger.id))
    .limit(perPage)
    .offset((page - 1) * perPage);

  /**
   * تاریخچهٔ که/کِی — پورتِ `edit_log` ِ نسخهٔ قبلی، ولی از همان audit_log ِ
   * مشترک، نه یک ستونِ JSON ِ موازی: همهٔ رویدادهای ثبت/ویرایشِ ردیف‌های این
   * صفحه در **یک** کوئری؛ «توسط» = آخرین رویداد (پیش از این فقط همان یکی
   * خوانده می‌شد و مودالِ جزئیات تاریخچه‌ای نداشت).
   */
  const eventRows = rows.length === 0 ? [] : await q().execute(sql`
    select a.object_id as id, a.action, a.created_at as at, u.name
    from audit_log a
    left join users u on u.id = a.actor_id
    where a.object_type = 'ledger'
      and a.action in ('ledger.create', 'ledger.update', 'ledger.transfer')
      and a.object_id in ${sql.raw(`(${rows.map((r) => r.id).join(',')})`)}
    order by a.object_id, a.id
  `) as unknown as Array<{ id: number | string; action: string; at: Date | string; name: string | null }>;
  const timelines = buildTimelines(eventRows);

  const [countRow] = await q()
    .select({ n: sql<number>`count(*)::int` })
    .from(ledger)
    .leftJoin(payer, eq(payer.id, ledger.payerUserId))
    .leftJoin(receiver, eq(receiver.id, ledger.receiverUserId))
    .where(and(...conditions));
  const total = countRow?.n ?? 0;

  /**
   * مانده‌ها — یک کوئریِ گروهی، نه جمع در حافظه روی صفحهٔ فیلترشده.
   * ⚠️ پورتِ `Accounts::balance($since)`: در نمای دوره، «مانده اولیه» = ماندهٔ
   * منتقل‌شده (اولیه + خالصِ تا قفل) و واریز/برداشت فقط ردیف‌های **بعد از**
   * قفل؛ ماندهٔ نهایی همان رقمِ همیشگی می‌ماند تا دو نما با هم نخوانَد نداشته باشند.
   */
  const totalsQuery = q()
    .select({
      direction: ledger.direction,
      total: sql<string>`coalesce(sum(${ledger.amountAccount}), 0)::text`,
    })
    .from(ledger);
  /**
   * ⚠️ استثنا (۲.۲۵.۰): «نمای دورهٔ بسته» از تبِ «دوره‌های بسته» (همه + «تا» ≤ قفل)
   * جمع‌های **همان دوره** را نشان می‌دهد — همان ارقامِ خلاصهٔ منجمد. کارت‌های کلِ
   * حساب کنارِ ردیف‌های یک دورهٔ قدیمی دو عددِ ناهمخوان می‌ساخت.
   */
  const closedView = Boolean(lockDate) && Boolean(input.includeLocked) && Boolean(input.to) && input.to! <= lockDate!;
  const [totals, carried] = await Promise.all([
    totalsQuery
      .where(closedView
        ? and(
            eq(ledger.accountId, input.accountId),
            lte(ledger.entryDate, input.to!),
            ...(input.from ? [gte(ledger.entryDate, input.from)] : []),
          )
        : periodScoped
          ? and(eq(ledger.accountId, input.accountId), gt(ledger.entryDate, lockDate!))
          : eq(ledger.accountId, input.accountId))
      .groupBy(ledger.direction),
    periodScoped || (closedView && input.from)
      ? q().select({
        direction: ledger.direction,
        total: sql<string>`coalesce(sum(${ledger.amountAccount}), 0)::text`,
      })
        .from(ledger)
        .where(closedView
          ? and(eq(ledger.accountId, input.accountId), lt(ledger.entryDate, input.from!))
          : and(eq(ledger.accountId, input.accountId), lte(ledger.entryDate, lockDate!)))
        .groupBy(ledger.direction)
      : Promise.resolve([] as Array<{ direction: 'in' | 'out'; total: string }>),
  ]);

  // رسیدهای همهٔ ردیف‌ها با **یک** کوئری خوانده می‌شوند، نه یکی به‌ازای هر
  // ردیف (R-PERF-01).
  const allReceiptIds = [...new Set(rows.flatMap((r) => r.receiptIds ?? []))];
  const summaries = await fileSummaries(allReceiptIds);
  const byId = new Map(summaries.map((f) => [f.id, f]));
  const { source: rates, baseCurrencyId: baseId } = await rateSource();

  const entries = rows.map(({ mirrorDirection, transferGroup, ...r }) => ({
    ...r,
    /** لِگِ انتقال — نشانِ «انتقال» در ستونِ تگ‌ها (پورتِ `is_transfer`). */
    isTransfer: transferGroup !== null,
    /** خانهٔ «معادل یورو» با قاعدهٔ `eur_cell()` — null یعنی «—». */
    eurDisplay: eurCell(rates, {
      amountSettled: r.amountSettled, settledCurrencyId: r.settledCurrencyId,
      amountAccount: r.amountAccount, accountCurrencyId: account.currencyId,
    }, baseId),
    // ⚠️ درایورِ postgres آرایهٔ bigint را رشته برمی‌گرداند؛ فرم عدد می‌خواهد.
    tagIds: (r.tagIds ?? []).map(Number),
    // `project_expense` = قابلِ صورتحساب؛ `project_cost` = جذب‌شده؛ بدونِ آینه = پیش‌فرضِ بله.
    billable: mirrorDirection !== 'project_cost',
    // مبلغِ حساب وقتی با مبلغِ اسمی فرق دارد، یا تبدیل است یا رقمِ دستی — هر دو باید بمانند.
    amountAccountOverride: r.amountAccount !== r.amount ? r.amountAccount : null,
    lastActor: lastActorOf(timelines.get(r.id)),
    timeline: timelines.get(r.id) ?? [],
    receipts: (r.receiptIds ?? [])
      .map((id) => byId.get(id))
      .filter((f): f is NonNullable<typeof f> => Boolean(f)),
  }));

  const totalIn = totals.find((t) => t.direction === 'in')?.total ?? '0';
  const totalOut = totals.find((t) => t.direction === 'out')?.total ?? '0';
  const carriedIn = carried.find((t) => t.direction === 'in')?.total ?? '0';
  const carriedOut = carried.find((t) => t.direction === 'out')?.total ?? '0';
  // ⚠️ با واحدهای صحیح، نه float — مانده‌های بزرگِ تومانی دقتِ اعشار را از دست می‌دادند.
  const opening = balanceOf(account.openingBalance, carriedIn, carriedOut);
  const balance = balanceOf(opening, totalIn, totalOut);

  /**
   * پروژه‌هایی که در **همین حساب** ردیف دارند — پورتِ `projects_in_account()`:
   * فیلترِ پروژه فقط این‌ها را پیشنهاد می‌کند، نه همهٔ پروژه‌های سامانه.
   */
  const accountProjectRows = await q().selectDistinct({ id: ledger.projectId }).from(ledger)
    .where(and(eq(ledger.accountId, input.accountId), sql`${ledger.projectId} is not null`));
  const accountProjectIds = accountProjectRows.map((r) => r.id).filter((id): id is number => id !== null);

  return {
    account,
    entries,
    accountProjectIds,
    /**
     * ⚠️ جمع‌ها **همیشه** کلِ حساب‌اند (یا کلِ دورهٔ باز)، نه صفحه یا فیلترِ
     * فعال: ماندهٔ حساب یک واقعیتِ حسابداری است و با فیلترِ نمایش عوض نمی‌شود.
     */
    totals: { in: totalIn, out: totalOut, balance, opening, carried: periodScoped || Boolean(closedView && input.from) },
    paging: { page, perPage, total, totalPages: Math.max(1, Math.ceil(total / perPage)) },
    lockDate,
    periodScoped,
    /** می‌تواند روی همین حساب بنویسد — مدیرِ مالی یا حسابدارِ تخصیص‌یافته. */
    canManage: await canBookOn(actor, input.accountId),
  };
}

export interface EntryInput {
  accountId: number;
  entryDate: string;
  direction: 'in' | 'out';
  amount: string;
  currencyId: number;
  /** مبلغِ واقعاً رسیده به حساب — بر تبدیلِ نرخ مقدم است (R-LEDGER-03). */
  amountAccountOverride?: string | null;
  description: string;
  projectId: number | null;
  /**
   * دسته‌های دفتر — چند‌به‌چند، از راهِ `tag_relations`.
   * ⚠️ پیش از این یک شناسه بود که هیچ‌جا نوشته نمی‌شد: فیلترِ تگ و گزارشِ
   * دسته‌بندیِ هزینه‌ها مرده بودند.
   */
  tagIds: number[];
  officeId: number | null;
  payerUserId: number | null;
  payerLabel: string;
  receiverUserId: number | null;
  receiverLabel: string;
  /**
   * فروشندهٔ ردیف — پورتِ `vendor_id`. معمولاً سرور خودش از گیرندهٔ آزادِ
   * برداشت می‌سازد (`Vendors::find_or_create`)؛ هزینهٔ دوره‌ای صریح می‌فرستد.
   */
  vendorId?: number | null;
  /**
   * رسیدهای تازه‌بارگذاری‌شده (شناسهٔ فایل) و آن‌هایی که تیکِ حذف خورده‌اند.
   * ⚠️ فهرستِ کامل فرستاده **نمی‌شود** — ادغام در سرور انجام می‌گیرد تا فرمِ
   * کهنه رسیدی را که همین حالا کسِ دیگری اضافه کرده نیندازد.
   */
  addedReceiptIds?: number[];
  removedReceiptIds?: number[];

  /**
   * هزینهٔ بیرونی به کارفرما صورتحساب می‌شود؟ پیش‌فرض **بله** (R-LEDGER-14).
   * فقط وقتی معنا دارد که ردیف، خروجیِ یک پروژه به غیرِعضو باشد.
   */
  billable?: boolean;
  /** مبلغِ واقعاً تسویه‌شده — بر مبلغِ اسمی مقدم است (R-TEAM-01). */
  amountSettled?: string | null;
  settledCurrencyId?: number | null;
  /** نرخِ دستیِ کاربر برای این تسویه؛ خالی یعنی از دو مبلغ مشتق شود. */
  fxRate?: string | null;
  /** هزینهٔ انتقالِ به عهدهٔ عضو، درصد (۲.۲۵.۰) — فقط نگه‌داری و نمایش. */
  transferFeePct?: string | null;
  /** آن هزینه به عهدهٔ کیست (۳.۳۴.۰)؛ خالی = عضو. */
  transferFeeBy?: FeeBearer | null;
  /** گروهِ «یک واریز برای چند پروژه» (۲.۲۷.۰) — فقط هنگامِ ساخت، از `createSplitEntries`. */
  splitGroup?: string | null;
  /**
   * پولِ «حسابِ اعضا» (۲.۴۹.۰) — قرض، هدیه یا بازپرداخت دستمزد نیست و نباید در
   * «پرداخت به عضو» آینه شود. فقط هنگامِ ساخت از `member-accounts`؛ در ویرایش
   * پیوندِ خودِ ردیف (`member_account_entries`) همین را می‌گوید.
   */
  skipMirror?: boolean;
}

/** ردیفی که پولِ نقدِ قرض/هدیه/بازپرداخت یا حقوقِ یک عضو است؟ — آینهٔ پرداخت نمی‌گیرد. */
async function isMemberAccountCash(ledgerId: number): Promise<boolean> {
  const rows = await q().select({ id: memberAccountEntries.id }).from(memberAccountEntries)
    .where(and(
      eq(memberAccountEntries.ledgerId, ledgerId),
      inArray(memberAccountEntries.kind, ['loan', 'gift', 'repayment']),
    )).limit(1);
  if (rows.length > 0) return true;
  // حقوقِ ماهانه (۲.۵۰.۰) هم دستمزدِ پروژه نیست.
  const salary = await q().select({ id: salaryPayments.id }).from(salaryPayments).where(eq(salaryPayments.ledgerId, ledgerId)).limit(1);
  return salary.length > 0;
}

/**
 * پس از ویرایشِ ردیفِ دفتر، ردیف‌های «حسابِ اعضا»ی وصل به آن هم‌گام می‌شوند:
 * مبلغ (× سهمِ عضو)، ارز، تاریخ و یورو. ⚠️ بی این، ویرایشِ مبلغِ قرض در دفترکل
 * بدهیِ قدیمی را نگه می‌داشت و دو دفتر از هم جدا می‌شدند.
 */
async function syncMemberAccount(ledgerId: number): Promise<void> {
  const [row] = await q().select({
    amount: ledger.amount, currencyId: ledger.currencyId, entryDate: ledger.entryDate, amountEur: ledger.amountEur,
    receiverUserId: ledger.receiverUserId, payerUserId: ledger.payerUserId,
  }).from(ledger).where(eq(ledger.id, ledgerId));
  if (!row) return;
  const linked = await q().select().from(memberAccountEntries).where(eq(memberAccountEntries.ledgerId, ledgerId));
  for (const e of linked) {
    const pct = Number(e.sharePct) / 100;
    // قرض/هدیه به گیرنده و بازپرداخت به پرداخت‌کننده منسوب است؛ هزینه به فروشنده رفته و عضوش ثابت است.
    const person = e.kind === 'repayment' ? row.payerUserId : e.kind === 'charge' ? null : row.receiverUserId;
    await q().update(memberAccountEntries).set({
      amount: (Number(row.amount) * pct).toFixed(4),
      currencyId: row.currencyId,
      amountEur: (Number(row.amountEur) * pct).toFixed(4),
      entryDate: row.entryDate,
      ...(person ? { userId: person } : {}),
      updatedAt: new Date(),
    }).where(eq(memberAccountEntries.id, e.id));
  }
}

/**
 * آینه‌کردنِ یک ردیفِ دفتر در «پرداخت‌های پروژه» (R-LEDGER-14).
 *
 * ⚠️ بدونِ این، ثبتِ ردیفِ مالی هیچ اثری روی مالیِ پروژه، فاکتورِ کارفرما،
 * تسویهٔ عضو و گزارش‌ها ندارد — همه از `project_payments` می‌خوانند.
 *
 * ⚠️ خودش تراکنش باز نمی‌کند؛ فراخوان تصمیم می‌گیرد. شکستش هم بلعیده
 * **نمی‌شود**: ردیفی که آینه نشود، بی‌صدا از همهٔ گزارش‌ها غیب می‌شود.
 */
async function mirrorPayment(
  ledgerId: number,
  input: EntryInput,
  amounts: { amountEur: string },
): Promise<void> {
  if (input.skipMirror || await isMemberAccountCash(ledgerId)) return;
  const receiverIsMember = Boolean(
    input.projectId && input.receiverUserId
    && (await q().select({ id: projectMembers.id }).from(projectMembers).where(and(
      eq(projectMembers.projectId, input.projectId),
      eq(projectMembers.userId, input.receiverUserId),
    )).limit(1)).length > 0,
  );

  const plan = planPaymentMirror({
    direction: input.direction,
    projectId: input.projectId,
    payerUserId: input.payerUserId,
    receiverUserId: input.receiverUserId,
    receiverIsMember,
    // ⚠️ نبودنِ فیلد یعنی «بله» — نه «خیر».
    billable: input.billable !== false,
  });
  if (!plan) return;

  const title = plan.projectId
    ? (await q().select({ title: projects.title }).from(projects)
        .where(eq(projects.id, plan.projectId)))[0]?.title ?? null
    : null;

  const settled = input.amountSettled?.trim() ? input.amountSettled.trim() : null;
  /**
   * پورتِ `maybe_link_payment`: ارزِ تسویه اگر نیامده باشد، ارزِ **تعهد** است
   * (قراردادِ عضو، وگرنه ارزِ پروژه). پیش از این با ارزِ خالی ذخیره می‌شد و هر
   * مصرف‌کننده‌ای `coalesce(amount_settled, amount)` را خام جمع می‌زد.
   */
  const settledCurrencyId = settled ? (input.settledCurrencyId ?? await obligationCurrency(plan)) : null;

  /**
   * ⚠️ رقمِ ارزِ پایه از **قصدِ دستیِ** کاربر پیروی می‌کند: اگر گفته این
   * پرداخت معادلِ ۸۰ یورو حساب شود، گزارش هم باید همان را ببیند، نه رقمِ
   * حاصل از نرخِ بازار.
   */
  const { source, baseCurrencyId } = await rateSource();
  const payEur = settled && settledCurrencyId
    ? convert(source, settled, settledCurrencyId, baseCurrencyId) ?? amounts.amountEur
    : amounts.amountEur;

  await q().insert(projectPayments).values({
    projectId: plan.projectId,
    userId: plan.userId,
    ledgerId,
    accountId: input.accountId,
    direction: plan.direction,
    type: 'payment',
    amount: input.amount,
    currencyId: input.currencyId,
    amountSettled: settled,
    settledCurrencyId,
    amountEur: payEur,
    // ⚠️ ستون تایم‌استمپ است؛ روزِ ردیف در نیمه‌شبِ UTC تثبیت می‌شود.
    paidAt: input.entryDate,
    note: paymentNote(input.description, title),
  });

  // نرخِ آموخته‌شده از این تسویه — تا نرخِ تنظیمات به‌روز بماند.
  const learned = learnedRate({
    amount: input.amount,
    amountSettled: settled,
    currencyId: input.currencyId,
    settledCurrencyId,
    typedRate: input.fxRate,
  });
  if (learned) {
    /**
     * ⚠️ upsert، نه insert: جفت+تاریخ یکتاست. دومین تسویهٔ هم‌روزِ همان جفت
     * پیش از این خطا می‌داد — بعد از آنکه ردیفِ دفتر و آینه نوشته شده بودند.
     */
    await q().insert(exchangeRates).values({
      fromCurrencyId: learned.from,
      toCurrencyId: learned.to,
      rate: learned.rate,
      effectiveDate: input.entryDate,
    }).onConflictDoUpdate({
      target: [exchangeRates.fromCurrencyId, exchangeRates.toCurrencyId, exchangeRates.effectiveDate],
      set: { rate: learned.rate },
    });
  }
}

/**
 * ارزِ تعهدی که یک آینهٔ پرداخت به آن سنجیده می‌شود: قراردادِ عضو روی همان
 * پروژه، وگرنه ارزِ پروژه.
 */
async function obligationCurrency(plan: { direction: string; projectId: number | null; userId: number | null }): Promise<number | null> {
  if (!plan.projectId) return null;
  if (plan.direction === 'member_payout' && plan.userId) {
    const rows = await q().select({ currencyId: projectMembers.currencyId }).from(projectMembers)
      .where(and(eq(projectMembers.projectId, plan.projectId), eq(projectMembers.userId, plan.userId)));
    const own = rows.find((r) => r.currencyId !== null)?.currencyId;
    if (own) return own;
  }
  return (await q().select({ currencyId: projects.currencyId }).from(projects)
    .where(eq(projects.id, plan.projectId)))[0]?.currencyId ?? null;
}

/** ارزِ پیش‌فرضِ دفترِ حساب — برای `amount_office` (پورتِ `Offices::currency`). */
async function officeCurrencyFor(officeId: number | null, fallback: number): Promise<number> {
  if (!officeId) return fallback;
  const row = (await q().select({ currencyId: offices.defaultCurrencyId }).from(offices)
    .where(eq(offices.id, officeId)))[0];
  return row?.currencyId ?? fallback;
}

/** پورتِ `Vendors::find_or_create` — نام، بدونِ حساسیت به بزرگی حروف. */
export async function findOrCreateVendor(name: string): Promise<number | null> {
  const clean = name.trim();
  if (clean === '') return null;
  const found = await q().select({ id: vendors.id }).from(vendors)
    .where(sql`lower(${vendors.name}) = lower(${clean})`).limit(1);
  if (found[0]) return found[0].id;
  const rows = await q().insert(vendors).values({ name: clean }).returning({ id: vendors.id });
  return rows[0]!.id;
}

/**
 * پورتِ گاردهای `handle()` ِ صفحهٔ حسابداری، این بار در **سرور**:
 * - طرفِ حساب از جهت پیروی می‌کند — واریز فقط پرداخت‌کننده، برداشت فقط گیرنده؛
 *   اگر خانهٔ هدف خالی باشد طرفِ موجود به آن منتقل می‌شود و خانهٔ دیگر پاک.
 *   پیش از این فرمِ کهنه/دست‌کاری‌شده می‌توانست پرداخت‌کننده روی برداشت ذخیره کند.
 * - گیرندهٔ آزادِ برداشت (بی‌شناسهٔ کاربر) فروشنده است و `vendor_id` می‌گیرد.
 */
async function normalizeParty(input: EntryInput): Promise<EntryInput> {
  const party = relocateParty(
    {
      payer: { userId: input.payerUserId, label: input.payerLabel },
      receiver: { userId: input.receiverUserId, label: input.receiverLabel },
    },
    input.direction,
  );
  const receiverLabel = party.receiver.label.trim();
  const vendorId = input.direction === 'out' && !party.receiver.userId && receiverLabel !== ''
    ? await findOrCreateVendor(receiverLabel)
    : (input.vendorId ?? null);
  return {
    ...input,
    payerUserId: party.payer.userId,
    payerLabel: party.payer.label.trim(),
    receiverUserId: party.receiver.userId,
    receiverLabel,
    vendorId,
  };
}

/**
 * شرحِ ردیفِ دفتر با برچسبِ «بابت پروژه: …» — پورتِ `Ledger::with_project_tag`
 * که هم `add()` و هم `update()` به شرح می‌زدند. ⚠️ پیش از این فقط یادداشتِ
 * پرداختِ آینه برچسب داشت و شرحِ خودِ ردیف نه: در دفترِ کل معلوم نبود ردیف بابتِ
 * کدام پروژه است، مگر ستونِ پیوند — که با حذف یا جداسازیِ پروژه خالی می‌شود.
 */
async function ledgerDescription(description: string, projectId: number | null): Promise<string> {
  if (!projectId) return description.trim();
  const [row] = await q().select({ title: projects.title }).from(projects).where(eq(projects.id, projectId));
  return paymentNote(description, row?.title ?? null);
}

/**
 * اعتبارِ فیلدهای مبلغِ اختیاری — همان قالبِ مبلغ و بزرگ‌تر از صفر. ⚠️ پیش از
 * این فقط مبلغِ اصلی سنجیده می‌شد و «abc» در «مبلغِ واقعی» تا دیتابیس می‌رفت.
 */
function assertOptionalAmounts(input: EntryInput): void {
  if (optionalPositiveAmount(input.amountSettled) === false) throw new EntryGuardError('settled_invalid');
  if (optionalPositiveAmount(input.amountAccountOverride) === false) throw new EntryGuardError('override_invalid');
}

/**
 * ثبتِ ردیفِ دفتر.
 * ⚠️ همهٔ نوشتن‌ها (ردیف، تگ، آینهٔ پرداخت، نرخِ آموخته، رویداد) در یک تراکنش‌اند؛
 * پیش از این شکستِ آینه ردیفِ دفترِ بی‌آینه به‌جا می‌گذاشت. اگر فراخوان خودش
 * تراکنش باز کرده باشد (پرداختِ درخواست/کارکرد/حقوق)، به همان می‌پیوندد.
 */
export async function createEntry(actor: Actor, rawInput: EntryInput): Promise<number> {
  return inTx(() => createEntryTx(actor, rawInput));
}

async function createEntryTx(actor: Actor, rawInput: EntryInput): Promise<number> {
  await assertCanBook(actor);
  assertOptionalAmounts(rawInput);
  const input = await normalizeParty(rawInput);

  // گاردِ ۲ — قفلِ دوره، پیش از هر چیزِ دیگر.
  assertWritable(await currentLockDate(), input.entryDate);
  // گاردِ ۳ — اعتبارسنجیِ ردیف.
  validateEntry({
    amount: input.amount,
    accountId: input.accountId,
    projectId: input.projectId,
    description: input.description,
  });

  const account = await loadAccount(actor, input.accountId);
  const { source, baseCurrencyId } = await rateSource();
  // پورتِ `add()`/`compute_amounts`: دفترِ ردیف از حساب می‌آید و `amount_office`
  // در ارزِ **دفتر** حساب می‌شود، نه ارزِ حساب (وگرنه گزارشِ منطقه‌ای بی‌معنا بود).
  const officeId = account.officeId ?? input.officeId;
  const officeCurrencyId = await officeCurrencyFor(officeId, baseCurrencyId);

  // یوروی ردیف = عددِ «از طلبِ … کم شود» وقتی نوشته شده (۲.۲۵.۰).
  const amounts = withSettledEur(computeAmounts(source, {
    amount: input.amount,
    currencyId: input.currencyId,
    accountCurrencyId: account.currencyId,
    officeCurrencyId,
    baseCurrencyId,
    amountAccountOverride: input.amountAccountOverride ?? null,
  }), source, { amount: input.amountSettled, currencyId: input.settledCurrencyId }, { baseCurrencyId, officeCurrencyId });
  assertRatesKnown(amounts, input, { officeCurrencyId, baseCurrencyId });

  const rows = await q().insert(ledger).values({
    accountId: input.accountId,
    officeId,
    entryDate: input.entryDate,
    direction: input.direction,
    description: await ledgerDescription(input.description, input.projectId),
    amount: input.amount,
    currencyId: input.currencyId,
    amountAccount: amounts.amountAccount,
    amountOffice: amounts.amountOffice,
    amountEur: amounts.amountEur,
    exchangeRate: amounts.exchangeRate,
    transferFeePct: input.transferFeePct ?? null,
    transferFeeBy: feeByOf(input),
    payerUserId: input.payerUserId,
    payerLabel: input.payerLabel,
    receiverUserId: input.receiverUserId,
    receiverLabel: input.receiverLabel,
    projectId: input.projectId,
    vendorId: input.vendorId ?? null,
    receiptIds: input.addedReceiptIds?.length ? input.addedReceiptIds : null,
    splitGroup: input.splitGroup ?? null,
    createdBy: actor.id,
  }).returning({ id: ledger.id });

  const id = rows[0]!.id;
  await writeLedgerTags(id, input.tagIds);
  await mirrorPayment(id, input, amounts);
  await audit(actor, 'ledger.create', id, null, { ...input, computed: amounts });
  return id;
}

/** فقط «به عهدهٔ شرکت» و فقط کنارِ یک درصد نوشته می‌شود؛ خالی = عضو. */
function feeByOf(input: Pick<EntryInput, 'transferFeePct' | 'transferFeeBy'>): FeeBearer | null {
  return Number(input.transferFeePct ?? 0) > 0 && input.transferFeeBy === 'company' ? 'company' : null;
}

export class SplitError extends Error {
  constructor(readonly code: 'too_few' | 'sum_mismatch' | 'part_invalid') {
    super(`split refused: ${code}`);
    this.name = 'SplitError';
  }
}

/** یک سهم از «یک واریز برای چند پروژه». */
export interface SplitPart {
  projectId: number;
  /** سهمِ این پروژه از مبلغِ کل، در ارزِ ردیف. */
  amount: string;
  amountSettled?: string | null;
  settledCurrencyId?: number | null;
  fxRate?: string | null;
  /** هزینهٔ انتقالِ همین پروژه (۲.۲۸.۰) — هر سهم درصدِ خودش را دارد. */
  transferFeePct?: string | null;
  transferFeeBy?: FeeBearer | null;
}

/**
 * یک واریز برای چند پروژه (۲.۲۷.۰) — هر پروژه یک ردیفِ دفترِ جدا با سهمِ خودش،
 * همه با یک `split_group`، یک تاریخ و همان رسیدها.
 *
 * ⚠️ جمعِ سهم‌ها باید دقیقاً مبلغِ کل باشد (رواداریِ ۰٫۰۱) — وگرنه ماندهٔ حساب با
 * واریزِ واقعی نمی‌خواند. «مبلغِ واقعیِ حساب» (با کارمزد) به نسبتِ سهم‌ها پخش
 * می‌شود و آخرین سهم باقی‌مانده را می‌گیرد تا جمع دقیقاً همان بماند.
 * ⚠️ همه در یک تراکنش ثبت می‌شوند؛ اگر یکی شکست بخورد هیچ‌کدام نمی‌ماند.
 */
export async function createSplitEntries(actor: Actor, base: EntryInput, parts: SplitPart[]): Promise<number[]> {
  if (parts.length < 2) throw new SplitError('too_few');
  const total = Number(base.amount);
  if (parts.some((p) => !(Number(p.amount) > 0) || !Number.isInteger(p.projectId) || p.projectId <= 0)) {
    throw new SplitError('part_invalid');
  }
  // ⚠️ مقایسه با واحدهای صحیح، نه float (ممیزیِ ۲۰۲۶-۱۲).
  if (!splitSumMatches(parts.map((p) => p.amount), base.amount)) throw new SplitError('sum_mismatch');

  const group = `sp-${Date.now()}-${actor.id}`;
  const override = base.amountAccountOverride?.trim() ? Number(base.amountAccountOverride) : null;
  let overrideLeft = override ?? 0;
  const ids: number[] = [];
  // ⚠️ همهٔ سهم‌ها در یک تراکنش: شکستِ یکی همه را برمی‌گرداند، نیمه‌ثبت نمی‌ماند.
  await inTx(async () => {
    for (const [i, p] of parts.entries()) {
      const last = i === parts.length - 1;
      let partOverride: string | null = null;
      if (override !== null) {
        const share = last ? overrideLeft : Math.round((override * Number(p.amount) / total) * 10_000) / 10_000;
        overrideLeft -= share;
        partOverride = share.toFixed(4);
      }
      ids.push(await createEntry(actor, {
        ...base,
        projectId: p.projectId,
        amount: p.amount,
        amountAccountOverride: partOverride,
        amountSettled: p.amountSettled ?? null,
        settledCurrencyId: p.settledCurrencyId ?? null,
        fxRate: p.fxRate ?? null,
        transferFeePct: p.transferFeePct ?? base.transferFeePct ?? null,
        transferFeeBy: p.transferFeeBy ?? base.transferFeeBy ?? null,
        splitGroup: group,
      }));
    }
  });
  return ids;
}

/**
 * نرخِ غایب → خطا، مگر کاربر مبلغِ واقعیِ رسیده به حساب را نوشته باشد
 * (R-LEDGER-03: مبلغِ واقعی بر تبدیل مقدم است و نرخ لازم ندارد).
 */
function assertRatesKnown(
  amounts: { missingRates: number[] },
  input: EntryInput,
  scope: { officeCurrencyId: number; baseCurrencyId: number },
): void {
  // ارزِ دفتر فقط گزارشِ منطقه‌ای را می‌سازد؛ نبودِ نرخش ثبت را نمی‌ایستاند
  // (پورتِ افزونه که آنجا هم بی‌صدا بود) — مگر همان ارزِ پایه باشد.
  const critical = amounts.missingRates.filter(
    (id) => id !== scope.officeCurrencyId || id === scope.baseCurrencyId,
  );
  if (critical.length === 0) return;
  if (input.amountAccountOverride && input.amountAccountOverride.trim() !== '') return;
  throw new MissingRateError(critical);
}

/** دسته‌های ردیف — جایگزینیِ کامل، مثلِ تگ‌های افراد. */
async function writeLedgerTags(entryId: number, tagIds: number[]): Promise<void> {
  await q().delete(tagRelations).where(and(
    eq(tagRelations.objectType, 'ledger'),
    eq(tagRelations.objectId, entryId),
  ));
  const ids = [...new Set(tagIds)].filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return;
  await q().insert(tagRelations).values(
    ids.map((tagId) => ({ tagId, objectId: entryId, objectType: 'ledger' as const })),
  );
}

/**
 * ویرایشِ ردیف — با همان سه گارد، و **تاریخِ قدیم هم** باید نوشتنی باشد.
 * ⚠️ در یک تراکنش؛ فایل‌های رسیدِ برداشته‌شده فقط **پس از** ثبتِ موفق پاک می‌شوند.
 */
export async function updateEntry(actor: Actor, entryId: number, rawInput: EntryInput): Promise<void> {
  const orphaned = await inTx(() => updateEntryTx(actor, entryId, rawInput));
  // ⚠️ فایلِ رسیدی که از ردیف برداشته شد نباید در باکت بماند (R-FILE-10) —
  // مگر لِگِ دیگرِ انتقال هنوز به آن اشاره کند.
  await removeFiles(await unreferencedReceipts([entryId], orphaned));
}

async function updateEntryTx(actor: Actor, entryId: number, rawInput: EntryInput): Promise<number[]> {
  await assertCanBook(actor);
  assertOptionalAmounts(rawInput);
  const input = await normalizeParty(rawInput);

  // ردیف تا پایانِ تراکنش قفل می‌شود تا دو ویرایشِ هم‌زمان روی هم ننویسند.
  await q().select({ id: ledger.id }).from(ledger).where(eq(ledger.id, entryId)).for('update');
  const before = await loadEntry(actor, entryId);

  /**
   * ⚠️ لِگِ انتقال به‌تنهایی: مبلغ/تاریخ/ارز/جهت قفل است — لِگِ دیگر هم‌گام
   * نمی‌شد و دو حساب از هم جدا می‌شدند (ممیزیِ ۲۰۲۶-۱۲). شرح و دسته آزاد است.
   */
  if (before.transferGroup && transferLegEditBlocked(
    { amount: before.amount, entryDate: before.entryDate, currencyId: before.currencyId, direction: before.direction },
    { amount: input.amount, entryDate: input.entryDate, currencyId: input.currencyId, direction: input.direction },
  )) throw new EntryGuardError('transfer_leg_locked');
  const lockDate = await currentLockDate();

  // ⚠️ هم تاریخِ فعلیِ ردیف و هم تاریخِ جدید باید بیرونِ دورهٔ قفل باشند —
  // وگرنه می‌شد ردیفی را از دورهٔ بسته «بیرون کشید».
  assertWritable(lockDate, before.entryDate);
  assertWritable(lockDate, input.entryDate);

  validateEntry({
    amount: input.amount,
    accountId: input.accountId,
    projectId: input.projectId,
    description: input.description,
  });

  // ⚠️ حساب پس از ساخت ثابت است (پورتِ `update()`: «existing wins») — یک
  // پستِ دست‌کاری‌شده نمی‌تواند ردیف را به حسابِ دیگری منتقل کند.
  if (input.accountId !== before.accountId) throw new ForbiddenError('ledger.account_fixed');
  const account = await loadAccount(actor, input.accountId);
  const { source, baseCurrencyId } = await rateSource();
  // پورتِ `add()`/`compute_amounts`: دفترِ ردیف از حساب می‌آید و `amount_office`
  // در ارزِ **دفتر** حساب می‌شود، نه ارزِ حساب (وگرنه گزارشِ منطقه‌ای بی‌معنا بود).
  const officeId = account.officeId ?? input.officeId;
  const officeCurrencyId = await officeCurrencyFor(officeId, baseCurrencyId);
  const amounts = withSettledEur(computeAmounts(source, {
    amount: input.amount,
    currencyId: input.currencyId,
    accountCurrencyId: account.currencyId,
    officeCurrencyId,
    baseCurrencyId,
    amountAccountOverride: input.amountAccountOverride ?? null,
  }), source, { amount: input.amountSettled, currencyId: input.settledCurrencyId }, { baseCurrencyId, officeCurrencyId });
  assertRatesKnown(amounts, input, { officeCurrencyId, baseCurrencyId });

  // «موجودها منهای حذف‌شده‌ها، به‌علاوهٔ تازه‌ها» — نه جایگزینیِ کامل.
  const receipts = planReceipts({
    existing: before.receiptIds ?? [],
    removeIds: input.removedReceiptIds ?? [],
    addedIds: input.addedReceiptIds ?? [],
  });

  await q().update(ledger).set({
    accountId: input.accountId,
    officeId,
    entryDate: input.entryDate,
    direction: input.direction,
    description: await ledgerDescription(input.description, input.projectId),
    amount: input.amount,
    currencyId: input.currencyId,
    amountAccount: amounts.amountAccount,
    amountOffice: amounts.amountOffice,
    amountEur: amounts.amountEur,
    exchangeRate: amounts.exchangeRate,
    // ⚠️ فرمِ ویرایش هزینهٔ انتقالِ بینِ حساب‌ها را نمی‌فرستد؛ ویرایشِ شرح نباید پاکش کند.
    transferFeePct: before.transferGroup ? before.transferFeePct : input.transferFeePct ?? null,
    transferFeeBy: before.transferGroup ? before.transferFeeBy : feeByOf(input),
    payerUserId: input.payerUserId,
    payerLabel: input.payerLabel,
    receiverUserId: input.receiverUserId,
    receiverLabel: input.receiverLabel,
    projectId: input.projectId,
    vendorId: input.vendorId ?? null,
    receiptIds: receipts.keep.length > 0 ? receipts.keep : null,
    updatedAt: new Date(),
  }).where(eq(ledger.id, entryId));

  /**
   * آینه از نو ساخته می‌شود، نه وصله‌کاری.
   * ⚠️ ویرایش می‌تواند **جهت** را هم عوض کند (پروژه برداشته شود، گیرنده از
   * عضو به فروشنده تغییر کند). به‌روزرسانیِ جزئی ردیفی با جهتِ کهنه به‌جا
   * می‌گذاشت که در گزارشِ اشتباه می‌نشست.
   */
  await q().delete(projectPayments).where(eq(projectPayments.ledgerId, entryId));
  await mirrorPayment(entryId, input, amounts);
  await writeLedgerTags(entryId, input.tagIds);
  await syncMemberAccount(entryId);
  // import ِ پویا: salaries خودش این ماژول را وارد می‌کند.
  await (await import('./salaries')).syncSalaryPayment(entryId, { amount: input.amount, entryDate: input.entryDate });
  await syncUnitInstallments(entryId, input);

  await audit(actor, 'ledger.update', entryId, before, input);
  return receipts.orphaned;
}

/**
 * قسطِ کارکردی که با این ردیف پرداخت شده بود، پس از ویرایشِ ردیف هم‌گام می‌شود:
 * مبلغِ قسط (اگر به ارزِ کارکرد معلوم است)، تاریخ، و سپس `paid_amount`/وضعیت
 * با `syncUnit` — مثلِ مسیرِ حذف. ⚠️ پیش از این ویرایشِ مبلغ در دفتر، طلبِ
 * کارکرد را دست‌نخورده می‌گذاشت.
 */
async function syncUnitInstallments(entryId: number, input: EntryInput): Promise<void> {
  const linked = await q().select({
    id: unitPayments.id, unitEntryId: unitPayments.unitEntryId, amount: unitPayments.amount,
    unitAmount: unitEntries.amount, unitPaid: unitEntries.paidAmount, unitCurrencyId: unitEntries.currencyId,
  }).from(unitPayments)
    .innerJoin(unitEntries, eq(unitEntries.id, unitPayments.unitEntryId))
    .where(eq(unitPayments.ledgerId, entryId));
  if (linked.length === 0) return;
  const { syncUnit } = await import('./payouts');
  for (const row of linked) {
    const next = installmentFromEntry({
      amount: input.amount, currencyId: input.currencyId,
      amountSettled: input.amountSettled?.trim() || null, settledCurrencyId: input.settledCurrencyId ?? null,
    }, row.unitCurrencyId);
    // سقف = مبلغِ کارکرد منهای قسط‌های **دیگر**؛ بیشتر از آن خطای روشن می‌دهد.
    const amount = next === null ? null
      : installmentPart(next, row.unitAmount, (Number(row.unitPaid) - Number(row.amount)).toFixed(4));
    await q().update(unitPayments).set({
      ...(amount !== null ? { amount } : {}),
      paidAt: input.entryDate,
    }).where(eq(unitPayments.id, row.id));
    await syncUnit(row.unitEntryId);
  }
}

/**
 * حذفِ ردیف — قفلِ دوره اینجا هم اعمال می‌شود.
 * ⚠️ در یک تراکنش؛ فایل‌های رسید فقط پس از حذفِ موفق از باکت می‌روند.
 */
export async function deleteEntry(
  actor: Actor,
  entryId: number,
  /** «یک واریز برای چند پروژه» (۲.۲۷.۰): کلِ گروه یا فقط همین ردیف. */
  options: { wholeSplit?: boolean } = {},
): Promise<void> {
  const { ids, receiptIds } = await inTx(() => deleteEntryTx(actor, entryId, options));
  // ⚠️ رسیدهای ردیفِ حذف‌شده دیگر صاحبی ندارند؛ در باکت هم نمی‌مانند.
  await removeFiles(await unreferencedReceipts(ids, receiptIds));
}

async function deleteEntryTx(
  actor: Actor,
  entryId: number,
  options: { wholeSplit?: boolean },
): Promise<{ ids: number[]; receiptIds: number[] }> {
  await assertCanBook(actor);
  const before = await loadEntry(actor, entryId);
  const lockDate = await currentLockDate();
  assertDeletable(lockDate, before.entryDate);

  /**
   * ⚠️ پورتِ `Ledger::delete()`: حذفِ **یک** لِگِ انتقال کلِ انتقال را می‌برد،
   * وگرنه یک حساب لِگش را از دست می‌داد و دیگری نگهش می‌داشت — نیمه‌مطابقت.
   * هر لِگ باید بیرونِ دورهٔ قفل باشد و در دامنهٔ کاربر.
   * گروهِ چندپروژه‌ای برخلافِ انتقال اختیاری است: هر ردیف به‌تنهایی هم معتبر است.
   */
  const rows = before.transferGroup
    ? await q().select().from(ledger).where(eq(ledger.transferGroup, before.transferGroup))
    : options.wholeSplit && before.splitGroup
      ? await q().select().from(ledger).where(eq(ledger.splitGroup, before.splitGroup))
      : [before];
  for (const row of rows) {
    assertDeletable(lockDate, row.entryDate);
    if (row.id !== entryId) await loadAccount(actor, row.accountId);
  }

  const ids = rows.map((r) => r.id);
  /**
   * ⚠️ ردیفی که پرداختِ یک درخواستِ «پرداخت‌شده» است حذف نمی‌شود — کلیدِ خارجیِ
   * درخواست جلویش را می‌گرفت، ولی **بعد از** پاک‌شدنِ تگ‌ها و با خطای خامِ
   * دیتابیس. حالا پیش از هر نوشتن و با پیامِ روشن.
   */
  const paidRequest = await q().select({ id: paymentRequests.id }).from(paymentRequests)
    .where(inArray(paymentRequests.ledgerId, ids)).limit(1);
  if (paidRequest.length > 0) throw new EntryGuardError('paid_request_linked');
  /**
   * ⚠️ ردیفِ نقدیِ قرض/هدیه/بازپرداخت از دفترکل: همان گاردِ «بیش از مانده»ٔ
   * صفحهٔ حسابِ عضو (`deleteMemberEntry`) — وگرنه حذفِ مستقیم آن را دور می‌زد.
   */
  await (await import('./member-accounts')).assertLedgerDeletable(ids);
  // ⚠️ قسطِ کارکردی که با این ردیف پرداخت شده بود (۲.۲۵.۰) با حذفِ ردیف می‌رود
  // (cascade)؛ پرداخت‌شده و وضعیتِ همان کارکرد باید از نو حساب شود.
  // import ِ پویا: payouts خودش این ماژول را وارد می‌کند.
  const { syncUnit, unitsPaidBy } = await import('./payouts');
  const touchedUnits = await unitsPaidBy(ids);
  await q().delete(tagRelations).where(and(
    eq(tagRelations.objectType, 'ledger'),
    inArray(tagRelations.objectId, ids),
  ));
  await q().delete(ledger).where(inArray(ledger.id, ids));
  for (const unitId of touchedUnits) await syncUnit(unitId);
  await audit(actor, 'ledger.delete', entryId, before, rows.length > 1 ? { transferGroup: before.transferGroup, ids } : null);
  return { ids, receiptIds: [...new Set(rows.flatMap((r) => r.receiptIds ?? []))] };
}

/**
 * انتقالِ داخلی — دو ردیفِ جفت با یک شناسهٔ گروه.
 * قواعدش (ممنوعیتِ انتقال به خودِ حساب و …) در `buildTransferLegs` است.
 */
export async function transfer(actor: Actor, input: TransferInput): Promise<[number, number]> {
  await assertCanBook(actor);
  assertWritable(await currentLockDate(), input.entryDate);

  const [fromAccount, toAccount] = await Promise.all([
    loadAccount(actor, input.fromAccountId),
    loadAccount(actor, input.toAccountId),
  ]);

  const group = `tr-${Date.now()}-${actor.id}`;
  const legs = buildTransferLegs(input, group);
  const currencyOf = new Map([
    [fromAccount.id, fromAccount.currencyId],
    [toAccount.id, toAccount.currencyId],
  ]);
  const nameOf = new Map(
    (await q().select({ id: accounts.id, name: accounts.name })
      .from(accounts).where(inArray(accounts.id, [fromAccount.id, toAccount.id])))
      .map((a) => [a.id, a.name]),
  );
  const { source, baseCurrencyId } = await rateSource();
  const description = (input.description ?? '').trim() || 'انتقالِ داخلی';

  const ids = await inTx(async () => { const tx = q();
    const created: number[] = [];
    for (const leg of legs) {
      // ⚠️ هر لِگ در ارزِ **حسابِ خودش** ثبت می‌شود؛ `amount` و `amountAccount`
      // یکی‌اند چون مبلغِ واقعیِ همان حساب است (R-LEDGER-04).
      const currencyId = currencyOf.get(leg.accountId)!;
      // معادلِ پایه/نرخ مثلِ هر ردیفِ دیگر (پورتِ `add()` روی لِگ‌ها) — وگرنه
      // بستنِ دوره و نمای یورو لِگ‌های انتقال را نمی‌دیدند. نرخِ غایب صفر می‌ماند.
      const amounts = computeAmounts(source, {
        amount: leg.amount, currencyId, accountCurrencyId: currencyId,
        officeCurrencyId: currencyId, baseCurrencyId, amountAccountOverride: null,
      });
      const counterpart = nameOf.get(leg.counterpartAccountId) ?? '';
      const rows = await tx.insert(ledger).values({
        accountId: leg.accountId,
        entryDate: input.entryDate,
        direction: leg.direction,
        description,
        amount: leg.amount,
        currencyId,
        amountAccount: leg.amount,
        amountOffice: amounts.amountOffice,
        amountEur: amounts.missingRates.length === 0 ? amounts.amountEur : '0',
        exchangeRate: amounts.missingRates.length === 0 ? amounts.exchangeRate : '1',
        // لِگ‌ها همدیگر را نام می‌برند تا در جدول و جستجوی طرف‌حساب دیده شوند.
        receiverLabel: leg.direction === 'out' ? counterpart : '',
        payerLabel: leg.direction === 'in' ? counterpart : '',
        transferGroup: leg.transferGroup,
        transferFeePct: leg.feePct,
        // رسیدِ انتقال روی هر دو لِگ می‌نشیند (پورتِ `receipt_attachment_id`).
        receiptIds: input.receiptIds && input.receiptIds.length > 0 ? input.receiptIds : null,
        createdBy: actor.id,
      }).returning({ id: ledger.id });
      created.push(rows[0]!.id);
    }
    return created as [number, number];
  });

  // هر دو لِگ رویداد می‌گیرند تا «توسط» و تاریخچه روی حسابِ مقصد هم پر باشد.
  await audit(actor, 'ledger.transfer', ids[0], null, { ...input, group });
  await audit(actor, 'ledger.transfer', ids[1], null, { ...input, group });
  return ids;
}

/**
 * رسیدهایی که هیچ ردیفِ دیگری (جز ردیف‌های داده‌شده) به آن‌ها اشاره نمی‌کند.
 * ⚠️ رسیدِ انتقال بینِ دو لِگ مشترک است؛ حذفِ رسید از یک لِگ نباید فایلِ
 * لِگِ دیگر را از باکت ببرد.
 */
async function unreferencedReceipts(exceptIds: readonly number[], fileIds: readonly number[]): Promise<number[]> {
  if (fileIds.length === 0 || exceptIds.length === 0) return [...fileIds];
  const rows = await q().execute(sql`
    select distinct unnest(receipt_ids) as id from ledger
    where id not in ${sql.raw(`(${exceptIds.join(',')})`)}
      and receipt_ids && ${sql.raw(`array[${fileIds.join(',')}]::bigint[]`)}
  `) as unknown as Array<{ id: number | string }>;
  const used = new Set(rows.map((r) => Number(r.id)));
  return fileIds.filter((id) => !used.has(id));
}

/** گزینه‌های فرم — حساب، ارز، دستهٔ دفتر، پروژه، طرف‌حساب. */
export async function getEntryFormOptions(actor: Actor) {
  await assertCanBook(actor);

  const [
    accountRows, currencyRows, categoryRows, projectRows, vendorRows, peopleRows, membershipRows, unitRows,
    clientRows, rateRows,
  ] = await Promise.all([
      listAccounts(actor),
      q().select({ id: currencies.id, code: currencies.code, isDefault: currencies.isDefault })
        .from(currencies).where(eq(currencies.isActive, true)).orderBy(currencies.id),
      // ⚠️ جهتِ تگ روی `status_group` می‌نشیند (همان جای نسخهٔ قبلی)؛ مقدارِ
      // نامعتبر یا خالی یعنی «هردو»، تا تگی بی‌صدا ناپدید نشود.
      q().select({ id: tags.id, name: tagName(await currentLocale()), dir: tags.statusGroup, billable: tags.billableDefault })
        .from(tags).where(eq(tags.type, 'ledger_category')).orderBy(tags.sortOrder, tags.id),
      q().select({ id: projects.id, title: projects.title, currencyId: projects.currencyId })
        .from(projects)
        .where(and(isNull(projects.deletedAt), inArray(projects.scope, visibleScopes(actor))))
        .orderBy(projects.title),
      // `isActive` — انتخابگرهای تازه فقط فعال‌ها را پیشنهاد می‌کنند (فیلترِ فهرست همه را دارد).
      q().select({ id: vendors.id, name: vendors.name, isActive: vendors.isActive })
        .from(vendors).orderBy(vendors.name),
      q().select({ id: users.id, name: users.name, email: users.email })
        .from(users).where(isNull(users.deletedAt)).orderBy(users.name),

      /**
       * عضویت‌های پروژه — برای دو قاعدهٔ فرم:
       * · چک‌باکسِ بازپرداخت وقتی دریافت‌کننده عضوِ پروژه است پنهان می‌شود
       * · ارزِ بلوکِ «معادل» از قراردادِ همان عضو می‌آید
       * ⚠️ یک کوئریِ ثابت، نه یکی به‌ازای هر پروژه (R-PERF-01).
       */
      q().select({
        projectId: projectMembers.projectId,
        userId: projectMembers.userId,
        currencyId: projectMembers.currencyId,
      }).from(projectMembers),

      /**
       * کارکردهای پرداخت‌نشده به تفکیکِ «پروژه:عضو» — برای انتخابگرِ داخلِ فرم
       * (پورتِ `unitUnpaid` ِ `js_data`): برداشت به عضوِ پروژهٔ تعدادی، انتخاب
       * معادل/ارز را پر می‌کند و پس از ذخیره همان کارکرد «پرداخت‌شده» می‌شود.
       * ردیفِ «درخواست‌شده» نمی‌آید — مسیرش درخواستِ پرداخت است.
       */
      q().select({
        id: unitEntries.id, projectId: unitEntries.projectId, userId: unitEntries.userId,
        entryDate: unitEntries.entryDate, quantity: unitEntries.quantity, amount: unitEntries.amount,
        paidAmount: unitEntries.paidAmount,
        currencyId: unitEntries.currencyId, code: currencies.code, symbol: currencies.symbol,
        decimals: currencies.decimals,
      }).from(unitEntries)
        .leftJoin(currencies, eq(currencies.id, unitEntries.currencyId))
        .where(eq(unitEntries.status, 'unpaid'))
        .orderBy(unitEntries.entryDate, unitEntries.id),

      // کارفرمایانِ پروژه — برای باریک‌سازیِ پروژه به طرفِ حساب (پورتِ `projectUsers`).
      q().select({ projectId: projectClients.projectId, userId: projectClients.userId }).from(projectClients),

      /**
       * تاریخچهٔ نرخ‌ها (۲.۲۵.۰) — فرم نرخِ **روزِ پرداخت** را پیشنهاد می‌دهد، نه
       * آخرین نرخ: پرداختی که سه روز بعد ثبت شود، با نرخِ همان روزِ واریز حساب می‌شود.
       */
      q().select({
        from: exchangeRates.fromCurrencyId, to: exchangeRates.toCurrencyId,
        rate: exchangeRates.rate, date: exchangeRates.effectiveDate,
      }).from(exchangeRates).orderBy(desc(exchangeRates.effectiveDate), desc(exchangeRates.id)),
    ]);

  const memberships = membershipRows;

  return {
    accounts: accountRows,
    currencies: currencyRows,
    categories: categoryRows,
    projects: projectRows,
    vendors: vendorRows,
    people: peopleRows,
    // نگاشت‌ها برای قواعدِ وابستگیِ فیلدها (docs/rules/LEDGER-FORM.md).
    projectMemberIds: memberships.reduce<Record<number, number[]>>((acc, m) => {
      (acc[m.projectId] ??= []).push(m.userId);
      return acc;
    }, {}),
    memberCurrency: memberships.reduce<Record<string, number>>((acc, m) => {
      if (m.currencyId) acc[`${m.projectId}:${m.userId}`] = m.currencyId;
      return acc;
    }, {}),
    projectClientIds: clientRows.reduce<Record<number, number[]>>((acc, c) => {
      (acc[c.projectId] ??= []).push(c.userId);
      return acc;
    }, {}),
    unitUnpaid: unitRows.reduce<Record<string, Array<{ id: number; amount: string; currencyId: number | null; text: string }>>>((acc, u) => {
      const cur = u.currencyId !== null && u.code !== null
        ? { id: u.currencyId, code: u.code, symbol: u.symbol ?? '', decimals: u.decimals ?? 2 }
        : undefined;
      // ⚠️ مبلغِ انتخابگر «مانده» است، نه کلِ ردیف (۲.۲۵.۰) — ردیفِ بخشی‌پرداخت‌شده دوباره کامل پرداخت نشود.
      const remaining = unitRemaining(u.amount, u.paidAmount).toFixed(4);
      const partial = Number(u.paidAmount) > 0;
      (acc[`${u.projectId}:${u.userId}`] ??= []).push({
        id: u.id,
        amount: remaining,
        currencyId: u.currencyId,
        text: `${u.entryDate} · ${Number(u.quantity)}× · ${formatMoney(remaining, cur)}${partial ? ` / ${formatMoney(u.amount, cur)}` : ''}`,
      });
      return acc;
    }, {}),
    rates: rateRows.map((r) => ({ from: r.from, to: r.to, rate: String(r.rate), date: String(r.date) })),
    defaultCurrencyId: currencyRows.find((c) => c.isDefault)?.id ?? null,
    lockDate: await currentLockDate(),
  };
}

/**
 * حقِ **نوشتن** در دفتر — پورتِ `kteam_finance_scoped` روی صفحهٔ حسابداری:
 * مدیرِ مالی همه‌جا؛ «حسابدارِ محدود» (`finance.view` + تخصیصِ حساب) روی
 * حساب‌های تخصیص‌یافته‌اش می‌نویسد — خودِ حساب در `loadAccount` سنجیده می‌شود.
 *
 * ⚠️ پیش از این حسابدارِ محدود فقط‌خواندنی بود: کاربردِ اصلیِ افزونه (حسابداری
 * که روی «حساب‌های خودش» ردیف می‌زند) وجود نداشت.
 */
async function assertCanBook(actor: Actor): Promise<void> {
  if (canManageSection(actor, 'finance')) return;
  if (!canViewSection(actor, 'finance')) throw new ForbiddenError('finance.manage');
  const scope = await accountScope(actor);
  if (scope.assignedAccountIds.length === 0) throw new ForbiddenError('finance.manage');
}

/** می‌تواند روی **این** حساب بنویسد؟ — پرچمِ دکمه‌های صفحه. */
export async function canBookOn(actor: Actor, accountId: number): Promise<boolean> {
  if (canManageSection(actor, 'finance')) return true;
  if (!canViewSection(actor, 'finance')) return false;
  return (await accountScope(actor)).assignedAccountIds.includes(accountId);
}

async function loadAccount(actor: Actor, accountId: number) {
  const rows = await q()
    .select({ id: accounts.id, currencyId: accounts.currencyId, scope: accounts.scope, officeId: accounts.officeId })
    .from(accounts).where(eq(accounts.id, accountId));
  const account = rows[0];
  if (!account) throw new LedgerNotFoundError();
  if (!visibleScopes(actor).includes(account.scope as 'company' | 'private')) {
    throw new LedgerNotFoundError();
  }
  // همان دامنهٔ حسابدار روی مسیرِ نوشتن هم اعمال می‌شود (R-ARCH-02).
  if (!canSeeAccount(accountId, await accountScope(actor))) throw new LedgerNotFoundError();
  return account;
}

async function loadEntry(actor: Actor, entryId: number) {
  const rows = await q().select().from(ledger).where(eq(ledger.id, entryId));
  const entry = rows[0];
  if (!entry) throw new LedgerNotFoundError();
  await loadAccount(actor, entry.accountId); // گاردِ scope از راهِ حساب
  return entry;
}

export { asc, canViewSection };

/* ------------------------------------------------------------------ *
 * حساب‌های بانکی
 * ------------------------------------------------------------------ */

/**
 * ⚠️ R-ACC-02 — دامنهٔ حسابدار: مدیرِ مالی همه را می‌بیند، «حسابدارِ محدود»
 * فقط حساب‌های تخصیص‌یافته.
 */
export async function accountScope(actor: Actor) {
  // پورتِ `user_sees_all()`: مدیرِ مالی **یا** مدیرِ سراسریِ پروژه‌ها.
  const seesAll = canManageSection(actor, 'finance') || canManageSection(actor, 'projects');
  if (seesAll) return { seesAll, assignedAccountIds: [] as number[] };

  const rows = await q().select({ accountId: accountUsers.accountId })
    .from(accountUsers).where(eq(accountUsers.userId, actor.id));
  return { seesAll, assignedAccountIds: rows.map((r) => r.accountId) };
}

export interface AccountInput {
  id: number | null;
  name: string;
  type: 'business' | 'personal';
  officeId: number | null;
  currencyId: number | null;
  openingBalance: string;
  note: string;
  sortOrder: number;
  isActive: boolean;
  scope: 'company' | 'private';
  accountantIds: number[];
  /** مشخصاتِ بانکی (۲.۱۸.۰) — اختیاری. */
  bankName?: string;
  holderName?: string;
  accountNumber?: string;
  iban?: string;
  cardNumber?: string;
}

export async function saveAccount(actor: Actor, input: AccountInput): Promise<number> {
  assertCanManage(actor, 'finance');

  const name = input.name.trim();
  if (name === '') throw new AccountError('name_required');
  if (input.currencyId === null) throw new AccountError('no_currency');

  // ⚠️ شماره‌ها یکدست و سنجیده — یک رقمِ اشتباه یعنی پولی که به حسابِ دیگری می‌رود.
  const iban = normalizeIban(input.iban ?? '');
  if (iban === null) throw new AccountError('iban_invalid');
  const cardNumber = normalizeCard(input.cardNumber ?? '');
  if (cardNumber === null) throw new AccountError('card_invalid');
  const accountNumber = normalizeAccountNumber(input.accountNumber ?? '');
  if (accountNumber === null) throw new AccountError('account_number_invalid');

  const values = {
    bankName: (input.bankName ?? '').trim().slice(0, 120),
    holderName: (input.holderName ?? '').trim().slice(0, 120),
    accountNumber,
    iban,
    cardNumber,
    name,
    type: input.type,
    officeId: input.officeId,
    currencyId: input.currencyId,
    openingBalance: input.openingBalance || '0',
    note: input.note,
    sortOrder: input.sortOrder,
    isActive: input.isActive,
    scope: input.scope,
  };

  const id = await inTx(async () => { const tx = q();
    let accountId = input.id;
    if (accountId) {
      await tx.update(accounts).set({ ...values, updatedAt: new Date() })
        .where(eq(accounts.id, accountId));
    } else {
      const rows = await tx.insert(accounts).values(values).returning({ id: accounts.id });
      accountId = rows[0]!.id;
    }

    // حسابدارانِ اختصاصی — جایگزینیِ کامل، مثلِ `set_accountants()`.
    await tx.delete(accountUsers).where(eq(accountUsers.accountId, accountId));
    const unique = [...new Set(input.accountantIds.filter((n) => n > 0))];
    if (unique.length > 0) {
      await tx.insert(accountUsers).values(unique.map((userId) => ({ accountId: accountId!, userId })));
    }
    return accountId;
  });

  await audit(actor, input.id ? 'account.update' : 'account.create', id, null, input);
  return id;
}

export async function deleteAccount(actor: Actor, id: number) {
  assertCanManage(actor, 'finance');

  // ⚠️ R-ACC-01 — حسابی که ردیف دارد حذف نمی‌شود.
  const used = await q().select({ n: sql<number>`count(*)::int` })
    .from(ledger).where(eq(ledger.accountId, id));
  assertAccountDeletable(used[0]?.n ?? 0);

  await inTx(async () => { const tx = q();
    await tx.delete(accountUsers).where(eq(accountUsers.accountId, id));
    await tx.delete(accounts).where(eq(accounts.id, id));
  });
  await audit(actor, 'account.delete', id);
}

/**
 * کاندیدای «حسابدارِ این حساب» — پورتِ فهرستِ افزونه: کسانی که دسترسیِ مالی
 * دارند (نقشِ finance، مجوزِ per-user، یا تگِ «حسابدار»/«مدیر حسابداری»).
 * ⚠️ تخصیصِ کسی که هیچ دسترسیِ مالی ندارد بی‌اثر بود و فهرست را شلوغ می‌کرد.
 */
async function financeCandidates(): Promise<Array<{ id: number; name: string }>> {
  const [byRole, byPerm, byTag] = await Promise.all([
    q().select({ id: userRoles.userId }).from(userRoles).where(eq(userRoles.role, 'finance')),
    q().select({ id: userPermissions.userId }).from(userPermissions)
      .where(inArray(userPermissions.permission, ['finance.view', 'finance.manage'])),
    userIdsWithCaps([FINANCE_SCOPED_CAP, MANAGE_FINANCE_CAP]),
  ]);
  const ids = [...new Set([...byRole.map((r) => r.id), ...byPerm.map((r) => r.id), ...byTag])];
  if (ids.length === 0) return [];
  return q().select({ id: users.id, name: users.name })
    .from(users).where(and(isNull(users.deletedAt), inArray(users.id, ids))).orderBy(users.name);
}

/** حسابداران و گزینه‌های فرمِ حساب. */
export async function getAccountFormOptions(actor: Actor) {
  assertCanManage(actor, 'finance');
  const [currencyRows, officeRows, people, assignments] = await Promise.all([
    q().select({ id: currencies.id, code: currencies.code, isDefault: currencies.isDefault })
      .from(currencies).where(eq(currencies.isActive, true)).orderBy(currencies.id),
    q().select({ id: offices.id, name: offices.name })
      .from(offices).where(eq(offices.isActive, true)).orderBy(offices.name),
    financeCandidates(),
    q().select({ accountId: accountUsers.accountId, userId: accountUsers.userId }).from(accountUsers),
  ]);

  const byAccount = new Map<number, number[]>();
  for (const a of assignments) {
    byAccount.set(a.accountId, [...(byAccount.get(a.accountId) ?? []), a.userId]);
  }

  return { currencies: currencyRows, offices: officeRows, people, accountantsByAccount: byAccount };
}

/* ------------------------------------------------------------------ *
 * بستن و بازکردنِ دورهٔ مالی
 * ------------------------------------------------------------------ */

/**
 * بستنِ دوره.
 *
 * برای **هر حساب** یک خلاصهٔ منجمد نوشته می‌شود و بعد قفل جلو می‌رود.
 * ⚠️ خودِ ردیف‌های دفتر پاک **نمی‌شوند**؛ قفل فقط آن‌ها را فقط‌خواندنی
 * می‌کند. خلاصه برای این است که گزارشِ دوره‌های گذشته سریع و **ثابت** بماند،
 * حتی اگر فردا نرخِ ارز عوض شود.
 *
 * ⚠️ بستنِ دوبارهٔ **همان تاریخ** ردیف‌های قبلی‌اش را جایگزین می‌کند، نه
 * اینکه دو خلاصه برای یک روز بماند.
 *
 * ⚠️ فقط مالک — این عمل عملاً برگشت‌ناپذیر است و روی همهٔ حساب‌ها اثر دارد.
 */
export async function closePeriod(actor: Actor, closeDate: string): Promise<number> {
  if (!actor.roles.includes('owner')) throw new ForbiddenError('fiscal.close');
  if (!isValidCloseDate(closeDate)) throw new ForbiddenError('fiscal.bad_date');

  const date = closeDate.trim().slice(0, 10);
  // ⚠️ کلِ بستن در یک تراکنش: شکستِ وسطِ راه نیمی از حساب‌ها را بسته و قفل را جلو نمی‌گذارد.
  return inTx(() => closePeriodTx(actor, date));
}

async function closePeriodTx(actor: Actor, date: string): Promise<number> {
  const [prevRows, accountRows, { source, baseCurrencyId }] = await Promise.all([
    q().select({ closeDate: fiscalClosings.closeDate })
      .from(fiscalClosings)
      .where(lt(fiscalClosings.closeDate, date))
      .orderBy(desc(fiscalClosings.closeDate))
      .limit(1),
    q().select({
      id: accounts.id,
      currencyId: accounts.currencyId,
      openingBalance: accounts.openingBalance,
    }).from(accounts),
    rateSource(),
  ]);

  const from = periodStart(prevRows[0]?.closeDate ?? null);

  // بستنِ دوباره = جایگزینی.
  await q().delete(fiscalClosings).where(eq(fiscalClosings.closeDate, date));

  const num = (v: string | null | undefined) => Number(v ?? 0);

  for (const account of accountRows) {
    // گردشِ **دوره** در ارزِ خودِ حساب و در ارزِ پایه.
    const flowRows = await q()
      .select({
        direction: ledger.direction,
        account: sql<string>`coalesce(sum(${ledger.amountAccount}), 0)::text`,
        eur: sql<string>`coalesce(sum(${ledger.amountEur}), 0)::text`,
      })
      .from(ledger)
      .where(and(
        eq(ledger.accountId, account.id),
        // ⚠️ `from` خودش روزِ اولِ دوره است (فردای بستنِ قبلی) — `gte`، نه `gt`؛
        // پیش از این ردیف‌های روزِ اول از هر دو دوره بیرون می‌ماندند.
        gte(ledger.entryDate, from),
        lte(ledger.entryDate, date),
      ))
      .groupBy(ledger.direction);

    const flow = new Map(flowRows.map((r) => [r.direction, r]));

    // تفکیکِ کارفرما / عضو / هزینه — از پرداخت‌های آینه‌شدهٔ پروژه.
    const splitRows = await q()
      .select({
        direction: projectPayments.direction,
        eur: sql<string>`coalesce(sum(${projectPayments.amountEur}), 0)::text`,
      })
      .from(projectPayments)
      .innerJoin(ledger, eq(ledger.id, projectPayments.ledgerId))
      .where(and(
        eq(ledger.accountId, account.id),
        // ⚠️ `from` خودش روزِ اولِ دوره است (فردای بستنِ قبلی) — `gte`، نه `gt`؛
        // پیش از این ردیف‌های روزِ اول از هر دو دوره بیرون می‌ماندند.
        gte(ledger.entryDate, from),
        lte(ledger.entryDate, date),
      ))
      .groupBy(projectPayments.direction);

    const split = new Map(splitRows.map((r) => [r.direction, num(r.eur)]));

    // موجودیِ پایانی — **انباشته** تا تاریخِ بستن، نه فقط این دوره.
    const cumRows = await q()
      .select({
        direction: ledger.direction,
        total: sql<string>`coalesce(sum(${ledger.amountAccount}), 0)::text`,
      })
      .from(ledger)
      .where(and(eq(ledger.accountId, account.id), lte(ledger.entryDate, date)))
      .groupBy(ledger.direction);

    const cum = new Map(cumRows.map((r) => [r.direction, num(r.total)]));
    const closing = closingBalance({
      openingBalance: num(account.openingBalance),
      cumulativeIn: cum.get('in') ?? 0,
      cumulativeOut: cum.get('out') ?? 0,
    });

    /**
     * ⚠️ موجودیِ پایانی به ارزِ پایه با نرخِ **همین لحظه** منجمد می‌شود.
     * اگر نرخی نباشد صفر ثبت می‌شود — نه رقمِ حدسی؛ عددِ اشتباه در گزارشِ
     * بسته‌شده بدتر از عددِ خالی است.
     */
    const closingEur = account.currencyId === baseCurrencyId
      ? decimalString(closing)
      : convert(source, decimalString(closing), account.currencyId, baseCurrencyId) ?? '0';

    await q().insert(fiscalClosings).values({
      closeDate: date,
      periodStart: from,
      accountId: account.id,
      currencyId: account.currencyId,
      deposits: flow.get('in')?.account ?? '0',
      withdrawals: flow.get('out')?.account ?? '0',
      closingBalance: decimalString(closing),
      depositsEur: flow.get('in')?.eur ?? '0',
      withdrawalsEur: flow.get('out')?.eur ?? '0',
      clientReceivedEur: decimalString(split.get('incoming') ?? 0),
      memberPaidEur: decimalString(split.get('member_payout') ?? 0),
      expensesEur: decimalString((split.get('project_expense') ?? 0) + (split.get('project_cost') ?? 0)),
      closingBalanceEur: closingEur,
      createdBy: actor.id,
    });
  }

  // R-FISCAL-10 — قفل جلو می‌رود، هرگز عقب نمی‌آید.
  const lock = nextLockDate(await currentLockDate(), date);
  await q().insert(fiscalLocks).values({ lockDate: lock, setBy: actor.id });

  await audit(actor, 'fiscal.close', 0, null, { closeDate: date, accounts: accountRows.length });
  return accountRows.length;
}

/**
 * بازکردنِ دوره — قفل برداشته می‌شود.
 * ⚠️ خلاصه‌های ثبت‌شده **می‌مانند**: تاریخچهٔ اینکه چه زمانی چه چیزی بسته شده
 * پاک نمی‌شود، فقط ردیف‌ها دوباره قابلِ تغییر می‌شوند.
 */
export async function reopenPeriod(actor: Actor): Promise<void> {
  if (!actor.roles.includes('owner')) throw new ForbiddenError('fiscal.close');

  const before = await currentLockDate();
  await q().insert(fiscalLocks).values({ lockDate: null, setBy: actor.id });
  await audit(actor, 'fiscal.reopen', 0, { lockDate: before }, null);
}

/** تاریخ‌های بستن، تازه‌ترین اول — پورتِ `closing_dates()`. */
export async function closingDates(actor: Actor): Promise<string[]> {
  assertCanView(actor, 'finance');
  return closingDatesQuery();
}

/** بی‌گارد — فراخوانِ گزارش‌ها با مجوزِ گزارش نگهبانی می‌کند (پورتِ افزونه: تبِ دوره‌ها با cap ِ گزارش). */
export async function closingDatesQuery(): Promise<string[]> {
  const rows = await q().selectDistinct({ closeDate: fiscalClosings.closeDate })
    .from(fiscalClosings)
    .orderBy(desc(fiscalClosings.closeDate));
  return rows.map((r) => r.closeDate);
}

/**
 * تبِ «دوره‌های بسته» (۲.۲۵.۰) — هر دوره با بازه‌اش و ماندهٔ منجمدِ هر حساب.
 *
 * ⚠️ فقط حساب‌هایی که کاربر می‌بیند (دامنهٔ حسابدار، R-ACC-02). دوره‌ای که بعداً
 * بازگشایی شده (`reopened`) در تاریخچه می‌ماند — بستن و بازکردن هر دو سابقه‌اند.
 * قفلی که خلاصه ندارد (قفلِ دستیِ قدیمی) هم یک دورهٔ بی‌ردیف دیده می‌شود.
 */
export async function listClosedPeriods(actor: Actor) {
  assertCanView(actor, 'finance');
  const [lockDate, scope, rows] = await Promise.all([
    currentLockDate(),
    accountScope(actor),
    q().select({
      closeDate: fiscalClosings.closeDate,
      periodStart: fiscalClosings.periodStart,
      accountId: fiscalClosings.accountId,
      accountName: accounts.name,
      accountScope: accounts.scope,
      currencyCode: currencies.code,
      deposits: fiscalClosings.deposits,
      withdrawals: fiscalClosings.withdrawals,
      closingBalance: fiscalClosings.closingBalance,
    })
      .from(fiscalClosings)
      .innerJoin(accounts, eq(accounts.id, fiscalClosings.accountId))
      .leftJoin(currencies, eq(currencies.id, fiscalClosings.currencyId))
      .orderBy(desc(fiscalClosings.closeDate), accounts.sortOrder, accounts.id),
  ]);

  const scopes = visibleScopes(actor);
  const periods = new Map<string, {
    closeDate: string; periodStart: string | null; reopened: boolean;
    accounts: Array<{ accountId: number; accountName: string; currencyCode: string | null; deposits: string; withdrawals: string; closingBalance: string }>;
  }>();
  for (const r of rows) {
    // ⚠️ نخستین دوره آغاز ندارد و `closePeriod` به‌جایش ۱۹۷۰-۰۱-۰۱ می‌نویسد — «تا …» نشان داده شود.
    const start = r.periodStart <= '1970-01-01' ? null : r.periodStart;
    const period = periods.get(r.closeDate) ?? {
      closeDate: r.closeDate,
      periodStart: start,
      reopened: lockDate === null || r.closeDate > lockDate,
      accounts: [],
    };
    if (start !== null && period.periodStart !== null && start < period.periodStart) period.periodStart = start;
    if (scopes.includes(r.accountScope as 'company' | 'private') && canSeeAccount(r.accountId, scope)) {
      period.accounts.push({
        accountId: r.accountId, accountName: r.accountName, currencyCode: r.currencyCode,
        deposits: r.deposits, withdrawals: r.withdrawals, closingBalance: r.closingBalance,
      });
    }
    periods.set(r.closeDate, period);
  }
  if (lockDate && !periods.has(lockDate)) {
    periods.set(lockDate, { closeDate: lockDate, periodStart: null, reopened: false, accounts: [] });
  }
  return [...periods.values()].sort((a, b) => (a.closeDate < b.closeDate ? 1 : -1));
}

/** ردیف‌های خلاصهٔ یک تاریخِ بستن، همراهِ نامِ حساب. */
export async function closingRows(actor: Actor, closeDate: string) {
  assertCanView(actor, 'finance');
  return closingRowsQuery(closeDate);
}

/** بی‌گارد — نگاه کن به `closingDatesQuery`. */
export async function closingRowsQuery(closeDate: string) {
  return q()
    .select({
      accountName: accounts.name,
      currencyCode: currencies.code,
      periodStart: fiscalClosings.periodStart,
      deposits: fiscalClosings.deposits,
      withdrawals: fiscalClosings.withdrawals,
      closingBalance: fiscalClosings.closingBalance,
      depositsEur: fiscalClosings.depositsEur,
      withdrawalsEur: fiscalClosings.withdrawalsEur,
      clientReceivedEur: fiscalClosings.clientReceivedEur,
      memberPaidEur: fiscalClosings.memberPaidEur,
      expensesEur: fiscalClosings.expensesEur,
      closingBalanceEur: fiscalClosings.closingBalanceEur,
    })
    .from(fiscalClosings)
    .innerJoin(accounts, eq(accounts.id, fiscalClosings.accountId))
    .leftJoin(currencies, eq(currencies.id, fiscalClosings.currencyId))
    .where(eq(fiscalClosings.closeDate, closeDate))
    .orderBy(accounts.sortOrder, accounts.id);
}

/**
 * بازمحاسبهٔ معادلِ یورو.
 *
 * ⚠️ این ابزار R-FISCAL-08 (انجمادِ EUR هنگامِ ثبت) را **آگاهانه و به‌فرمانِ
 * مالک** می‌شکند و برای همین وجود دارد: ردیفی که پیش از واردشدنِ نرخش ثبت
 * شده بود با EUR ِ صفر/غلط منجمد شده و گزارش‌ها را کج می‌کند. کامنتِ خودِ
 * نسخهٔ قبلی: «repair for figures frozen before their rate existed».
 *
 * قواعدِ نسخهٔ قبلی، دقیقاً:
 * · هر دو جدول (دفتر + آینهٔ پرداخت‌ها)
 * · تسویهٔ دستی (`amountSettled`) مقدم بر مبلغِ اسمی
 * · فقط ردیف‌هایی نوشته می‌شوند که رقمشان واقعاً عوض شده
 * · هیچ یادگیریِ نرخی رخ نمی‌دهد
 */
export async function recomputeEur(actor: Actor): Promise<{ ledger: number; payments: number }> {
  // مالک یا مدیرِ مالی — بازنویسیِ ارقامِ منجمد کارِ مالی است، نه فقط مالک (ردیفِ ۲۲ ِ ممیزی).
  if (!actor.roles.includes('owner') && !canManageSection(actor, 'finance')) throw new ForbiddenError('fiscal.recompute');

  const { source, baseCurrencyId } = await rateSource();
  const changed = { ledger: 0, payments: 0 };
  // ⚠️ دورهٔ بسته دست نمی‌خورد — فقط بعد از قفل، و ردیف‌های بی‌یورو (`eurRecomputable`).
  const lockDate = await currentLockDate();

  const ledgerRows = (await q().select({
    id: ledger.id, amount: ledger.amount, currencyId: ledger.currencyId, amountEur: ledger.amountEur,
    entryDate: ledger.entryDate,
  }).from(ledger)).filter((r) => eurRecomputable(r.entryDate, r.amountEur, lockDate));

  /**
   * ⚠️ ردیفی که «از طلبِ … کم شود» دارد (۲.۲۵.۰) یورویش را از همان عدد می‌گیرد،
   * نه از مبلغِ اسمی — همان قاعدهٔ ثبت (`withSettledEur`)، وگرنه بازمحاسبه
   * دوباره یوروی گزارش را از طلبِ عضو جدا می‌کرد.
   */
  const settledByLedger = new Map(
    (await q().select({
      ledgerId: projectPayments.ledgerId,
      amountSettled: projectPayments.amountSettled,
      settledCurrencyId: projectPayments.settledCurrencyId,
    }).from(projectPayments).where(isNotNull(projectPayments.amountSettled)))
      .filter((p) => p.ledgerId !== null && p.settledCurrencyId !== null)
      .map((p) => [p.ledgerId!, p] as const),
  );

  for (const r of ledgerRows) {
    const s = settledByLedger.get(r.id);
    const next = (s ? convert(source, s.amountSettled!, s.settledCurrencyId!, baseCurrencyId) : null)
      ?? convert(source, r.amount, r.currencyId ?? baseCurrencyId, baseCurrencyId);
    if (next !== null && Number(next).toFixed(4) !== Number(r.amountEur).toFixed(4)) {
      await q().update(ledger).set({ amountEur: next }).where(eq(ledger.id, r.id));
      changed.ledger += 1;
    }
  }

  const paymentRows = (await q().select({
    id: projectPayments.id,
    amount: projectPayments.amount,
    currencyId: projectPayments.currencyId,
    amountSettled: projectPayments.amountSettled,
    settledCurrencyId: projectPayments.settledCurrencyId,
    amountEur: projectPayments.amountEur,
    // روزِ پرداخت: روزِ ردیفِ دفترش، وگرنه تاریخِ خودِ پرداخت.
    day: sql<string | null>`coalesce(${ledger.entryDate}::text, (${projectPayments.paidAt})::date::text)`,
  }).from(projectPayments).leftJoin(ledger, eq(ledger.id, projectPayments.ledgerId)))
    .filter((r) => eurRecomputable(r.day, r.amountEur, lockDate));

  for (const r of paymentRows) {
    const next = r.amountSettled !== null && r.settledCurrencyId
      ? convert(source, r.amountSettled, r.settledCurrencyId, baseCurrencyId)
      : convert(source, r.amount, r.currencyId ?? baseCurrencyId, baseCurrencyId);
    if (next !== null && Number(next).toFixed(4) !== Number(r.amountEur).toFixed(4)) {
      await q().update(projectPayments).set({ amountEur: next }).where(eq(projectPayments.id, r.id));
      changed.payments += 1;
    }
  }

  await audit(actor, 'fiscal.recompute', 0, null, changed);
  return changed;
}

/**
 * پیش‌نمایشِ بستنِ دوره — پورتِ تبِ «بستن دورهٔ مالی» ِ نسخهٔ قبلی: ماندهٔ
 * فعلیِ هر حساب (همان چیزی که با بستن منجمد می‌شود) و آخرین تغییرِ قفل
 * (کِی، توسطِ که). فقط مالک — همان گاردِ `closePeriod`.
 */
export async function closingPreview(actor: Actor) {
  if (!actor.roles.includes('owner')) throw new ForbiddenError('fiscal.close');
  const [accountRows, lockRows] = await Promise.all([
    listAccounts(actor),
    q().select({ lockDate: fiscalLocks.lockDate, at: fiscalLocks.createdAt, by: users.name })
      .from(fiscalLocks)
      .leftJoin(users, eq(users.id, fiscalLocks.setBy))
      .orderBy(desc(fiscalLocks.id))
      .limit(1),
  ]);
  const last = lockRows[0];
  return {
    accounts: accountRows.map((a) => ({
      id: a.id,
      label: `${a.officeName ? `${a.officeName} · ` : ''}${a.name}`,
      balance: a.balance,
      currencyCode: a.currencyCode,
    })),
    lastChange: last
      ? { at: new Date(last.at).toISOString(), by: last.by ?? '', lockDate: last.lockDate }
      : null,
  };
}
