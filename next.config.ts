import type { NextConfig } from 'next';

/** قاب‌گذاری فقط خودمان و تلگرامِ وب (مینی‌اپ). */
const FRAME_ANCESTORS = "'self' https://web.telegram.org https://*.web.telegram.org";

/**
 * CSP ِ گزارشی.
 *  · Turnstile (کپچای ورود) اسکریپت و قابش را از challenges.cloudflare.com می‌آورد.
 *  · `frame-src https:` برای ویدیوی جاسازی‌شده (YouTube، Loom، …) در رسانه.
 *  · `img-src https:` برای تصویرهای بیرونیِ ایمیل (فقط وقتی کاربر «نمایش» را می‌زند)؛
 *    blob: و data: برای پیش‌نمایشِ فایلِ انتخاب‌شده و آواتارِ حرفی.
 *  · `connect-src` فقط خودمان (آپلود از راهِ /api/uploads، SSE ِ /api/live).
 * ⚠️ پیش از اجراییِ کردن: Chrome `form-action` را روی ریدایرکتِ پس از ارسالِ فرم هم
 * اعمال می‌کند — دکمهٔ «اجازه» ِ OAuth (اتصالِ MCP) به نشانیِ برنامهٔ بیرونی برمی‌گردد و
 * باید یا از فهرست بگذرد یا بی‌فرم (fetch) انجام شود.
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' https:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${FRAME_ANCESTORS}`,
].join('; ');

const PERMISSIONS_POLICY = [
  'camera=()', 'microphone=()',
  'geolocation=()', 'payment=()', 'usb=()', 'serial=()', 'bluetooth=()', 'midi=()',
  'magnetometer=()', 'gyroscope=()', 'accelerometer=()', 'browsing-topics=()',
].join(', ');

const nextConfig: NextConfig = {
  // ایمیجِ کوچکِ داکر (D-009)
  output: 'standalone',
  // سرآیندِ «X-Powered-By: Next.js» نسخه و فناوری را به هر بازدیدکننده نمی‌گوید.
  poweredByHeader: false,
  /**
   * زمانِ ساخت (۳.۶.۰) — در کد جاسازی می‌شود تا «تنظیمات ← سامانه» نشان دهد نسخهٔ در حالِ اجرا
   * کِی ساخته شده؛ با هر دیپلوی (Coolify از نو می‌سازد) عوض می‌شود.
   */
  env: { KABARZA_BUILD_TIME: new Date().toISOString() },
  /**
   * ⚠️ argon2 نسخهٔ قبلیِ nativeِ Node است. بدونِ این، Turbopack هنگامِ ساختِ
   * `instrumentation` شاخهٔ wasm/مرورگرش را هم resolve می‌کند و build
   * می‌شکند (@node-rs/argon2-wasm32-wasi). external یعنی در زمانِ اجرا از
   * node_modules ِ standalone خوانده شود — همان‌جا که واقعاً هست.
   */
  serverExternalPackages: ['@node-rs/argon2'],
  /**
   * خطاهای تایپ هرگز نادیده گرفته نمی‌شوند (REQUIREMENTS الف-۱) — فقط **جای**
   * بررسی عوض می‌شود: ایمیجِ GitHub Actions `tsc --noEmit` را پیش از ساخت جدا
   * اجرا می‌کند و ساختِ ایمیج را فقط با قبول‌شدنش شروع می‌کند، پس داخلِ
   * `next build` دوباره نمی‌سنجد (SKIP_TYPECHECK=1، حافظهٔ کمتر). هر ساختِ
   * دیگری — دستی، روی سرور یا محلی — مثلِ قبل می‌سنجد.
   */
  typescript: { ignoreBuildErrors: process.env.SKIP_TYPECHECK === '1' },
  /**
   * ⚠️ `staleTimes.dynamic: 0` تنها نیمِ راه است و `static: 0` را Next
   * نمی‌پذیرد (کمینه‌اش ۳۰ ثانیه است و کلِ بلوک را نامعتبر می‌کند). پس
   * کشِ ناوبری با `prefetch={false}` روی لینک‌های سایدبار خاموش می‌شود —
   * جایی که واقعاً اهمیت دارد.
   */
  /**
   * مرورگرها (و نمایشگرِ PDF) بی‌توجه به پیوندِ صفحه `/favicon.ico` را هم
   * می‌خواهند؛ همان آیکونِ برند جواب می‌دهد، نه ۴۰۴.
   */
  /**
   * هدرهای امنیتیِ همهٔ صفحه‌ها (۲.۵۷.۰).
   * ⚠️ `frame-ancestors`: هیچ سایتی جز خودمان و تلگرامِ وب (مینی‌اپ در iframe
   * باز می‌شود) نمی‌تواند برنامه را در قاب بگذارد — پیش از این صفحهٔ «اجازه» ِ
   * OAuth یا دکمه‌های پرداخت را می‌شد زیرِ لایه‌ای فریبنده کلیک کرد.
   * `X-Frame-Options` عمداً نیست: فهرستِ مجاز نمی‌پذیرد و تلگرام را می‌بست.
   */
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: `frame-ancestors ${FRAME_ANCESTORS}` },
        /*
         * ⚠️ CSP ِ کامل فعلاً فقط «گزارش» است، نه اجرا: اسکریپت‌های inline ِ Next و
         * اسکریپتِ تم (پیش از رندر) nonce ندارند و اجرای سخت‌گیرانه صفحه را می‌شکست.
         * مرورگر تخلف‌ها را در کنسول نشان می‌دهد؛ پس از یک دوره بی‌تخلف، همین مقدار به
         * `Content-Security-Policy` می‌رود (و بعد `unsafe-inline` با nonce جایگزین می‌شود).
         */
        { key: 'Content-Security-Policy-Report-Only', value: CSP_REPORT_ONLY },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        /*
         * HSTS: مرورگر پس از اولین بازدیدِ https دیگر http را امتحان نمی‌کند. روی http
         * (توسعهٔ محلی) مرورگرها نادیده‌اش می‌گیرند. preload عمداً نیست — برگشت‌ناپذیر است.
         */
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        /*
         * دوربین، میکروفون، مکان و بقیه برای همه بسته — برنامه هیچ‌کدام را به کار نمی‌برد
         * (انتخابِ فایل از دوربینِ گوشی با input ِ file به این مجوز نیاز ندارد).
         * ⚠️ fullscreen عمداً در فهرست نیست: `(self)` تمام‌صفحهٔ ویدیوی جاسازی‌شده
         * (YouTube/Loom) را هم می‌بست؛ پیش‌فرضِ مرورگر همان رفتارِ امروز است.
         */
        { key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
      ],
    }];
  },
  async rewrites() {
    return [{ source: '/favicon.ico', destination: '/brand-icon?size=32' }];
  },
  experimental: {
    staleTimes: { dynamic: 0 },
    cpus: 4,
    /**
     * ⚠️ سقفِ پیش‌فرضِ بدنهٔ server action یک مگابایت است، ولی پیوست تا
     * ۵۰ مگ مجاز است (files/upload). بی‌این، آپلودِ بزرگ‌تر از ۱ مگ پیش از
     * رسیدن به اعتبارسنجیِ ما با خطای مبهم می‌شکست. Caddy ِ سرور ۶۴ مگ می‌پذیرد.
     * ⚠️ هنوز پایین آوردنی نیست (بازبینیِ ۲۰۲۶-۱۲): این اکشن‌ها فایل را خودشان می‌گیرند،
     * نه از /api/uploads — پیوستِ پروژه وقتی آپلودِ تکه‌ای در دسترس نیست
     * (uploadAttachmentAction، تا ۵۰ مگ)، رسانهٔ تسک/یادداشت/کامنت (MAX_MEDIA_TOTAL = ۵۵ مگ)،
     * رسیدهای مالی (چند فایلِ ۱۰ مگی) و آواتار. اول آنها به /api/uploads بروند.
     */
    serverActions: { bodySizeLimit: '60mb' },
  },
};

export default nextConfig;
