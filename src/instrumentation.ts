/**
 * مهاجرتِ خودکار هنگامِ بوتِ سرور — جایگزینِ اجرای tsx در entrypoint.
 *
 * ⚠️ چرا اینجا و نه اسکریپتِ جدا: خروجیِ standalone فقط ماژول‌هایی را حمل
 * می‌کند که از خودِ باندل trace شده باشند؛ اسکریپتِ بیرونی به `postgres`
 * نمی‌رسید (ERR_MODULE_NOT_FOUND). این فایل جزوِ باندل است، پس درایور و
 * drizzle همیشه همراهش هستند — و «دیپلوی = مهاجرت» بدونِ قدمِ دستی می‌ماند.
 *
 * ⚠️ چند-نمونه امن است: migrator ِ drizzle مهاجرت‌ها را در تراکنش با قفل
 * اجرا می‌کند؛ نمونهٔ دوم منتظر می‌ماند و چیزی دوباره اجرا نمی‌شود.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  warnMissingAppUrl();
  await migrateOnBoot();
  // نقشِ کم‌اختیارِ دیتابیس (اختیاری، DB_APP_USER) — پس از مهاجرت و پیش از هر اتصالِ برنامه.
  if (process.env.SKIP_MIGRATIONS !== '1') {
    const { ensureAppRole } = await import('./server/db-role');
    await ensureAppRole();
  }
  // ربات تلگرام (۲.۹.۰): وب‌هوک یا پولینگ — بعد از مهاجرت، تا جدول‌ها آماده باشند.
  const { startTelegramRunner } = await import('./server/telegram/runner');
  startTelegramRunner();
}

async function migrateOnBoot() {
  if (process.env.SKIP_MIGRATIONS === '1') return;

  const { default: postgres } = await import('postgres');
  const { drizzle } = await import('drizzle-orm/postgres-js');
  const { migrate } = await import('drizzle-orm/postgres-js/migrator');

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('[migrate] DATABASE_URL is not set — skipping migrations');
    return;
  }

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: './src/db/migrations' });
    console.log('[migrate] up to date');
  } finally {
    await sql.end();
  }
}

/**
 * ⚠️ بی APP_URL پیوندهای اعلان، ایمیل و تلگرام نشانیِ درست ندارند و وب‌هوکِ ربات
 * نمی‌تواند روی https بنشیند. بالا آمدن را نمی‌شکند؛ فقط در لاگ روشن می‌گوید.
 */
function warnMissingAppUrl() {
  if (process.env.NODE_ENV !== 'production') return;
  const raw = (process.env.APP_URL ?? '').trim();
  if (!raw) {
    console.warn('[config] ⚠️ APP_URL is not set — links in notifications, emails and Telegram will be wrong. '
      + 'Set APP_URL to the public https address (see docs/DEPLOY.md).');
    return;
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
      console.warn(`[config] ⚠️ APP_URL (${url.origin}) is not https — cookies and the Telegram webhook expect https in production.`);
    }
  } catch {
    console.warn('[config] ⚠️ APP_URL is not a valid URL (see docs/DEPLOY.md).');
  }
}
