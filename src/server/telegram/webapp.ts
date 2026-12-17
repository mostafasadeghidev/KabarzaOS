import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { auditLog, users } from '@/db/schema';
import { decodeStartParam, verifyInitData } from '@/domain/telegram/webapp';
import { loadActor } from '@/server/auth';
import { telegramCredentials } from '@/server/settings/telegram-service';
import { claimOnce } from './seen';

/**
 * ورود از مینی‌اپِ تلگرام (۲.۱۰.۰).
 *
 * ⚠️ فقط کسی وارد می‌شود که حسابِ تلگرامش **قبلاً از پروفایل** به کاربرش وصل
 * شده؛ یعنی همان پیوندِ یک‌بارمصرفِ «اتصال به تلگرام» که مالکیتِ هر دو حساب را
 * ثابت کرده. حسابِ تلگرامِ ناشناس هیچ‌وقت حسابی نمی‌سازد و به کسی وصل نمی‌شود.
 * ⚠️ همان گاردِ ورودِ عادی (`loadActor` → `canSignIn`): قطع‌شده و حذف‌شده نه.
 * ⚠️ تغییر/بازنشانیِ رمز و «خروج از همهٔ دستگاه‌ها» پیوندِ تلگرام را **قطع** می‌کنند
 * (`revokeAllAccess`)؛ initData همیشه تازه است و زمانی برای سنجش با
 * `sessions_valid_after` ندارد، پس تلگرامی که مهاجم وصل کرده بود همان‌جا بیرون می‌افتد.
 */

export type MiniAppLogin =
  /** `next`: مقصدِ لینکِ مستقیمِ مینی‌اپ، اگر بود (۲.۴۰.۰). */
  | { ok: true; userId: number; next: string | null }
  | { ok: false; reason: 'off' | 'invalid' | 'not_linked' | 'inactive' }
  /** همین رشتهٔ امضاشده قبلاً ورود داده (۳.۲۷.۰) — فقط نشستِ همین کاربر می‌ماند. */
  | { ok: false; reason: 'used'; userId: number; next: string | null };

/**
 * عمرِ رشتهٔ امضاشدهٔ مینی‌اپ (۳.۲۷.۰، ممیزیِ ربات) — پیش از این یک ساعت بود و هر بار
 * کار می‌کرد؛ رشته‌ای که در لاگ یا تاریخچهٔ مرورگر جا مانده بود تا یک ساعت ورود می‌داد.
 */
const INIT_DATA_MAX_AGE = 10 * 60;

export async function miniAppLogin(initData: string): Promise<MiniAppLogin> {
  const { token } = await telegramCredentials();
  if (!token) return { ok: false, reason: 'off' };
  const check = verifyInitData(initData, token, undefined, INIT_DATA_MAX_AGE);
  if (!check.ok) return { ok: false, reason: 'invalid' };

  // در چتِ خصوصی شناسهٔ چت همان شناسهٔ کاربرِ تلگرام است.
  const [row] = await db.select({ id: users.id }).from(users)
    .where(eq(users.telegramChatId, String(check.telegramUserId)));
  if (!row) return { ok: false, reason: 'not_linked' };
  const loaded = await loadActor(row.id);
  if (!loaded) return { ok: false, reason: 'inactive' };
  // یک بار ورود با هر رشته؛ امضا معتبر است پس `hash` همان ۶۴ نویسهٔ هگز است.
  const hash = new URLSearchParams(initData).get('hash') ?? '';
  if (!(await claimOnce(`webapp:${hash}`, (INIT_DATA_MAX_AGE + 300) * 1000))) {
    return { ok: false, reason: 'used', userId: row.id, next: decodeStartParam(check.startParam) };
  }

  await db.insert(auditLog).values({
    actorType: 'user', actorId: row.id, action: 'auth.telegram_login',
    objectType: 'user', objectId: row.id, after: { via: 'telegram_mini_app' },
  });
  return { ok: true, userId: row.id, next: decodeStartParam(check.startParam) };
}
