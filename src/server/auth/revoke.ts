import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { apiKeys, oauthGrants, users } from '@/db/schema';
import { wholeSecondNow } from '@/domain/auth/session';

/**
 * بستنِ **همهٔ** راه‌های ورودِ یک کاربر — پس از تغییر/بازنشانیِ رمز و «خروج از همهٔ دستگاه‌ها».
 *
 * ⚠️ `sessions_valid_after` تنها کوکی‌های مرورگر را می‌بست؛ توکنِ شخصیِ MCP، اتصالِ وبِ
 * OAuth و ورودِ مینی‌اپ/رباتِ تلگرام همچنان باز می‌ماندند. یعنی کسی که حساب را
 * لحظه‌ای در دست داشت می‌توانست یک توکن بسازد یا تلگرامِ خودش را وصل کند و پس از
 * عوض‌شدنِ رمز هم برگردد.
 *
 * - توکن‌های شخصی باطل می‌شوند (ردیف برای تاریخچه می‌ماند)؛ `authenticateToken` هم
 *   هر توکنی را که پیش از `sessions_valid_after` ساخته شده رد می‌کند (دفاعِ دوم).
 * - اتصال‌های وب باطل و توکن‌های دسترسی‌شان پاک می‌شوند.
 * - اتصالِ تلگرام **قطع** می‌شود. ⚠️ چرا قطع و نه سنجشِ زمان: ورودِ مینی‌اپ با
 *   initData ِ همیشه تازهٔ تلگرام است و ربات هم با شناسهٔ چت کار می‌کند؛ هیچ «زمانِ
 *   صدور»ی نیست که با `sessions_valid_after` سنجیده شود. تنها راهِ مطمئن بریدنِ
 *   پیوند است؛ کاربر از پروفایل دوباره وصل می‌کند.
 *
 * نشستی که خودش این کار را کرده باید پس از آن کوکیِ تازه بگیرد (`reissueSession`)؛
 * اینجا کاری با کوکی نداریم.
 */
export async function revokeAllAccess(userId: number, now: Date = new Date()): Promise<void> {
  await db.update(users).set({
    sessionsValidAfter: wholeSecondNow(now),
    telegramChatId: '',
    telegramLinkToken: null,
    updatedAt: now,
  }).where(eq(users.id, userId));
  await db.update(apiKeys).set({ revokedAt: now, updatedAt: now })
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt), isNull(apiKeys.oauthGrantId)));
  const grants = await db.update(oauthGrants).set({ revokedAt: now, updatedAt: now })
    .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
    .returning({ id: oauthGrants.id });
  for (const g of grants) await db.delete(apiKeys).where(eq(apiKeys.oauthGrantId, g.id));
}
