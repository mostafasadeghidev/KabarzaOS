/**
 * پول و ارز — پیاده‌سازیِ قواعدِ docs/rules/MONEY.md
 *
 * G2: پول به‌صورتِ رشتهٔ decimal نگه داشته می‌شود، نه number.
 * جمع و ضربِ اعشاریِ JS روی پول ممنوع است.
 */

export type Money = string;

export interface Currency {
  id: number;
  code: string;
  symbol: string;
  /** R-MONEY-02 — تعدادِ اعشار از خودِ ارز می‌آید (تومان = ۰). */
  decimals: number;
}

/**
 * تبدیلِ امنِ رشته به عددِ صحیحِ ریز-واحد.
 * ⚠️ رقم‌های اضافه **گرد** می‌شوند (half-up)، نه بریده — هم‌رفتار با نسخهٔ قبلی.
 * بریدن یعنی ۹۹.۹۹۹ می‌شود ۹۹.۹۹ و در جمعِ پول انحراف می‌سازد.
 */
export function toUnits(value: Money, decimals: number): bigint {
  const negative = value.trim().startsWith('-');
  const clean = value.trim().replace(/^[+-]/, '');
  const [intPart = '0', fracRaw = ''] = clean.split('.');
  const padded = fracRaw + '0'.repeat(decimals + 1);
  const kept = padded.slice(0, decimals);
  const nextDigit = padded.charAt(decimals);
  let units = BigInt((intPart || '0') + (decimals > 0 ? kept : ''));
  if (nextDigit >= '5') units += 1n; // گردکردنِ half-up
  return negative ? -units : units;
}

export function fromUnits(units: bigint, decimals: number): Money {
  const negative = units < 0n;
  const abs = (negative ? -units : units).toString().padStart(decimals + 1, '0');
  const intPart = abs.slice(0, abs.length - decimals) || '0';
  const frac = decimals > 0 ? '.' + abs.slice(abs.length - decimals) : '';
  return (negative ? '-' : '') + intPart + frac;
}

/**
 * R-MONEY-01 — جداکننده‌ها هاردکد هستند، نه از locale.
 * بعضی localeها هزارگان و اعشار را یکسان می‌کنند و «12,365,00» تولید می‌شود
 * که قابلِ تفسیرِ اشتباه است. این یک باگِ واقعی در نسخهٔ قبلی بود.
 *
 * R-MONEY-03 — نمادِ بیش از ۲ کاراکتر بعد از عدد؛ تک‌نمادی قبل از عدد.
 */
export function format(amount: Money, currency?: Currency): string {
  const decimals = currency?.decimals ?? 2;
  const units = toUnits(amount, decimals);
  const plain = fromUnits(units, decimals);
  const negative = plain.startsWith('-');
  const [intPart = '0', frac] = plain.replace('-', '').split('.');

  // هزارگان همیشه «,» و اعشار همیشه «.» — مستقل از زبانِ سایت.
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const number = (negative ? '-' : '') + grouped + (frac ? '.' + frac : '');

  const symbol = currency?.symbol ?? '';
  if (symbol === '') return number;
  return [...symbol].length > 2 ? `${number} ${symbol}` : `${symbol} ${number}`;
}

/**
 * R-MONEY-02 — تعدادِ اعشارِ هر ارز، با کدِ ارز (۲.۳۰.۲).
 *
 * بیشترِ صفحه‌ها مبلغ را با `format(x)` و کدِ ارز را جدا کنارش می‌نویسند؛
 * `format` بی‌ارز همیشه ۲ رقم می‌داد و تنظیمِ «تعداد اعشار» (تومان = ۰) هیچ‌جا
 * اثر نداشت. فهرست یک بار در قابِ برنامه ثبت می‌شود (سرور و مرورگر) و
 * `formatIn` از روی کد می‌خواند. ارزِ ناشناخته = ۲ رقم، مثلِ قبل.
 */
const DECIMALS_BY_CODE = new Map<string, number>();

export function registerCurrencyDecimals(list: ReadonlyArray<{ code: string; decimals: number }>): void {
  DECIMALS_BY_CODE.clear();
  for (const c of list) DECIMALS_BY_CODE.set(c.code.toUpperCase(), c.decimals);
}

export function decimalsOf(code: string | null | undefined): number {
  const key = code?.toUpperCase();
  return key && DECIMALS_BY_CODE.has(key) ? DECIMALS_BY_CODE.get(key)! : 2;
}

/** مبلغ با اعشارِ ارزِ خودش، بی‌نماد — کد را صفحه کنارش می‌نویسد. */
export function formatIn(amount: Money, code: string | null | undefined): string {
  return format(amount, { id: 0, code: code ?? '', symbol: '', decimals: decimalsOf(code) });
}

/**
 * R-MONEY-04 — مقدارِ ورودیِ فرم صفرهای انتهایی ندارد؛ صفر → رشتهٔ خالی
 * (تا placeholder دیده شود).
 */
export function inputValue(stored: Money | null | undefined): string {
  if (stored === null || stored === undefined || stored === '') return '';
  // ⚠️ صفرِ انتهایی فقط بعد از ممیز — پیش از این «100» به «1» تبدیل می‌شد.
  const trimmed = stored.includes('.') ? stored.replace(/0+$/, '').replace(/\.$/, '') : stored;
  const normalized = trimmed === '' || trimmed === '-' ? '0' : trimmed;
  if (toUnits(normalized, 4) === 0n) return '';
  return normalized;
}

/**
 * R-MONEY-09 — دقیقه به «ساعت/دقیقه». ساعتِ صفر نمایش داده نمی‌شود.
 * برچسب‌ها بیرون از دامنه ترجمه می‌شوند.
 */
export function splitMinutes(minutes: number): { hours: number; minutes: number } {
  const total = Math.trunc(minutes);
  return { hours: Math.trunc(total / 60), minutes: total % 60 };
}
