/**
 * نقشِ کم‌اختیارِ دیتابیس برای زمانِ اجرا (مرحلهٔ ۱).
 *
 * ⚠️ مشکل: برنامه با superuser ِ Postgres (`POSTGRES_USER`) کار می‌کرد؛ هر تزریقِ SQL ِ
 * احتمالی یعنی دسترسیِ کامل به کلِ خوشهٔ Postgres (و با `COPY … PROGRAM` حتی اجرای فرمان
 * روی کانتینرِ db).
 *
 * راه (اختیاری و بی‌خطر): اگر `DB_APP_USER` تنظیم شده باشد، هنگامِ بوت — **پس از**
 * مهاجرت و با همان اتصالِ مالک (`DATABASE_URL`) — نقشی با
 * LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
 * ساخته یا به‌روز می‌شود، فقط دسترسیِ DML روی schema ِ public می‌گیرد، و استخرِ
 * اتصالِ برنامه (`db/client.ts`) با آن وصل می‌شود. مهاجرت، پشتیبان و بازگردانی
 * همچنان با نقشِ مالک (`DATABASE_URL`) اند.
 *
 * ⚠️ هر شکستی (نقش ساخته نشد، اتصالِ آزمایشی رد شد) فقط هشدار می‌دهد و برنامه مثلِ
 * قبل با نقشِ مالک بالا می‌آید — هیچ استقراری نمی‌شکند.
 * ⚠️ هر بوت دوباره grant می‌کند: بازگردانیِ پشتیبان schema را از نو می‌سازد و
 * دسترسی‌ها (pg_dump --no-privileges) را با خود نمی‌آورد؛ برنامه پس از بازگردانی
 * خودش را از نو راه می‌اندازد.
 *
 * مرحلهٔ ۲ (هنوز نه): بیرون بردنِ رمزِ مالک از پردازهٔ برنامه — مهاجرت و پشتیبان در
 * کانتینرِ جدا. تا آن وقت رمزِ مالک در env ِ پردازه هست، ولی پرس‌وجوهای برنامه (جایی
 * که تزریق رخ می‌دهد) با نقشِ کم‌اختیار اجرا می‌شوند.
 */

/** نشانیِ اتصالِ زمانِ اجرا را این‌جا می‌گذاریم؛ `db/client.ts` آن را بر DATABASE_URL مقدم می‌داند. */
export const RUNTIME_URL_ENV = 'KZ_RUNTIME_DATABASE_URL';

const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export type RoleConfig =
  | { enabled: false }
  | { enabled: true; user: string; password: string; ownerUrl: string }
  | { enabled: false; problem: string };

/** خواندن و اعتبارسنجیِ تنظیم (بی هیچ اتصال). */
export function roleConfig(env: Record<string, string | undefined> = process.env): RoleConfig {
  const user = (env.DB_APP_USER ?? '').trim();
  if (!user) return { enabled: false };
  const ownerUrl = env.DATABASE_URL ?? '';
  const password = env.DB_APP_PASSWORD ?? '';
  if (!ROLE_NAME.test(user)) return { enabled: false, problem: 'DB_APP_USER must match [a-z_][a-z0-9_]*' };
  if (password.length < 16) return { enabled: false, problem: 'DB_APP_PASSWORD is missing or shorter than 16 chars' };
  let owner = '';
  try {
    owner = decodeURIComponent(new URL(ownerUrl).username);
  } catch {
    return { enabled: false, problem: 'DATABASE_URL is not a valid URL' };
  }
  if (owner === user) return { enabled: false, problem: 'DB_APP_USER must differ from the owner in DATABASE_URL' };
  return { enabled: true, user, password, ownerUrl };
}

/** نشانیِ اتصال با نقشِ کم‌اختیار — همان میزبان و دیتابیس. */
export function runtimeUrl(ownerUrl: string, user: string, password: string): string {
  const url = new URL(ownerUrl);
  url.username = encodeURIComponent(user);
  url.password = encodeURIComponent(password);
  return url.toString();
}

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** دستورهای ساخت/به‌روزرسانی و grant — جدا برای تست. */
export function roleStatements(user: string, password: string, database: string): string[] {
  const r = ident(user);
  const attrs = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT';
  return [
    `DO $kz$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${literal(user)}) THEN
         CREATE ROLE ${r} ${attrs};
       END IF;
     END $kz$`,
    `ALTER ROLE ${r} WITH ${attrs} PASSWORD ${literal(password)}`,
    `GRANT CONNECT ON DATABASE ${ident(database)} TO ${r}`,
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r}`,
    `GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${r}`,
    `GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${r}`,
    // جدول‌های مهاجرت‌های بعدی (ساختهٔ همین مالک) هم خودکار.
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${r}`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${r}`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO ${r}`,
  ];
}

/**
 * پس از مهاجرت صدا زده می‌شود. موفق ← `process.env[RUNTIME_URL_ENV]` ست می‌شود.
 * ⚠️ هرگز پرتاب نمی‌کند.
 */
export async function ensureAppRole(): Promise<void> {
  const cfg = roleConfig();
  if (!cfg.enabled) {
    if ('problem' in cfg) console.warn(`[db-role] ⚠️ runtime role disabled: ${cfg.problem} — using the owner connection`);
    return;
  }
  const { default: postgres } = await import('postgres');
  const owner = postgres(cfg.ownerUrl, { max: 1, onnotice: () => {} });
  try {
    const [info] = await owner<{ db: string; superuser: boolean }[]>`
      select current_database() as db, (select rolsuper from pg_roles where rolname = current_user) as superuser`;
    const database = info?.db ?? '';
    if (!info?.superuser) {
      console.warn('[db-role] ⚠️ the DATABASE_URL user is not a superuser; cannot manage the runtime role — using the owner connection');
      return;
    }
    for (const statement of roleStatements(cfg.user, cfg.password, database)) await owner.unsafe(statement);
  } catch (error) {
    console.error('[db-role] ⚠️ could not prepare the runtime role — using the owner connection:', error instanceof Error ? error.message : error);
    return;
  } finally {
    await owner.end({ timeout: 5 });
  }

  // اتصالِ آزمایشی با خودِ نقش؛ فقط با موفقیت جایگزین می‌شود.
  const url = runtimeUrl(cfg.ownerUrl, cfg.user, cfg.password);
  const probe = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [row] = await probe<{ superuser: boolean }[]>`select rolsuper as superuser from pg_roles where rolname = current_user`;
    if (row?.superuser) throw new Error('runtime role is a superuser');
    await probe`select 1 from users limit 1`;
    process.env[RUNTIME_URL_ENV] = url;
    console.log(`[db-role] app queries run as the limited role "${cfg.user}"`);
  } catch (error) {
    console.error('[db-role] ⚠️ runtime role probe failed — using the owner connection:', error instanceof Error ? error.message : error);
  } finally {
    await probe.end({ timeout: 5 });
  }
}
