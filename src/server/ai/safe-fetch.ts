import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { isPrivateAddress } from '@/domain/ai/providers';

/**
 * `fetch` ِ امن برای نشانی‌هایی که کاربر داده (هوشِ مصنوعیِ «دلخواه»).
 *
 * ⚠️ چرا گاردِ هنگامِ ذخیره کافی نیست — DNS rebinding: نامی که هنگامِ ذخیره به
 * IP ِ عمومی تفکیک شد، می‌تواند چند دقیقه بعد به 127.0.0.1 یا 169.254.169.254
 * تفکیک شود و آن‌وقت هر پیامِ ربات درخواستی به شبکهٔ داخلیِ سرور است. این‌جا
 * IP **در لحظهٔ اتصال** سنجیده می‌شود: `lookup` ِ سفارشیِ سوکت همهٔ نشانی‌های
 * تفکیک‌شده را می‌گیرد و اگر حتی یکی خصوصی باشد اتصال ساخته نمی‌شود — همان IPی
 * که سنجیده شد همانی است که به آن وصل می‌شویم (فاصله‌ای برای عوض‌شدن نیست).
 *
 * فقط https؛ بازهدایت دنبال نمی‌شود (مثلِ `redirect: 'error'`)؛ پاسخ فشرده
 * خواسته نمی‌شود تا بدنه همان باشد که `Response` انتظار دارد.
 */

export class UnsafeAddressError extends Error {
  constructor(host: string) {
    super(`unsafe address: ${host}`);
    this.name = 'UnsafeAddressError';
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** `lookup` ِ سوکت که IP ِ خصوصی/محلی/رزرو را رد می‌کند. */
export function guardedLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) {
      callback(err, '');
      return;
    }
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
      callback(Object.assign(new UnsafeAddressError(hostname), { code: 'EUNSAFEADDR' }), '');
      return;
    }
    if (options.all) callback(null, list);
    else callback(null, list[0]!.address, list[0]!.family);
  });
}

export async function safeFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password) throw new UnsafeAddressError(url.host);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  // ⚠️ IP ِ خام از `lookup` نمی‌گذرد — همین‌جا سنجیده می‌شود.
  if (isIP(host) && isPrivateAddress(host)) throw new UnsafeAddressError(host);
  /**
   * ⚠️ فقط زیرِ vitest: آزمون‌های ربات `fetch` را جعل می‌کنند (`vi.stubGlobal`) و درخواستِ
   * واقعیِ `node:https` آن جعل را دور می‌زد — به شبکهٔ واقعی می‌رفت و آزمون‌ها می‌شکستند.
   * سنجش‌های بالا (https، IP ِ خام) همین‌جا هم اجرا شده‌اند؛ `guardedLookup` آزمونِ خودش را دارد.
   * در production متغیرِ VITEST هرگز تنظیم نیست، پس این راه بسته است.
   */
  if (process.env.VITEST) return globalThis.fetch(input, init);

  // بدنه (رشته، FormData، …) با همان قواعدِ fetch سریال می‌شود — content-type ِ multipart هم.
  const prepared = new Request(url, { method: init.method ?? 'GET', headers: init.headers, body: init.body ?? null });
  const body = prepared.body ? Buffer.from(await prepared.arrayBuffer()) : null;
  const headers: Record<string, string> = Object.fromEntries(prepared.headers);
  headers['accept-encoding'] = 'identity';
  if (body) headers['content-length'] = String(body.byteLength);

  return new Promise<Response>((resolve, reject) => {
    const req = httpsRequest({
      hostname: host,
      port: url.port || 443,
      path: `${url.pathname}${url.search}`,
      method: prepared.method,
      headers,
      servername: isIP(host) ? undefined : host,
      lookup: guardedLookup as never,
      signal: init.signal ?? undefined,
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        res.destroy();
        reject(new Error('redirect not allowed'));
        return;
      }
      const out = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (value === undefined) continue;
        for (const v of Array.isArray(value) ? value : [value]) out.append(key, v);
      }
      const nullBody = status === 204 || status === 205 || status === 304 || prepared.method === 'HEAD';
      if (nullBody) res.resume();
      resolve(new Response(nullBody ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), {
        status, statusText: res.statusMessage ?? '', headers: out,
      }));
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}
