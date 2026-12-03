import 'server-only';
import { cache } from 'react';
import { eq, inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { db } from '@/db/client';
import { users } from '@/db/schema';
import { getSystemConfig } from '@/server/settings/system-service';
import { isValidZone, localNow, resolveZone, todayIn, type LocalNow } from '@/domain/time/local';

/**
 * «امروز» و «اکنون» ِ یک کاربر — تنها راهِ سمتِ سرور (ممیزیِ ۲۰۲۶-۱۲).
 *
 * قاعده: منطقهٔ شخصیِ کاربر (`users.timezone`) ← منطقهٔ سامانه ← UTC؛ همان قاعدهٔ ثبتِ ساعت
 * (`logZoneFor`) و ریشهٔ برنامه (`app/layout.tsx`) که منطقهٔ کلاینت را می‌دهد، تا «امروز» ِ
 * سرور و مرورگر یکی باشد.
 */

/** منطقهٔ سامانه — یک بار در هر درخواست. */
export const systemZone = cache(async (): Promise<string> =>
  resolveZone(null, (await getSystemConfig()).timezone));

const userZone = cache(async (userId: number): Promise<string> => {
  const [row] = await db.select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  return resolveZone(row?.tz, await systemZone());
});

/** منطقهٔ مؤثرِ کاربر (شناسه یا Actor). */
export async function zoneFor(who: { id: number } | number): Promise<string> {
  return userZone(typeof who === 'number' ? who : who.id);
}

/** منطقهٔ مؤثرِ چند نفر — یک کوئری؛ کلید = شناسه. */
export async function zonesFor(ids: readonly number[]): Promise<Map<number, string>> {
  const system = await systemZone();
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: users.id, tz: users.timezone }).from(users).where(inArray(users.id, [...ids]));
  const out = new Map<number, string>(ids.map((id) => [id, system]));
  for (const r of rows) out.set(r.id, resolveZone(r.tz, system));
  return out;
}

/** «امروز» ِ کاربر — `YYYY-MM-DD`. */
export async function todayFor(who: { id: number } | number, now = new Date()): Promise<string> {
  return todayIn(now, await zoneFor(who));
}

/** تاریخ/ساعت/روزِ هفتهٔ محلیِ کاربر. */
export async function localNowFor(who: { id: number } | number, now = new Date()): Promise<LocalNow> {
  return localNow(now, await zoneFor(who));
}

/** «امروز» ِ برنامه (منطقهٔ سامانه) — برای کارهای روزانهٔ زمان‌بند و داده‌های مشترک. */
export async function systemToday(now = new Date()): Promise<string> {
  return todayIn(now, await systemZone());
}

/**
 * تاریخِ محلیِ یک ستونِ timestamptz در SQL — `(col at time zone 'Asia/Tehran')::date`.
 *
 * ⚠️ `col::date` در منطقهٔ نشستِ پایگاه‌داده (UTC) بریده می‌شود؛ کاری که ساعتِ ۱ ِ بامدادِ تهران
 * انجام شد روی «دیروز» می‌نشست. منطقه به شکلِ متنِ ثابت (نه پارامتر) می‌آید تا همان عبارت در
 * `select` و `group by` یکی باشد؛ فقط نامِ IANA ِ معتبر با نویسه‌های امن پذیرفته می‌شود.
 */
export function localDateSql(column: AnyColumn | SQL, zone: string): SQL<string> {
  const safe = isValidZone(zone) && /^[A-Za-z0-9_+\-/]+$/.test(zone) ? zone : 'UTC';
  return sql<string>`(${column} at time zone '${sql.raw(safe)}')::date`;
}
