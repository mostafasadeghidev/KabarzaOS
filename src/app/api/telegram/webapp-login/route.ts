import { cookies } from 'next/headers';
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from '@/domain/auth/session';
import { safeNextPath } from '@/domain/auth/next-path';
import { sessionSecret } from '@/server/auth';
import { miniAppLogin } from '@/server/telegram/webapp';
import { isSameOrigin } from '@/domain/auth/origin';
import { publicOrigin } from '@/server/mcp/origin';

export const dynamic = 'force-dynamic';

/**
 * `POST /api/telegram/webapp-login` — `{ initData, next }` ← نشستِ ورود.
 * ⚠️ هیچ چیزی از `initDataUnsafe` پذیرفته نمی‌شود؛ فقط رشتهٔ امضاشده.
 */
export async function POST(req: Request) {
  /**
   * ⚠️ مسیرِ API است نه server action — محافظتِ خودکارِ Next در برابرِ درخواستِ
   * میان‌سایتی را ندارد و کوکیِ نشست می‌نشاند (login CSRF). مثلِ آپلود: `Origin` باید
   * همین سایت باشد، و فقط `application/json` (فرمِ ساده بی preflight نمی‌رسد).
   */
  if (!isSameOrigin(req.headers.get('origin'), publicOrigin(req))) return new Response(null, { status: 403 });
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') return new Response(null, { status: 415 });

  const body = await req.json().catch(() => null) as { initData?: unknown; next?: unknown } | null;
  const initData = typeof body?.initData === 'string' ? body.initData : '';
  const result = await miniAppLogin(initData);
  if (!result.ok) return Response.json({ ok: false, reason: result.reason }, { status: result.reason === 'invalid' ? 401 : 403 });

  const token = await createSessionToken({ userId: result.userId }, sessionSecret());
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions());
  // مقصدِ لینکِ مستقیم (از رشتهٔ امضاشده) بر `next` ِ صفحه مقدم است (۲.۴۰.۰).
  return Response.json({ ok: true, to: result.next ?? safeNextPath(body?.next) });
}
