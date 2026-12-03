import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { notifications } from '@/db/schema';
import { routeActor } from '@/server/auth';
import { getSystemConfig } from '@/server/settings/system-service';
import { mailUnreadCount } from '@/server/corp-mail/mailbox';
import { unreadMessageCount } from '@/server/messaging/service';

/**
 * نبضِ زنده — پورتِ `ajax_pulse()`.
 *
 * ⚠️ عمداً فقط **دو عدد** برمی‌گرداند، نه محتوا: این مسیر هر چند ثانیه یک‌بار
 * از هر تبِ باز صدا زده می‌شود؛ هر بایتِ اضافه در آن ضرب می‌شود.
 *
 * ⚠️ وقتی نبض در تنظیمات خاموش است، اینجا هم بسته است (R-ARCH-01) — نه فقط
 * کامپوننت سوار نمی‌شود.
 */
export async function GET() {
  // عضوِ سابقِ «فقط مالی» هم اعلانِ پرداختش را می‌گیرد.
  const actor = await routeActor({ allowOffboarded: true });
  if (!actor) return Response.json({ notif: 0, msg: 0, mail: 0 });

  const system = await getSystemConfig();
  if (!system.pulseEnabled) return Response.json({ notif: 0, msg: 0, mail: 0, off: true });

  const [notif, msg, mail] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, actor.id), eq(notifications.isRead, false))),
    /**
     * پیامِ خوانده‌نشده — **همان** تابعِ بجِ سایدبار: گروهِ بی‌صدا و گروهی که دیگر عضوش
     * نیست شمرده نمی‌شود. پیش از این کوئریِ جدایی اینجا بود و عدد بعد از هر نبض با عددِ
     * اولِ صفحه فرق می‌کرد.
     */
    unreadMessageCount(actor),
    // ۳.۲.۰ — نخوانده‌های صندوقِ شرکتی، از پایگاه‌داده (زمان‌بند تازه‌اش می‌کند).
    mailUnreadCount(actor.id),
  ]);

  return Response.json({
    notif: notif[0]?.n ?? 0,
    msg,
    mail,
  });
}
