import { timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import { telegramCredentials } from '@/server/settings/telegram-service';
import { handleUpdate, webhookSecret, type TgUpdate } from '@/server/telegram/bot';
import { claimOnce } from '@/server/telegram/seen';

export const dynamic = 'force-dynamic';

/**
 * `POST /api/telegram/webhook` — پیام‌های ربات (۲.۹.۰).
 *
 * ⚠️ فقط درخواستی پذیرفته می‌شود که سرآیندِ رازِ ثبت‌شده در `setWebhook` را
 * دارد؛ وگرنه هر کسی می‌توانست به اسمِ یک چت پیام بسازد.
 * ⚠️ پاسخ بی‌درنگ ۲۰۰ است و کار بعد از آن (`after`) انجام می‌شود: جوابِ
 * هوشِ مصنوعی ممکن است طول بکشد و تلگرام درخواستِ کُند را دوباره می‌فرستد.
 */
export async function POST(req: Request) {
  const { token } = await telegramCredentials();
  if (!token) return new Response('not found', { status: 404 });

  const given = Buffer.from(req.headers.get('x-telegram-bot-api-secret-token') ?? '');
  const want = Buffer.from(webhookSecret(token));
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return new Response('forbidden', { status: 403 });
  }

  const update = await req.json().catch(() => null) as TgUpdate | null;
  /**
   * ⚠️ تکراری‌گیریِ ماندگار (۳.۲۷.۰، ممیزیِ ربات): تلگرام تا یک روز دوباره می‌فرستد و
   * حافظهٔ `handleUpdate` با راه‌اندازیِ دوباره یا نمونهٔ دوم خالی است — یک «بله» دو بار
   * اجرا می‌شد. حالتِ polling هم از همین مسیر می‌گذرد.
   */
  if (update && typeof update.update_id === 'number') {
    const fresh = await claimOnce(`update:${token.split(':')[0]}:${update.update_id}`, 24 * 3600_000).catch(() => true);
    if (fresh) after(() => handleUpdate(update));
  }
  return Response.json({ ok: true });
}
