import { lt, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { telegramSeen } from '@/db/schema';

/**
 * «این را قبلاً دیده‌ایم» با عمرِ کوتاه، در پایگاه‌داده (۳.۲۷.۰، ممیزیِ ربات).
 *
 * دو کاربرد:
 * - `update:<id>` — تکراری‌گیریِ به‌روزرسانی‌های تلگرام. پیش از این فقط در حافظه بود؛
 *   با هر راه‌اندازیِ دوباره یا دو نمونهٔ هم‌زمانِ برنامه، یک دکمهٔ «بله» دو بار اجرا می‌شد.
 * - `webapp:<hash>` — رشتهٔ امضاشدهٔ مینی‌اپ یک بار ورود می‌دهد؛ رشتهٔ دزدیده‌شده دوباره نه.
 *
 * `true` یعنی همین الان برای اولین بار ثبت شد.
 */
export async function claimOnce(key: string, ttlMs: number): Promise<boolean> {
  const rows = await db.insert(telegramSeen)
    .values({ key: key.slice(0, 200), expiresAt: new Date(Date.now() + ttlMs) })
    .onConflictDoUpdate({
      target: telegramSeen.key,
      // ردیفِ منقضی دوباره قابلِ استفاده است؛ ردیفِ زنده دست نمی‌خورد و چیزی برنمی‌گردد.
      set: { expiresAt: new Date(Date.now() + ttlMs) },
      setWhere: lt(telegramSeen.expiresAt, sql`now()`),
    })
    .returning({ key: telegramSeen.key });
  if (++claims % 500 === 0) void sweepSeen().catch(() => {});
  return rows.length > 0;
}

let claims = 0;

/** پاک‌کردنِ ردیف‌های منقضی — گاه‌به‌گاه از `claimOnce`. */
export async function sweepSeen(): Promise<void> {
  await db.delete(telegramSeen).where(lt(telegramSeen.expiresAt, sql`now()`));
}
