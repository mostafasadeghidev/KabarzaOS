import { timingSafeEqual } from 'node:crypto';
import { resealAll } from '@/server/system/reseal';
import { isRestoring } from '@/server/setup/restore';

/**
 * «بازمُهرِ همه» از خطِ فرمان (`kbz-backup.mjs reseal`) — رازهای مُهرشده با کلیدِ قدیم
 * را با `DATA_KEY` از نو مُهر می‌کند (server/system/reseal).
 *
 * ⚠️ همان گاردِ پشتیبانِ خطِ فرمان: رازِ مشترکِ `x-cron-secret`؛ بی‌راز، بسته.
 * کسی که این راز را دارد به والیومِ رازها هم دسترسی دارد، و کار هم فقط رمزگذاریِ دوباره است.
 */

function authorized(request: Request): boolean {
  const expected = process.env.CRON_SECRET ?? '';
  if (!expected) return false;
  const a = Buffer.from(request.headers.get('x-cron-secret') ?? '');
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!authorized(request)) return new Response(null, { status: 403 });
  if (isRestoring()) return new Response(null, { status: 503 });
  const report = await resealAll();
  console.log(`[reseal] resealed=${report.resealed} unreadable=${report.unreadable}${report.error ? ` error=${report.error}` : ''}`);
  return Response.json(report, { status: report.ok ? 200 : 409, headers: { 'Cache-Control': 'no-store' } });
}
