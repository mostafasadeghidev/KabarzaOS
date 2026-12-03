import { toPlainDecimal } from '../currency/rates';

/**
 * گاردهای خالصِ ثبت و ویرایشِ ردیفِ دفتر (ممیزیِ ۲۰۲۶-۱۲).
 * بی‌دیتابیس‌اند تا آزمون‌پذیر باشند؛ سرویس فقط صدایشان می‌زند.
 */

export class EntryGuardError extends Error {
  constructor(
    readonly code:
      | 'settled_invalid'
      | 'override_invalid'
      | 'transfer_leg_locked'
      | 'paid_request_linked'
      | 'already_decided',
  ) {
    super(`ledger entry refused: ${code}`);
    this.name = 'EntryGuardError';
  }
}

/** پیامِ کاربر برای هر کد — کلیدِ فارسی، ترجمه در فایل‌های پیام. */
export const ENTRY_GUARD_ERRORS: Record<EntryGuardError['code'], string> = {
  settled_invalid: 'مبلغِ «از طلب کم شود» معتبر نیست؛ عددی بزرگ‌تر از صفر با حداکثر چهار رقمِ اعشار بنویسید.',
  override_invalid: '«مبلغِ واقعیِ رسیده به حساب» معتبر نیست؛ عددی بزرگ‌تر از صفر با حداکثر چهار رقمِ اعشار بنویسید.',
  transfer_leg_locked: 'مبلغ، تاریخ، ارز یا جهتِ یک طرفِ انتقال جداگانه ویرایش نمی‌شود؛ انتقال را حذف و دوباره ثبت کنید.',
  paid_request_linked: 'این ردیف پرداختِ یک درخواستِ پرداخت‌شده است و حذف نمی‌شود.',
  already_decided: 'این درخواست قبلاً تعیین‌تکلیف شده است.',
};

/** همان قالبِ فیلدِ مبلغِ فرم: عدد، حداکثر چهار رقمِ اعشار. */
const MONEY_RE = /^\d+(\.\d{1,4})?$/;

/**
 * فیلدِ مبلغِ اختیاری (`amountSettled`، `amountAccountOverride`):
 * خالی ← null؛ معتبر و بزرگ‌تر از صفر ← همان رشته؛ وگرنه `false`.
 * ⚠️ پیش از این هر رشته‌ای پذیرفته می‌شد و «abc» یا «-5» تا دیتابیس می‌رفت.
 */
export function optionalPositiveAmount(raw: string | null | undefined): string | null | false {
  const v = (raw ?? '').trim();
  if (v === '') return null;
  if (!MONEY_RE.test(v)) return false;
  return Number(v) > 0 ? v : false;
}

/** مبلغِ اعشاری به واحدهای صحیحِ چهاررقمی — مقایسه بی‌خطای شناور. */
export function toUnits(value: string | number, scale = 4): bigint {
  const plain = toPlainDecimal(typeof value === 'number' ? value.toFixed(scale + 2) : value);
  const negative = plain.startsWith('-');
  const [int = '0', frac = ''] = plain.replace('-', '').split('.');
  const head = BigInt(int + frac.slice(0, scale).padEnd(scale, '0'));
  // گردِ نیم به بالا روی رقمِ بعدی
  const rounded = frac.length > scale && Number(frac[scale]) >= 5 ? head + 1n : head;
  return negative ? -rounded : rounded;
}

/** واحدهای صحیح به رشتهٔ اعشاری با `scale` رقم. */
export function fromUnits(units: bigint, scale = 4): string {
  const negative = units < 0n;
  const s = (negative ? -units : units).toString().padStart(scale + 1, '0');
  const out = `${s.slice(0, s.length - scale)}.${s.slice(s.length - scale)}`;
  return negative ? `-${out}` : out;
}

/**
 * جمعِ سهم‌های «یک واریز برای چند پروژه» با مبلغِ کل می‌خواند؟ (رواداریِ ۰٫۰۱)
 * ⚠️ با واحدهای صحیح، نه float — جمعِ ۰٫۱+۰٫۲ نباید سهمِ درست را رد کند.
 */
export function splitSumMatches(parts: readonly string[], total: string, tolerance = '0.01'): boolean {
  const sum = parts.reduce((s, p) => s + toUnits(p), 0n);
  const diff = sum - toUnits(total);
  return (diff < 0n ? -diff : diff) <= toUnits(tolerance);
}

/** مانده = افتتاحیه + واریزها − برداشت‌ها، دقیق و با چهار رقم. */
export function balanceOf(opening: string | number, totalIn: string | number, totalOut: string | number): string {
  return fromUnits(toUnits(opening) + toUnits(totalIn) - toUnits(totalOut));
}

/**
 * ویرایشِ یک لِگِ انتقال به‌تنهایی: مبلغ، تاریخ، ارز یا جهت عوض شده؟
 * ⚠️ لِگِ دیگر با آن هم‌گام نمی‌شود و دو حساب از هم جدا می‌شدند؛ شرح و دسته و
 * رسید آزادند.
 */
export function transferLegEditBlocked(
  before: { amount: string; entryDate: string; currencyId: number | null; direction: string },
  input: { amount: string; entryDate: string; currencyId: number | null; direction: string },
): boolean {
  return toUnits(before.amount) !== toUnits(input.amount)
    || before.entryDate !== input.entryDate
    || before.currencyId !== input.currencyId
    || before.direction !== input.direction;
}

/**
 * قسطِ کارکرد پس از ویرایشِ ردیفِ دفترش، به ارزِ خودِ کارکرد.
 * «از طلب کم شود» به ارزِ کارکرد اولویت دارد؛ بعد مبلغِ خودِ ردیف اگر هم‌ارز
 * است؛ وگرنه null (مبلغِ قسط دست نمی‌خورد — تبدیلِ حدسی نمی‌سازیم).
 */
export function installmentFromEntry(
  entry: { amount: string; currencyId: number | null; amountSettled: string | null; settledCurrencyId: number | null },
  unitCurrencyId: number | null,
): string | null {
  if (unitCurrencyId === null) return null;
  const settled = entry.amountSettled?.trim() ?? '';
  if (settled !== '' && entry.settledCurrencyId === unitCurrencyId) return settled;
  if (settled === '' && entry.currencyId === unitCurrencyId) return entry.amount;
  return null;
}

/**
 * «بازمحاسبهٔ یورو» این ردیف را بازنویسی کند؟ فقط ردیف‌های **بعد از قفل** —
 * دورهٔ بسته منجمد است و گزارشِ بسته‌شده نباید زیرِ پایش عوض شود — و ردیفی که
 * یورویش صفر/خالی مانده (روزِ ثبت نرخ نبود). ⚠️ پیش از این همه‌چیز بازنویسی می‌شد.
 */
export function eurRecomputable(entryDate: string | null, amountEur: string | null, lockDate: string | null): boolean {
  if (amountEur === null || Number(amountEur) === 0) return true;
  if (!lockDate) return true;
  if (!entryDate) return false;
  return entryDate.slice(0, 10) > lockDate.slice(0, 10);
}
