/**
 * تایمرِ کار و ثبتِ ساعت — قواعدِ خالص.
 *
 * منبع: `Support\Timelogs` (بخشِ تایمر) + `Frontend\Timer_Absence_Handlers`.
 *
 * ⚠️ تایمر **سمتِ سرور** است: فقط لحظهٔ شروع ذخیره می‌شود و مدت هنگامِ توقف
 * محاسبه می‌گردد. پس بستنِ تبِ مرورگر هیچ چیزی را از بین نمی‌برد — همان
 * تصمیمِ نسخهٔ قبلی، و دلیلش هم همین است.
 */

/** ⚠️ بیش از ۵ ساعت یعنی «یادش رفته متوقف کند» — خودکار ثبت نمی‌شود. */
export const CAP_MINUTES = 300;

/** پنجرهٔ ویرایش/حذفِ یک ثبت، از لحظهٔ ساخته‌شدنش. */
export const EDIT_WINDOW_DAYS = 14;

export interface RunningTimer {
  projectId: number | null;
  startedAt: Date;
}

export interface PendingTimer {
  projectId: number | null;
  minutes: number;
  logDate: string;
}

/** دقیقه‌های سپری‌شده از یک لحظه تا اکنون — هرگز منفی. */
export function elapsedMinutes(startedAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 60000));
}

export type StopOutcome =
  | { action: 'log'; minutes: number; projectId: number | null; logDate: string }
  | { action: 'park'; minutes: number; projectId: number | null; logDate: string };

/**
 * تصمیمِ توقفِ تایمر.
 *
 * ⚠️ زیرِ سقف ثبت می‌شود؛ بالای سقف **هیچ چیز ذخیره نمی‌شود** و به‌جایش
 * «پارک» می‌شود تا کاربر تأیید یا اصلاح کند. ثبتِ خودکارِ ۹ ساعت روی حقوقِ
 * کسی می‌نشیند که واقعاً ۹ ساعت کار نکرده.
 */
export function planStop(timer: RunningTimer, now: Date, timeZone?: string): StopOutcome {
  const minutes = elapsedMinutes(timer.startedAt, now);
  const logDate = toDateString(timer.startedAt, timeZone);
  const base = { minutes, projectId: timer.projectId, logDate };
  return minutes > CAP_MINUTES ? { action: 'park', ...base } : { action: 'log', ...base };
}

/**
 * ازسرگیریِ تایمرِ پارک‌شده: لحظهٔ شروع را به عقب می‌بریم تا زمانِ شمرده‌شده
 * از دست نرود.
 */
export function resumeStartedAt(pending: PendingTimer, now: Date): Date {
  return new Date(now.getTime() - pending.minutes * 60_000);
}

/**
 * تاریخِ یک لحظه به شکلِ `YYYY-MM-DD` — به منطقهٔ زمانیِ **سامانه** اگر داده شود.
 *
 * ⚠️ بی `timeZone` همان ساعتِ پردازه است که روی سرور (داکر) UTC است: در تهران از ۰۰:۰۰
 * تا ۰۳:۳۰ تایمر و «ثبتِ دستی» روزِ **قبل** را می‌گرفتند، در حالی که ربات و MCP امروز را —
 * دو ردیفِ جدا برای یک کار (۳.۲۵.۰).
 */
export function toDateString(at: Date, timeZone?: string): string {
  if (timeZone) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    } catch {
      // منطقهٔ نامعتبر در تنظیمات — به ساعتِ پردازه برمی‌گردیم، نه خطا.
    }
  }
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, '0');
  const d = String(at.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * ادغامِ توضیحات هنگامِ افزودن به ثبتِ موجودِ همان روز/پروژه.
 *
 * ⚠️ ثبت‌های یک روز و یک پروژه **یک ردیف** می‌مانند (تایمرِ دوباره، یا دستی +
 * تایمر). وگرنه «چقدر روی پروژهٔ X امروز» به چند ردیفِ تکه‌تکه تبدیل می‌شود.
 */
export function mergeDescriptions(existing: string, added: string): string {
  const a = existing.trim();
  const b = added.trim();
  if (!b) return a;
  return a ? `${a} · ${b}` : b;
}

/** سقفِ یک ثبت و جمعِ یک روز روی یک پروژه — بیش از ۲۴ ساعت در یک روز ممکن نیست (۳.۲۵.۰). */
export const DAY_MINUTES = 24 * 60;

/**
 * خطای ورودیِ ثبت — `null` یعنی درست است.
 * ⚠️ `NaN` از گاردِ `minutes <= 0` رد می‌شد (`NaN <= 0` نادرست است) و ۹۹۹ ساعت پذیرفته می‌شد؛
 * تاریخ هم هیچ سنجشی نداشت (آینده، خالی).
 */
export function logInputError(minutes: number, logDate: string, today: string): 'minutes' | 'too_long' | 'date' | 'future' | null {
  if (!Number.isInteger(minutes) || minutes <= 0) return 'minutes';
  if (minutes > DAY_MINUTES) return 'too_long';
  // ⚠️ رفت‌وبرگشت، نه `Date.parse`: «۲۰۲۶-۰۲-۳۰» را می‌پذیرد و به مارس می‌برد.
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(logDate) ? new Date(`${logDate}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== logDate) return 'date';
  if (logDate > today) return 'future';
  return null;
}

/** آیا این ثبت هنوز در پنجرهٔ ویرایش است؟ */
export function isEditable(createdAt: Date, now: Date): boolean {
  const cutoff = now.getTime() - EDIT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return createdAt.getTime() >= cutoff;
}

/** ساعت:دقیقه — همان قالبِ `Money::format_minutes()`. */
export function hoursLabel(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * دقیقه از ساعت و دقیقهٔ واردشده.
 * ⚠️ مقدارِ منفی صفر می‌شود؛ فرمِ دستکاری‌شده نباید ساعتِ کاری کم کند.
 */
export function minutesFrom(hours: number, minutes: number): number {
  // ⚠️ ورودیِ غیرعددی صفر است، نه `NaN` که از همهٔ مقایسه‌ها رد می‌شد.
  const h = Number.isFinite(hours) ? Math.trunc(hours) : 0;
  const m = Number.isFinite(minutes) ? Math.trunc(minutes) : 0;
  return Math.max(0, h * 60 + m);
}
