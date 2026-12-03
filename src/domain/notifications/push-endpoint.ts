/**
 * نشانیِ اشتراکِ Web Push از سرویسِ اعلانِ شناخته‌شده است؟
 *
 * ⚠️ پیش از این هر نشانیِ https پذیرفته می‌شد و سرور با هر اعلان به آن درخواست
 * می‌فرستاد — یعنی هر کاربرِ واردشده می‌توانست سرور را به شبکهٔ داخلی یا هر
 * میزبانِ دلخواه بفرستد (SSRF). حالا فقط میزبان‌های سرویس‌های اعلانِ مرورگرها:
 * گوگل (کروم/اج‌های کرومی/اپرا/سامسونگ)، موزیلا، مایکروسافت (WNS) و اپل.
 */
const EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);

const HOST_SUFFIXES = ['.notify.windows.com', '.push.apple.com', '.push.services.mozilla.com'];

export function isKnownPushEndpoint(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port !== '') return false;
  const host = url.hostname.toLowerCase();
  if (EXACT_HOSTS.has(host)) return true;
  return HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}
