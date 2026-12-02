/**
 * پرداختِ دوره‌ای (۳.۲۱.۰) — قراردادِ ماهانه/سه‌ماهه/سالانه با کارفرما.
 *
 * هر دوره یک «حداقل» دارد (`amount`) و اگر واحد و نرخ تعیین شده باشد،
 * کارکردهای همان دوره (ساعت، جلسه، صفحه، …) هم حساب می‌شوند. مبلغِ دوره
 * **بیشترینِ** این دوست: کارکردِ کمتر از حداقل همان حداقل را می‌دهد.
 *
 * ⚠️ قیمتِ پروژه برای پروژهٔ دوره‌ای **مشتق** است: جمعِ مبلغِ دوره‌هایی که
 * تا امروز شروع شده‌اند. همین جمع در ستونِ `projects.price` نوشته می‌شود تا
 * فهرستِ پروژه‌ها، داشبورد، گزارش‌ها و فاکتور بی‌هیچ تغییری درست بمانند.
 *
 * این ماژول خالص است (بی پایگاه‌داده) تا قواعدِ تاریخ و پول آزموده شوند.
 */

export const BILLING_INTERVALS = ['month', 'quarter', 'year'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export const BILLING_INTERVAL_LABELS: Record<BillingInterval, string> = {
  month: 'ماهانه',
  quarter: 'سه‌ماهه',
  year: 'سالانه',
};

const MONTHS_OF: Record<BillingInterval, number> = { month: 1, quarter: 3, year: 12 };

export interface BillingConfig {
  /** حداقلِ هر دوره — صفر یعنی فقط کارکرد حساب می‌شود. */
  amount: string;
  interval: BillingInterval;
  /** تاریخِ شروعِ قرارداد (YYYY-MM-DD). */
  start: string;
  /** آخرین روزِ قرارداد (شامل)؛ خالی = بی‌پایان. */
  end: string | null;
  /** نامِ واحد، مثلاً «ساعت» یا «جلسه» — خالی یعنی کارکرد ندارد. */
  unitName: string;
  /** نرخِ هر واحد. */
  unitRate: string;
}

export interface BillingItem {
  id: number;
  date: string;
  quantity: string;
  amount: string;
}

export interface BillingPeriod {
  /** روزِ اولِ دوره (شامل). */
  start: string;
  /** روزِ آخرِ دوره (شامل). */
  end: string;
  /** حداقلِ دوره. */
  base: number;
  /** جمعِ کارکردهای دوره. */
  usage: number;
  /** جمعِ تعدادِ واحدها. */
  quantity: number;
  itemCount: number;
  /** مبلغِ دوره = بیشترینِ حداقل و کارکرد. */
  charge: number;
  /** پرداختیِ کارفرما که به این دوره خورده (قدیمی‌ترین اول). */
  paid: number;
  remaining: number;
  /** دوره هنوز تمام نشده (امروز داخلِ آن است). */
  current: boolean;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(v: string): boolean {
  if (!ISO.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function parts(iso: string): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
}

function iso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function daysIn(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * `n` ماه بعد از تاریخِ شروع — با **روزِ شروعِ اصلی**، نه روزِ دورهٔ قبلی.
 *
 * ⚠️ قراردادِ ۳۱ ژانویه: فوریه ۲۸ (یا ۲۹) است و مارس دوباره ۳۱. اگر از دورهٔ
 * قبلی جلو می‌رفتیم، بعد از فوریه همهٔ ماه‌ها روی ۲۸ می‌ماندند.
 */
export function addMonths(start: string, n: number): string {
  const [y, m, d] = parts(start);
  const total = (m - 1) + n;
  const ny = y + Math.floor(total / 12);
  const nm = (((total % 12) + 12) % 12) + 1;
  return iso(ny, nm, Math.min(d, daysIn(ny, nm)));
}

function dayBefore(v: string): string {
  const d = new Date(`${v}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** سقفِ دوره‌ها — قراردادِ ماهانه‌ای که از سالِ ۱۹۰۰ شروع شده حلقهٔ بی‌پایان نسازد. */
const MAX_PERIODS = 600;

/**
 * دوره‌هایی که تا `today` **شروع شده‌اند** — دورهٔ جاری هم شامل است، چون
 * حداقلِ آن از روزِ اولش بدهی است.
 */
export function periodRanges(cfg: Pick<BillingConfig, 'interval' | 'start' | 'end'>, today: string) {
  const out: Array<{ start: string; end: string }> = [];
  if (!isIsoDate(cfg.start)) return out;
  const step = MONTHS_OF[cfg.interval] ?? 1;
  const stop = cfg.end && isIsoDate(cfg.end) && cfg.end < today ? cfg.end : today;
  for (let i = 0; i < MAX_PERIODS; i++) {
    const start = addMonths(cfg.start, i * step);
    if (start > stop) break;
    let end = dayBefore(addMonths(cfg.start, (i + 1) * step));
    // دورهٔ آخرِ قراردادِ پایان‌دار تا روزِ پایان است، نه تا تهِ بازه.
    if (cfg.end && isIsoDate(cfg.end) && end > cfg.end) end = cfg.end;
    out.push({ start, end });
  }
  return out;
}

function cents(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * مبلغِ کارکرد — تعداد × نرخ، مگر مبلغِ دستی داده شده باشد.
 * ⚠️ دو رقمِ اعشار: ۰٫۱ × ۳ نباید ۰٫۳۰۰۰۰۰۰۰۰۰۰۰۰۰۰۴ ذخیره شود.
 */
export function itemAmount(quantity: string, unitRate: string, manual?: string | null): string {
  if (manual !== undefined && manual !== null && manual.trim() !== '') return cents(Number(manual)).toFixed(2);
  return cents(Number(quantity) * Number(unitRate)).toFixed(2);
}

/**
 * دوره‌ها با مبلغ و پرداخت.
 *
 * `paidTotal` جمعِ دریافتی‌های کارفرما به ارزِ پروژه است؛ قدیمی‌ترین دورهٔ
 * پرداخت‌نشده اول پر می‌شود. اضافه‌اش «بستانکاری» است و جدا برمی‌گردد.
 */
export function billPeriods(cfg: BillingConfig, items: BillingItem[], today: string, paidTotal = 0) {
  const base = Math.max(0, Number(cfg.amount) || 0);
  let pool = Math.max(0, paidTotal);
  const periods: BillingPeriod[] = periodRanges(cfg, today).map((r) => {
    const inside = items.filter((it) => it.date >= r.start && it.date <= r.end);
    const usage = cents(inside.reduce((s, it) => s + Number(it.amount), 0));
    const quantity = inside.reduce((s, it) => s + Number(it.quantity), 0);
    const charge = cents(Math.max(base, usage));
    const paid = cents(Math.min(pool, charge));
    pool = cents(pool - paid);
    return {
      start: r.start,
      end: r.end,
      base,
      usage,
      quantity: Math.round(quantity * 100) / 100,
      itemCount: inside.length,
      charge,
      paid,
      remaining: cents(charge - paid),
      current: today >= r.start && today <= r.end,
    };
  });
  const total = cents(periods.reduce((s, p) => s + p.charge, 0));
  return { periods, total, credit: pool };
}

/**
 * پیام‌های خطای قرارداد — کلیدِ ترجمه‌اند و در توستِ فرم با `t()` نشان داده می‌شوند.
 * ⚠️ نگاشتِ ثابت تا استخراج‌گرِ کلیدها ببیندشان؛ `new BillingError('…')` ِ خام دیده نمی‌شد.
 */
export const BILLING_ERRORS = {
  amount: 'مبلغِ هر دوره نامعتبر است.',
  rate: 'نرخِ هر واحد نامعتبر است.',
  interval: 'دورهٔ پرداخت نامعتبر است.',
  start: 'تاریخِ شروعِ قرارداد را وارد کنید.',
  end: 'تاریخِ پایان نامعتبر است.',
  endBeforeStart: 'تاریخِ پایان پیش از شروع است.',
  unitName: 'نامِ واحد خیلی بلند است.',
  empty: 'دست‌کم مبلغِ هر دوره یا نرخِ هر واحد را وارد کنید.',
  off: 'پرداختِ دوره‌ای برای این پروژه روشن نیست.',
  quantity: 'تعداد نامعتبر است.',
  itemAmount: 'مبلغ نامعتبر است.',
  noRate: 'نرخِ واحد صفر است؛ مبلغ را دستی وارد کنید.',
  description: 'توضیح خیلی بلند است (حداکثر ۵۰۰ نویسه).',
  itemMissing: 'کارکرد پیدا نشد.',
  date: 'تاریخ نامعتبر است.',
  itemBeforeStart: 'تاریخِ کارکرد پیش از شروعِ قرارداد است.',
  itemAfterEnd: 'تاریخِ کارکرد پس از پایانِ قرارداد است.',
} as const;

/** کارکرد باید داخلِ قرارداد باشد — پیش از شروع یا پس از پایان، به هیچ دوره‌ای نمی‌خورد. */
export function itemDateError(cfg: Pick<BillingConfig, 'start' | 'end'>, date: string): string | null {
  if (!isIsoDate(date)) return BILLING_ERRORS.date;
  if (date < cfg.start) return BILLING_ERRORS.itemBeforeStart;
  if (cfg.end && date > cfg.end) return BILLING_ERRORS.itemAfterEnd;
  return null;
}
