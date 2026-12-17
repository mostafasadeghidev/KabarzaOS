/**
 * پولِ تیم — قواعدِ docs/rules/TEAM-MONEY.md
 *
 * این ماژول تعیین می‌کند به چه کسی چقدر پول داده شود.
 * سه گاردِ مستقلِ ضدِ پرداختِ دوباره دارد (R-TEAM-06 · R-TEAM-08 · R-TEAM-11)
 * که هر سه از باگ‌های واقعیِ نسخهٔ قبلی آمده‌اند.
 */

import { convert, decimalString, type RateSource } from '../currency/rates';
import { isUnitMember } from '../projects/pay-type';

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'paid';

/**
 * R-TEAM-02 — آستانهٔ اپسیلون.
 * با نوعِ decimal دیگر لازم نیست، ولی تست و مفهومش می‌ماند: مبلغی که
 * «به‌اندازهٔ ناچیزی» کم است باید پرداختِ کامل حساب شود.
 */
const EPSILON = 0.001;

function num(v: string | null | undefined): number {
  return v === null || v === undefined || v === '' ? 0 : Number(v);
}

/**
 * R-TEAM-02 — وضعیتِ سه‌حالته با آستانه.
 * بدونِ اپسیلون، پروژه‌ای که کامل تسویه شده «۰.۰۰۰۰۰۱ باقی‌مانده» نشان می‌دهد
 * و هیچ‌وقت «تمام» نمی‌شود.
 */
export function paymentStatus(paid: string, totalDue: string): PaymentStatus {
  const p = num(paid);
  const due = num(totalDue);
  if (p <= 0) return 'unpaid';
  // ⚠️ توافقِ صفر + پرداخت = تسویه (۳.۲۸.۰)؛ پیش از این «جزئی» می‌ماند، با ماندهٔ صفر.
  if (due <= 0 || p + EPSILON >= due) return 'paid';
  return 'partial';
}

/**
 * آیا این پروژه در «دریافتی‌های شما» جایی دارد (۳.۲۸.۰)؟ عضوی که با مبلغِ صفر
 * عضوِ پروژه است (مثلاً مدیر) و هیچ پرداخت، کارکرد یا درخواستی ندارد، چیزی
 * برای دیدن ندارد — پیش از این با «۰ از ۰» و برچسبِ «پرداخت‌نشده» می‌آمد.
 */
export function hasMoneyActivity(row: {
  agreed: string | number; paid: string | number;
  units: readonly unknown[]; payouts: readonly unknown[]; requests: readonly unknown[];
}): boolean {
  return num(String(row.agreed)) > 0 || num(String(row.paid)) > 0
    || row.units.length > 0 || row.payouts.length > 0 || row.requests.length > 0;
}

/** R-TEAM-03 — باقی‌مانده هیچ‌وقت منفی نیست (اضافه‌پرداخت ≠ طلبِ منفی). */
export function remaining(totalDue: string, paid: string): number {
  return Math.max(0, num(totalDue) - num(paid));
}

export interface ProjectSummary {
  price: string;
  billableExpenses: string;
  totalDue: number;
  paid: string;
  remaining: number;
  status: PaymentStatus;
}

/** R-TEAM-04 — بدهیِ کارفرما = قیمتِ پروژه + هزینه‌های قابلِ صورتحساب. */
export function summarizeProject(price: string, billableExpenses: string, paid: string): ProjectSummary {
  const totalDue = num(price) + num(billableExpenses);
  const due = String(totalDue);
  return {
    price,
    billableExpenses,
    totalDue,
    paid,
    remaining: remaining(due, paid),
    status: paymentStatus(paid, due),
  };
}

/* ------------------------------------------------------------------ *
 * R-TEAM-01 — مبلغِ تسویه‌شده بر مبلغِ اسمی مقدم است
 * ------------------------------------------------------------------ */

export interface PaymentRow {
  amount: string;
  currencyId: number;
  /** آنچه واقعاً تسویه شد — حقیقت است؛ amount فقط توافق است. */
  amountSettled?: string | null;
  settledCurrencyId?: number | null;
}

/**
 * مبلغی که از یک پرداخت **نشان داده می‌شود** (۲.۶۶.۱) — همان قاعدهٔ `rowValueIn`:
 * تسویه‌شده (اگر ارزش ثبت شده) بر اسمی مقدم است، و هر عدد با ارزِ **خودش**.
 *
 * ⚠️ باگِ قبلی: عددِ تسویه‌شده (مثلاً 227.40 یورو) کنارِ کدِ ارزِ اسمی (IRT)
 * نوشته می‌شد. `original` مبلغِ اسمی است، فقط وقتی ارزش با ارزِ نمایش فرق دارد.
 */
export function paidDisplay(
  row: PaymentRow & { currencyCode: string | null; settledCurrencyCode?: string | null },
): { amount: string; currencyCode: string | null; original: { amount: string; currencyCode: string | null } | null } {
  const settled = row.amountSettled;
  if (settled !== null && settled !== undefined && settled !== '' && row.settledCurrencyId) {
    return {
      amount: settled,
      currencyCode: row.settledCurrencyCode ?? null,
      original: row.settledCurrencyId !== row.currencyId
        ? { amount: row.amount, currencyCode: row.currencyCode }
        : null,
    };
  }
  return { amount: row.amount, currencyCode: row.currencyCode, original: null };
}

/**
 * ارزشِ یک ردیفِ پرداخت در ارزِ دلخواه.
 * ترتیب: تسویه‌شده در همان ارز ← تسویه‌شده با تبدیل ← مبلغِ اسمی با تبدیل.
 * نبودِ نرخ `null` می‌دهد (R-MONEY-06)، نه رقمِ گمراه‌کننده.
 */
export function rowValueIn(source: RateSource, row: PaymentRow, targetCurrencyId: number): string | null {
  const settled = row.amountSettled;
  if (settled !== null && settled !== undefined && settled !== '') {
    if (row.settledCurrencyId === targetCurrencyId) return settled;
    if (row.settledCurrencyId) return convert(source, settled, row.settledCurrencyId, targetCurrencyId);
  }
  return convert(source, row.amount, row.currencyId, targetCurrencyId);
}

/**
 * جمعِ چند ردیفِ پرداخت در یک ارز — هر ردیف با `rowValueIn` (تسویه‌شده بر اسمی
 * مقدم). ⚠️ همان قاعدهٔ `contractBalance`: نبودِ نرخ یا ارزِ هدف عددِ **اسمی**
 * را نگه می‌دارد، نه صفر — تا پرداختی پنهان نشود. پیش از این چند جا (خلاصهٔ
 * مالیِ پروژه، گاردِ حذف) `sum(coalesce(amount_settled, amount))` ِ خام می‌زدند.
 */
export function sumIn(
  source: RateSource,
  rows: ReadonlyArray<{ amount: string; currencyId: number | null; amountSettled?: string | null; settledCurrencyId?: number | null }>,
  targetCurrencyId: number | null,
): number {
  return rows.reduce((sum, p) => {
    if (!targetCurrencyId || !p.currencyId) {
      const settled = p.amountSettled?.trim();
      return sum + num(settled ? settled : p.amount);
    }
    const value = rowValueIn(source, {
      amount: p.amount, currencyId: p.currencyId, amountSettled: p.amountSettled, settledCurrencyId: p.settledCurrencyId,
    }, targetCurrencyId);
    return sum + num(value ?? p.amount);
  }, 0);
}

/**
 * ترازِ قراردادِ یک عضو روی یک پروژه — پورتِ `Payments::member_summary`.
 *
 * ⚠️ همه در **ارزِ قرارداد** (R-TEAM-05): ارزِ اولین ردیفِ عضویتی که ارز
 * دارد، وگرنه ارزِ پروژه — همان ارزی که درخواستِ پرداخت هم با آن ثبت می‌شود.
 * توافقیِ هر ردیف (هر نقش) به همان ارز تبدیل و جمع می‌شود؛ پرداختی‌ها از
 * `rowValueIn` (تسویه‌شده بر اسمی مقدم). پیش از این مبلغ‌های چند ارز خام
 * جمع/تفریق می‌شدند: پرداختیِ دلاری با عددِ خودش از قراردادِ یورویی کم
 * می‌شد.
 *
 * ⚠️ نبودِ نرخ عددِ **اسمی** را نگه می‌دارد، نه صفر: صفر یعنی تعهد یا
 * پرداختی پنهان شود — عضوی بدهکار «تسویه‌شده» دیده شود یا برعکس.
 */
export function contractBalance(input: {
  /** ردیف‌های عضویت به ترتیبِ ثبت — اولین ارزدار ارزِ قرارداد است. */
  memberRows: ReadonlyArray<{ agreed: string; currencyId: number | null }>;
  payouts: ReadonlyArray<{
    amount: string;
    currencyId: number | null;
    amountSettled?: string | null;
    settledCurrencyId?: number | null;
  }>;
  projectCurrencyId: number | null;
  source: RateSource;
}): { currencyId: number | null; agreed: number; paid: number; remaining: number } {
  const { memberRows, payouts, projectCurrencyId, source } = input;
  const currencyId = memberRows.find((m) => m.currencyId)?.currencyId ?? projectCurrencyId;

  const agreed = memberRows.reduce((sum, m) => {
    const from = m.currencyId ?? projectCurrencyId;
    if (!currencyId || !from || from === currencyId) return sum + num(m.agreed);
    return sum + num(convert(source, m.agreed, from, currencyId) ?? m.agreed);
  }, 0);

  const paid = payouts.reduce((sum, p) => {
    if (!currencyId || !p.currencyId) return sum + num(p.amount);
    const value = rowValueIn(source, {
      amount: p.amount,
      currencyId: p.currencyId,
      amountSettled: p.amountSettled,
      settledCurrencyId: p.settledCurrencyId,
    }, currencyId);
    return sum + num(value ?? p.amount);
  }, 0);

  return { currencyId, agreed, paid, remaining: Math.max(0, agreed - paid) };
}

/**
 * پولِ تیمِ یک پروژه — بخشِ «تیم» ِ تبِ مالی (۲.۳۰.۰).
 *
 * هر عضو با `contractBalance` در ارزِ قراردادِ خودش حساب می‌شود؛ جمعِ کل به
 * ارزِ پروژه تبدیل می‌شود (نبودِ نرخ = عددِ اسمی، همان قاعدهٔ بالا). برای عضوِ
 * **تعدادی** «توافق» جمعِ ردیف‌های کارکردِ همان عضو است، نه مبلغِ توافقیِ عضویت.
 * از ۲.۵۱.۰ تعدادی بودن مالِ هر عضو است (`payType`)؛ نوعِ پروژه پیش‌فرض است.
 */
export interface TeamMemberMoney {
  userId: number;
  name: string;
  currencyId: number | null;
  agreed: number;
  paid: number;
  remaining: number;
}

export function teamSummary(input: {
  members: ReadonlyArray<{ userId: number; name: string; agreed: string; currencyId: number | null; payType?: string | null }>;
  units: ReadonlyArray<{ userId: number; amount: string; currencyId: number }>;
  payouts: ReadonlyArray<{
    userId: number | null;
    amount: string;
    currencyId: number | null;
    amountSettled?: string | null;
    settledCurrencyId?: number | null;
  }>;
  isUnitBased: boolean;
  projectCurrencyId: number | null;
  source: RateSource;
}): { currencyId: number | null; agreed: number; paid: number; remaining: number; members: TeamMemberMoney[] } {
  const { members, units, payouts, isUnitBased, projectCurrencyId, source } = input;
  const names = new Map<number, string>();
  for (const m of members) if (!names.has(m.userId)) names.set(m.userId, m.name);

  const rows = [...names.entries()].map(([userId, name]) => {
    const memberRows = isUnitMember(members.filter((m) => m.userId === userId), isUnitBased)
      ? units.filter((u) => u.userId === userId).map((u) => ({ agreed: u.amount, currencyId: u.currencyId }))
      : members.filter((m) => m.userId === userId).map((m) => ({ agreed: m.agreed, currencyId: m.currencyId }));
    const balance = contractBalance({
      // ارزِ قرارداد از عضویت می‌آید، حتی در پروژهٔ تعدادی.
      memberRows: memberRows.length > 0 ? memberRows : members.filter((m) => m.userId === userId).map((m) => ({ agreed: '0', currencyId: m.currencyId })),
      payouts: payouts.filter((p) => p.userId === userId),
      projectCurrencyId,
      source,
    });
    return { userId, name, ...balance };
  });

  const target = projectCurrencyId ?? rows.find((r) => r.currencyId)?.currencyId ?? null;
  const inTarget = (value: number, from: number | null) => {
    if (!target || !from || from === target) return value;
    return num(convert(source, decimalString(value), from, target) ?? String(value));
  };
  return {
    currencyId: target,
    agreed: rows.reduce((sum, r) => sum + inTarget(r.agreed, r.currencyId), 0),
    paid: rows.reduce((sum, r) => sum + inTarget(r.paid, r.currencyId), 0),
    remaining: rows.reduce((sum, r) => sum + inTarget(r.remaining, r.currencyId), 0),
    members: rows,
  };
}

/* ------------------------------------------------------------------ *
 * گاردهای درخواستِ پرداخت
 * ------------------------------------------------------------------ */

export interface RequestRow {
  id: number;
  amount: string;
  status: RequestStatus;
  unitEntryId?: number | null;
}

/**
 * ⚠️ گاردِ ۱ — R-TEAM-06: ادعای دوباره.
 * فقط درخواست‌های «باز» سقف را مصرف می‌کنند:
 *  - paid     → قبلاً در پرداختِ واقعی منعکس شده
 *  - rejected → اصلاً به حساب نمی‌آید
 *  - pending/approved → ادعای زندهٔ روی ماندهٔ باقی‌مانده
 *
 * بدونِ این، عضو می‌تواند سه بار برای یک کار درخواست بدهد و هر سه تأیید شود.
 */
export function outstandingTotal(requests: RequestRow[]): number {
  return requests
    .filter((r) => r.status === 'pending' || r.status === 'approved')
    .reduce((sum, r) => sum + num(r.amount), 0);
}

/** حداکثر مبلغی که عضو می‌تواند تازه درخواست کند. */
export function requestableAmount(balance: string, requests: RequestRow[]): number {
  return Math.max(0, num(balance) - outstandingTotal(requests));
}

export class RequestValidationError extends Error {
  constructor(readonly code: 'amount' | 'exceeds_balance' | 'unit_already_requested') {
    super(`payment request invalid: ${code}`);
    this.name = 'RequestValidationError';
  }
}

/**
 * گاردِ ۲ — R-TEAM-09: هر ردیفِ کارِ تعدادی فقط یک درخواستِ باز دارد.
 */
export function assertRequestAllowed(
  amount: string,
  balance: string,
  existing: RequestRow[],
  unitEntryId?: number | null,
): void {
  if (num(amount) <= 0) throw new RequestValidationError('amount');

  if (unitEntryId) {
    const open = existing.some(
      (r) => r.unitEntryId === unitEntryId && (r.status === 'pending' || r.status === 'approved'),
    );
    if (open) throw new RequestValidationError('unit_already_requested');
  }

  if (num(amount) > requestableAmount(balance, existing) + EPSILON) {
    throw new RequestValidationError('exceeds_balance');
  }
}

export interface MarkPaidResult {
  status: RequestStatus;
  ledgerId: number;
  /** R-TEAM-08 — ردیفِ کارِ تعدادی هم با همین تراکنش بسته می‌شود. */
  closesUnitEntryId: number | null;
}

/**
 * گاردِ ۳ — R-TEAM-07 و R-TEAM-10.
 * درخواستِ ردشده هرگز پرداخت نمی‌شود؛ و «پرداخت‌شده» بدونِ تراکنشِ بانکیِ
 * واقعی معنا ندارد (این حلقه، پولِ تیم را با دفترکل هم‌خوان نگه می‌دارد).
 */
export function markPaid(request: RequestRow, ledgerId: number): MarkPaidResult | null {
  if (request.status === 'rejected') return null; // R-TEAM-07 — بی‌صدا رد می‌شود
  if (!ledgerId) throw new RequestValidationError('amount');
  return {
    status: 'paid',
    ledgerId,
    closesUnitEntryId: request.unitEntryId ?? null,
  };
}

/**
 * R-TEAM-11 — کارهای پرداخت‌نشده نباید درخواست‌های باز را تکرار کنند.
 * کامنتِ نسخهٔ قبلی صریح می‌گوید «ریسکِ پرداختِ دوباره».
 */
export function unpaidWorkExcludingRequested<T extends { id: number }>(
  unitEntries: T[],
  requests: RequestRow[],
): T[] {
  const claimed = new Set(
    requests
      .filter((r) => r.status === 'pending' || r.status === 'approved')
      .map((r) => r.unitEntryId)
      .filter((id): id is number => typeof id === 'number'),
  );
  return unitEntries.filter((e) => !claimed.has(e.id));
}
