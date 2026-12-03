/**
 * نرخِ ارز و تبدیل — پیاده‌سازیِ قواعدِ docs/rules/MONEY.md
 *
 * ⚠️ مهم‌ترین تفاوت با نسخهٔ قبلی: R-MONEY-06.
 * نسخهٔ قبلی وقتی نرخی پیدا نمی‌کرد **۱ برمی‌گرداند** — یعنی ۱۰۰ یورو و ۱۰۰ تومان
 * مساوی نمایش داده می‌شدند. اینجا `null` برمی‌گردانیم تا فراخوان مجبور به
 * تصمیم‌گیری شود و هیچ رقمِ گمراه‌کننده‌ای بی‌صدا تولید نشود.
 */

export type Rate = string;

export interface RateRow {
  fromCurrencyId: number;
  toCurrencyId: number;
  rate: Rate;
  effectiveDate: string;
}

/** منبعِ نرخ — دامنه به دیتابیس وابسته نیست، فقط به این قرارداد. */
export interface RateSource {
  /** جدیدترین نرخِ ثبت‌شده برای یک جفت، یا null. */
  find(from: number, to: number): RateRow | null;
}

/**
 * عادی‌سازیِ رشتهٔ عددی به اعشارِ ساده — `String(float)` گاهی نمایی می‌دهد
 * (مثلاً `String(10.1+20.2-30.3)` = «3.552713678800501e-15») و `BigInt` آن را
 * نمی‌خواند. اینجا توان با جابه‌جاییِ ممیز روی خودِ رشته اعمال می‌شود (بی‌خطای شناور).
 * علامتِ «+» حذف می‌شود؛ ورودیِ نامعتبر خطا می‌دهد.
 */
export function toPlainDecimal(value: string | number): string {
  let s = String(value).trim();
  if (s === '') return '0';
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) throw new Error(`invalid decimal: ${s}`);
  const sign = m[1] === '-' ? '-' : '';
  let int = m[2] ?? '';
  let frac = m[3] ?? '';
  const exp = m[4] ? Number(m[4]) : 0;
  if (exp > 0) {
    // ممیز را exp رقم به راست ببر
    frac = frac.padEnd(exp, '0');
    int += frac.slice(0, exp);
    frac = frac.slice(exp);
  } else if (exp < 0) {
    // ممیز را |exp| رقم به چپ ببر
    const k = -exp;
    int = int.padStart(k, '0');
    frac = int.slice(int.length - k) + frac;
    int = int.slice(0, int.length - k);
  }
  int = int.replace(/^0+/, '') || '0';
  frac = frac.replace(/0+$/, '');
  s = frac ? `${int}.${frac}` : int;
  return s === '0' ? '0' : `${sign}${s}`;
}

/**
 * عددِ شناور را با دقتِ ثابت گرد و به رشتهٔ اعشارِ ساده تبدیل می‌کند — برای
 * صدازننده‌هایی که حاصلِ جمعِ float را به `convert` می‌دهند. باقی‌ماندهٔ ناچیزِ
 * شناور (مثلِ ‎5.68e-14) این‌طور صفر می‌شود.
 */
export function decimalString(n: number, places = 6): string {
  if (!Number.isFinite(n)) return '0';
  return toPlainDecimal(n.toFixed(places));
}

/** تقسیمِ دقیقِ decimal با رشته (بدونِ خطای شناور). */
function divide(numerator: string, denominator: string, precision = 12): string {
  numerator = toPlainDecimal(numerator);
  denominator = toPlainDecimal(denominator);
  // علامت جدا حساب می‌شود تا padStart روی عددِ منفی خراب نشود
  const negative = numerator.startsWith('-') !== denominator.startsWith('-');
  numerator = numerator.replace('-', '');
  denominator = denominator.replace('-', '');
  const scale = 10n ** BigInt(precision);
  const [ni = '0', nf = ''] = numerator.split('.');
  const [di = '0', df = ''] = denominator.split('.');
  const nFrac = nf.length;
  const dFrac = df.length;
  const n = BigInt(ni + nf);
  const d = BigInt(di + df);
  if (d === 0n) throw new Error('division by zero rate');
  // تراز کردنِ مقیاسِ اعشار دو طرف
  const adjust = 10n ** BigInt(Math.max(0, dFrac - nFrac));
  const adjustD = 10n ** BigInt(Math.max(0, nFrac - dFrac));
  const q = (n * adjust * scale) / (d * adjustD);
  const s = q.toString().padStart(precision + 1, '0');
  const int = s.slice(0, s.length - precision) || '0';
  const frac = s.slice(s.length - precision).replace(/0+$/, '');
  const out = frac ? `${int}.${frac}` : int;
  return negative && q !== 0n ? `-${out}` : out;
}

/** ضربِ دقیقِ decimal. */
function multiply(a: string, b: string): string {
  a = toPlainDecimal(a);
  b = toPlainDecimal(b);
  const [ai = '0', af = ''] = a.replace('-', '').split('.');
  const [bi = '0', bf = ''] = b.replace('-', '').split('.');
  const negative = a.trim().startsWith('-') !== b.trim().startsWith('-');
  const product = BigInt(ai + af) * BigInt(bi + bf);
  const decimals = af.length + bf.length;
  const s = product.toString().padStart(decimals + 1, '0');
  const int = s.slice(0, s.length - decimals) || '0';
  const frac = decimals > 0 ? s.slice(s.length - decimals) : '';
  const out = frac ? `${int}.${frac}` : int;
  return negative && product !== 0n ? `-${out}` : out;
}

/**
 * R-MONEY-05 — ترتیبِ یافتنِ نرخ: مستقیم، بعد معکوس.
 * R-MONEY-07 — ارزِ یکسان همیشه نرخِ ۱.
 * R-MONEY-06 — اگر هیچ‌کدام نبود: **null**، نه ۱.
 */
export function findRate(source: RateSource, from: number, to: number): Rate | null {
  if (!from || !to) return null;
  if (from === to) return '1';

  const direct = source.find(from, to);
  if (direct) return direct.rate;

  const inverse = source.find(to, from);
  if (inverse && inverse.rate !== '0') return divide('1', inverse.rate);

  return null; // ← تفاوتِ کلیدی با نسخهٔ قبلی
}

/** R-MONEY-06 — آیا نرخِ واقعی وجود دارد؟ (برای نمایشِ «—» به‌جای رقمِ گمراه‌کننده) */
export function hasRate(source: RateSource, from: number, to: number): boolean {
  return findRate(source, from, to) !== null;
}

/**
 * تبدیلِ مبلغ. اگر نرخ نباشد `null` برمی‌گردد — فراخوان باید تصمیم بگیرد
 * («—» نشان بده یا خطا بده)، نه اینکه رقمِ اشتباه منتشر شود.
 */
export function convert(
  source: RateSource,
  amount: string,
  from: number,
  to: number,
): string | null {
  const rate = findRate(source, from, to);
  if (rate === null) return null;
  if (rate === '1') return amount;
  return multiply(amount, rate);
}

/**
 * R-LEDGER-03 — نرخِ واقعیِ یک تراکنش از مبلغِ واقعیِ رسیده محاسبه می‌شود،
 * نه از نرخِ بازار: rate = amountAccount / amount.
 * کارمزد و مالیاتِ انتقال این‌طور به‌صورتِ طبیعی ثبت می‌شود.
 */
export function effectiveRate(amount: string, amountAccount: string): Rate {
  if (amount === '0' || amount === '') return '1';
  return divide(amountAccount, amount);
}

/** نمایشِ نرخ بدونِ صفرهای دنباله — پورتِ `rtrim(rtrim($r, '0'), '.')` ِ افزونه. */
export function trimRate(rate: string): string {
  if (!rate.includes('.')) return rate;
  const trimmed = rate.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed === '' || trimmed === '-' ? '0' : trimmed;
}

/**
 * نمایشِ نرخ (۲.۳۰.۲) — فقط برای چشم؛ نرخ با دقتِ کامل ذخیره و محاسبه می‌شود.
 * نرخِ بزرگ (۱۰۰ و بیشتر، مثلِ تومان به یورو) دو رقم اعشار، نرخِ ۱ تا ۱۰۰ چهار
 * رقم، نرخِ کوچک‌تر از ۱ شش رقم؛ صفرهای انتهایی حذف و هزارگان با «,».
 * پیش از این «40650.406504» خام و بی‌جداکننده نشان داده می‌شد.
 */
export function displayRate(rate: string): string {
  const n = Number(rate);
  if (!Number.isFinite(n)) return rate;
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
  const fixed = trimRate(n.toFixed(digits));
  const [int = '0', frac] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${grouped}.${frac}` : grouped;
}

export const __internal = { divide, multiply };
