/**
 * «امروز» و «اکنون» در منطقهٔ زمانیِ درست — قواعدِ خالص (ممیزیِ ۲۰۲۶-۱۲).
 *
 * ⚠️ چرا: سرور روی UTC است. هر `toISOString().slice(0, 10)`، `getDay()` یا `getHours()`
 * روی سرور یعنی «امروز» و «ساعت» ِ گرینویچ؛ در تهران از نیمه‌شب تا ۳:۳۰ صبح «امروز» هنوز
 * «دیروز» بود: ددلاینِ امروز «گذشته» دیده می‌شد، مرخصیِ امروز دیده نمی‌شد و «در دسترسِ الان»
 * با ساعتِ اشتباه سنجیده می‌شد. هر محاسبهٔ روز/ساعت باید از این‌جا رد شود.
 */
import { localParts } from '@/domain/scheduler/tick';

/** آیا مرورگر/Node این منطقه را می‌شناسد؟ */
export function isValidZone(zone: string | null | undefined): zone is string {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * منطقهٔ مؤثر: منطقهٔ شخصیِ کاربر ← منطقهٔ سامانه ← UTC.
 * ⚠️ منطقهٔ نامعتبر نادیده گرفته می‌شود (به بعدی می‌افتد) نه اینکه استثنا بیندازد.
 */
export function resolveZone(userZone: string | null | undefined, systemZone: string | null | undefined): string {
  if (isValidZone(userZone)) return userZone;
  if (isValidZone(systemZone)) return systemZone;
  return 'UTC';
}

export interface LocalNow {
  /** `YYYY-MM-DD` ِ محلی. */
  date: string;
  hour: number;
  minute: number;
  /** `HH:MM` ِ ۲۴ ساعته. */
  time: string;
  /** روزِ هفتهٔ ایرانی: ۰ = شنبه … ۶ = جمعه. */
  weekday: number;
}

/** تاریخ، ساعت و روزِ هفتهٔ محلی در یک منطقه. */
export function localNow(now: Date, zone: string): LocalNow {
  const p = localParts(now, zone);
  const jsDay = new Date(`${p.date}T12:00:00Z`).getUTCDay(); // 0=یکشنبه
  return {
    date: p.date,
    hour: p.hour,
    minute: p.minute,
    time: `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`,
    weekday: (jsDay + 1) % 7,
  };
}

/** فقط تاریخِ محلی. */
export function todayIn(now: Date, zone: string): string {
  return localParts(now, zone).date;
}

/** جابه‌جاییِ یک تاریخِ تقویمیِ `YYYY-MM-DD` به‌اندازهٔ چند روز (منفی = عقب). */
export function addDays(date: string, days: number): string {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}
