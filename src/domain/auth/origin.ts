/**
 * نشانیِ عمومیِ سایت و سنجشِ هم‌مبدأ بودنِ درخواست.
 *
 * ⚠️ `x-forwarded-host` را هر کسی می‌تواند بفرستد. اگر پراکسی آن را بازنویسی نکند،
 * نشانیِ OAuth/MCP (و نشانیِ اتصالِ نشان‌داده‌شده در پروفایل) با میزبانِ مهاجم ساخته
 * می‌شد و گاردِ `Origin` ِ آپلود با یک سرآیندِ ساختگی دور زده می‌شد. پس در production:
 * اگر `APP_URL` هست **فقط همان**؛ و اگر نیست، `x-forwarded-host` نادیده گرفته می‌شود.
 * در توسعه رفتارِ قبلی می‌ماند (تونل‌ها و پیش‌نمایش‌ها).
 */
export interface OriginInput {
  appUrl: string | undefined;
  production: boolean;
  forwardedProto: string | null;
  forwardedHost: string | null;
  host: string | null;
  /** طرح و میزبانِ خودِ `request.url` (بی `:`). */
  urlProtocol: string;
  urlHost: string;
}

export function resolvePublicOrigin(input: OriginInput): string {
  const configured = (input.appUrl ?? '').trim().replace(/\/$/, '');
  if (configured) return configured;
  const host = input.production
    ? (input.host ?? input.urlHost)
    : (input.forwardedHost ?? input.host ?? input.urlHost);
  const proto = input.forwardedProto ?? input.urlProtocol;
  return `${proto}://${host}`;
}

/** سرآیندِ `Origin` همان میزبانِ سایت است؟ (نبودنِ Origin = نه) */
export function isSameOrigin(origin: string | null, publicOrigin: string): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(publicOrigin).host;
  } catch {
    return false;
  }
}
