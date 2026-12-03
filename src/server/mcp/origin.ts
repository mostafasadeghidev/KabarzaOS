import { resolvePublicOrigin } from '@/domain/auth/origin';

/**
 * نشانیِ عمومیِ سایت برای OAuth و MCP (۲.۸.۰).
 *
 * ⚠️ `APP_URL` اولویت دارد: پشتِ پراکسی (nginx/Caddy) سرآیندِ `host` ممکن است
 * نشانیِ داخلیِ کانتینر باشد و اپ‌های بیرونی با آن به جایی نمی‌رسند.
 * ⚠️ در production `x-forwarded-host` نادیده گرفته می‌شود (`domain/auth/origin`).
 */
export function publicOrigin(req?: Request): string {
  if (!req) return resolvePublicOrigin({
    appUrl: process.env.APP_URL, production: process.env.NODE_ENV === 'production',
    forwardedProto: null, forwardedHost: null, host: null, urlProtocol: 'http', urlHost: 'localhost:3000',
  });
  return originFromHeaders(req.headers, new URL(req.url));
}

/** همان، از سرآیندها (برای صفحه‌های سرور که `Request` ندارند). */
export function originFromHeaders(h: Headers, url?: URL): string {
  return resolvePublicOrigin({
    appUrl: process.env.APP_URL,
    production: process.env.NODE_ENV === 'production',
    forwardedProto: h.get('x-forwarded-proto'),
    forwardedHost: h.get('x-forwarded-host'),
    host: h.get('host'),
    urlProtocol: url ? url.protocol.replace(':', '') : 'http',
    urlHost: url ? url.host : 'localhost',
  });
}

/** سرآیندهای CORS برای نقطه‌های عمومیِ OAuth — بعضی اپ‌ها از مرورگر صدا می‌زنند. */
export const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
} as const;

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS_HEADERS, ...extra },
  });
}
